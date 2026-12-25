import { getMech, getStage, getWeapon } from '../data/catalog';
import type { BattleState, GridPosition, StageDef, UnitState, WeaponDef } from '../types/game';
import { canTargetUnitWithWeapon, computeReachableTiles, computeTerrainDistanceMap, isOnMap, positionKey } from './pathfinding';
import { buildBattleForecast, calculateDamage, resolveAttack, resolveMapWeapon } from './combat';
import { moveUnit, requireUnit } from './carrier';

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
  const forecast = buildBattleForecast(stage, state.units, attacker, weapon, target);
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
  if (enemy.aiActivationTurn >= state.turn || enemy.hasActed || !isOnMap(enemy)) return idle;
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
      if (!best || isBetter(score, bestScore)) {
        best = { position: { x: position.x, y: position.y }, targetId: ally.id, weapon, predictedDamage: value.damage };
        bestScore = score;
      }
    }
  }
  if (best) return best;
  let nearest: { ally: UnitState; distances: Map<string, number>; distance: number } | null = null;
  for (const ally of allies) {
    const distances = computeTerrainDistanceMap(stage, ally, enemy.domain);
    const distance = distances.get(positionKey(enemy)) ?? Infinity;
    if (Number.isFinite(distance) && (!nearest || distance < nearest.distance)) nearest = { ally, distances, distance };
  }
  if (!nearest) return idle;
  let bestPos: GridPosition | null = null;
  let bestDistance = nearest.distance;
  for (const position of reachable) {
    const remaining = nearest.distances.get(positionKey(position)) ?? Infinity;
    if (remaining < bestDistance) { bestDistance = remaining; bestPos = position; }
  }
  return bestPos !== null ? { ...idle, position: { x: bestPos.x, y: bestPos.y } } : idle;
}

export function runEnemyAction(state: BattleState, enemyId: string, rng: () => number = Math.random, stage: StageDef = getStage(state.stageId)): EnemyActionPlan {
  const enemy = requireUnit(state, enemyId);
  if (enemy.side !== 'enemy') throw new Error('Enemy AI requires an enemy unit');
  const plan = planEnemyAction(state, enemy, stage);
  if (plan.position.x !== enemy.x || plan.position.y !== enemy.y) moveUnit(state, enemy.id, plan.position, stage);
  if (plan.weapon && plan.targetId) {
    if (plan.weapon.id === 66) resolveMapWeapon(state, enemy.id, plan.weapon, rng, { stage });
    else resolveAttack(state, enemy.id, plan.weapon, plan.targetId, rng, { stage });
  }
  enemy.hasActed = true; enemy.originBeforeMove = null;
  return plan;
}
