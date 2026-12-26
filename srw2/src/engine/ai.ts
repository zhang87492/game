import { getUnitDerivedStats } from './stats';
import { pressure, supported } from './operations';
import { getMech, getStage, getTerrainInfo, getWeapon } from '../data/catalog';
import type { BattleState, GridPosition, StageDef, UnitState, WeaponDef } from '../types/game';
import { canTargetUnitWithWeapon, computeReachableTiles, computeTerrainDistanceMap, getEffectiveWeaponRange, isOnMap, positionKey } from './pathfinding';
import { buildBattleForecast, calculateDamage, resolveAttack, resolveMapWeapon } from './combat';
import { moveUnit, requireUnit } from './carrier';
import { isEnemyActive } from './alert';

export interface EnemyActionPlan {
  position: GridPosition;
  targetId: string | null;
  weapon: WeaponDef | null;
  predictedDamage: number;
}

interface AttackValue {
  damage: number;
  counterDamage: number;
  kills: number;
  reliableKills: number;
  deathChance: number;
}

/** Enumerate the at-most-three strikes in their actual order, including early deaths. */
function evaluateAttack(state: BattleState, stage: StageDef, attacker: UnitState, weapon: WeaponDef, target: UnitState): AttackValue {
  if (weapon.kind === 'map') {
    const targets = state.units.filter(u => canTargetUnitWithWeapon(stage, attacker, u, weapon));
    const kills = targets.filter(u => calculateDamage(attacker, weapon, u) >= u.hp).length;
    return { damage: targets.reduce((sum, u) => sum + Math.min(u.hp, calculateDamage(attacker, weapon, u)), 0), counterDamage: 0, kills, reliableKills: kills, deathChance: 0 };
  }
  const forecast = buildBattleForecast(stage, state.units, attacker, weapon, target, state);
  const strikes = [{ attacking: true, chance: forecast.hitRate / 100, damage: forecast.damage }];
  if (forecast.counterWeapon) strikes.push({ attacking: false, chance: forecast.counterHitRate / 100, damage: forecast.counterDamage });
  if (forecast.doubleAttack) strikes.push(strikes[0]);
  else if (forecast.counterDoubleAttack) strikes.push(strikes[1]);
  let outcomes = [{ chance: 1, hp: attacker.hp, targetHp: target.hp }];
  for (const strike of strikes) {
    outcomes = outcomes.flatMap(outcome => {
      if (outcome.hp <= 0 || outcome.targetHp <= 0) return [outcome];
      return [
        { ...outcome, chance: outcome.chance * (1 - strike.chance) },
        {
          chance: outcome.chance * strike.chance,
          hp: strike.attacking ? outcome.hp : Math.max(0, outcome.hp - strike.damage),
          targetHp: strike.attacking ? Math.max(0, outcome.targetHp - strike.damage) : outcome.targetHp,
        },
      ].filter(result => result.chance > 0);
    });
  }
  const kills = outcomes.reduce((sum, outcome) => sum + (outcome.targetHp === 0 ? outcome.chance : 0), 0);
  return {
    damage: outcomes.reduce((sum, outcome) => sum + (target.hp - outcome.targetHp) * outcome.chance, 0),
    counterDamage: outcomes.reduce((sum, outcome) => sum + (attacker.hp - outcome.hp) * outcome.chance, 0),
    kills, reliableKills: kills >= 0.75 ? 1 : 0,
    deathChance: outcomes.reduce((sum, outcome) => sum + (outcome.hp === 0 ? outcome.chance : 0), 0),
  };
}

function attackScore(value: AttackValue, movementCost: number): number[] {
  // Prefer >=75% kill chances, then actual exchange value and low-cost positions.
  return [value.reliableKills, value.reliableKills ? value.kills : 0, value.damage - value.counterDamage,
    value.kills, value.damage, -value.deathChance, -movementCost];
}

function isBetter(score: number[], previous: number[]): boolean {
  for (let i = 0; i < score.length; i++) {
    if (Math.abs(score[i] - previous[i]) > 1e-9) return score[i] > previous[i];
  }
  return false;
}

/** Plans without mutation. Stable unit/weapon/tile order resolves equal scores. */
export function planEnemyAction(state: BattleState, enemy: UnitState, stage: StageDef = getStage(state.stageId)): EnemyActionPlan {
  const idle: EnemyActionPlan = { position: { x: enemy.x, y: enemy.y }, targetId: null, weapon: null, predictedDamage: 0 };
  if (enemy.hasActed || !isEnemyActive(state, enemy, stage)) return idle;
  const allies = state.units.filter(u => u.side === 'ally' && isOnMap(u));
  const mech = getMech(enemy.mechId);
  const weapons = [getWeapon(mech.weapon1Id), getWeapon(mech.weapon2Id)].filter(w => w.id !== 0 && w.kind !== 'repair');
  const reachable = (enemy.hasMoved ? [] : computeReachableTiles(stage, state.units, enemy)).filter(p =>
    !state.units.some(u => u.id !== enemy.id && isOnMap(u) && u.x === p.x && u.y === p.y));
  const positions = [{ ...idle.position, cost: 0 }, ...reachable.filter(p => p.x !== enemy.x || p.y !== enemy.y)];
  let best: EnemyActionPlan | null = null;
  let bestScore: number[] = [];
  for (const position of positions) {
    const preview = { ...enemy, ...position, hasMoved: enemy.hasMoved || position.x !== enemy.x || position.y !== enemy.y };
    for (const ally of allies) for (const weapon of weapons) {
      if (!canTargetUnitWithWeapon(stage, preview, ally, weapon)) continue;
      const value = evaluateAttack(state, stage, preview, weapon, ally);
      if (value.damage <= 0) continue;
      const score = attackScore(value, position.cost);
      if (state.operation) {
        const level = pressure(state);
        const terrain = getTerrainInfo(stage.mapStyle, stage.grid[position.x][position.y]);
        const wounded = ally.hp < getUnitDerivedStats(ally).maxHp;
        const escort = state.operation.drill && state.operation.drill !== 'hunt' && ally.pilotId === 54;
        const formation = supported(state.units, preview) ? 0.12 : 0;
        const cover = preview.domain !== 2 && terrain.hitModifier < 1 ? 0.12 : 0;
        const focus = (wounded ? 0.12 + level * 0.1 : 0) + (escort ? 0.6 : 0);
        score[2] += value.damage * (focus + formation + cover) - value.deathChance * enemy.hp * 0.35;
      }
      if (!best || isBetter(score, bestScore)) {
        best = { position: { x: position.x, y: position.y }, targetId: ally.id, weapon, predictedDamage: value.damage };
        bestScore = score;
      }
    }
  }
  // A badly damaged unit can break contact for a nearby supply tile instead of trading its last HP.
  if (state.operation && pressure(state) && enemy.hp * 3 < getUnitDerivedStats(enemy).maxHp &&
      (!best || (!bestScore[0] && bestScore[2] < 0))) {
    const supply = positions.find(p => getTerrainInfo(stage.mapStyle, stage.grid[p.x][p.y]).isSupply);
    if (supply && (supply.x !== enemy.x || supply.y !== enemy.y))
      return { ...idle, position: { x: supply.x, y: supply.y } };
  }
  if (best) return best;
  if (!reachable.length) return idle;
  let nearest = Infinity;
  let bestPos: GridPosition | null = null;
  const ship = state.operation?.drill && state.operation.drill !== 'hunt' && allies.find(u => u.pilotId === 54);
  const targets = allies.filter(ally => weapons.some(w => w.power[ally.domain] > 0));
  for (const ally of ship && targets.includes(ship) ? [ship] : targets) {
    // A ranged-only attacker may need to back away. Set up a legal shot for
    // next turn without allowing a ranged attack immediately after moving.
    const usable = weapons.filter(w => w.power[ally.domain] > 0);
    if (usable.every(w => getEffectiveWeaponRange(w) > 1)) {
      const firingTile = reachable.find(p => usable.some(w =>
        canTargetUnitWithWeapon(stage, { ...enemy, x: p.x, y: p.y }, ally, w, true)));
      if (firingTile) return { ...idle, position: { x: firingTile.x, y: firingTile.y } };
    }
    const distances = computeTerrainDistanceMap(stage, ally, enemy.domain);
    const distance = distances.get(positionKey(enemy)) ?? Infinity;
    if (distance >= nearest) continue;
    let bestDistance = distance;
    for (const position of reachable) {
      const remaining = distances.get(positionKey(position)) ?? Infinity;
      if (remaining < bestDistance) {
        nearest = distance;
        bestDistance = remaining;
        bestPos = position;
      }
    }
  }
  return bestPos !== null ? { ...idle, position: { x: bestPos.x, y: bestPos.y } } : idle;
}

export function runEnemyAction(state: BattleState, enemyId: string, rng: () => number = Math.random, stage: StageDef = getStage(state.stageId)): EnemyActionPlan {
  const enemy = requireUnit(state, enemyId);
  if (enemy.side !== 'enemy') throw new Error('Enemy AI requires an enemy unit');
  if (!enemy.hasActed && isEnemyActive(state, enemy, stage)) enemy.aiActivationTurn = 0;
  const plan = planEnemyAction(state, enemy, stage);
  if (plan.position.x !== enemy.x || plan.position.y !== enemy.y) moveUnit(state, enemy.id, plan.position, stage);
  if (plan.weapon && plan.targetId) {
    if (plan.weapon.id === 66) resolveMapWeapon(state, enemy.id, plan.weapon, rng, { stage });
    else resolveAttack(state, enemy.id, plan.weapon, plan.targetId, rng, { stage });
  }
  enemy.hasActed = true; enemy.originBeforeMove = null;
  return plan;
}
