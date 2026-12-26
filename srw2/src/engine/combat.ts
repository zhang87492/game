import { supported, tactics } from './operations';
import { getMech, getStage, getTerrainInfo, getWeapon } from '../data/catalog';
import type { BattleState, StageDef, UnitState, WeaponDef } from '../types/game';
import { canTargetUnitWithWeapon, getValidTargetsForWeapon, isPendingLaunch, manhattanDistance } from './pathfinding';
import { awardExperience, getUnitDerivedStats, hasSpirit, healUnit } from './stats';
import { requireUnit } from './carrier';
import { processDamageConsequences } from './events';
import { notifyEnemyHit } from './alert';

export interface CombatOptions { stage?: StageDef; scripted?: boolean }
function terminal(state: BattleState): boolean { return state.phase === 'victory' || state.phase === 'defeat'; }

export function calculateHitRate(stage: StageDef, allUnits: readonly UnitState[], attacker: UnitState, weapon: WeaponDef, defender: UnitState): number {
  if (hasSpirit(defender, 8)) return 0;
  if (hasSpirit(attacker, 6)) return 100;
  const base = getUnitDerivedStats(attacker).speed + weapon.accuracy - getUnitDerivedStats(defender).speed;
  const terrainMod = defender.domain === 2 ? 1 : getTerrainInfo(stage.mapStyle, stage.grid[defender.x][defender.y]).hitModifier;
  const distance = manhattanDistance(attacker, defender);
  let rate = base * terrainMod * (distance <= 1 ? 1 : 1 - 0.05 * (distance - 2));
  if (hasSpirit(attacker, 2)) rate += 10;
  rate = Math.min(100, rate);
  if (attacker.side === 'enemy' && allUnits.some(u => u.side === 'ally' && u.hp > 0 && hasSpirit(u, 16))) rate /= 2;
  return Math.max(0, Math.min(100, Math.floor(rate)));
}

export function calculateDamage(attacker: UnitState, weapon: WeaponDef, defender: UnitState): number {
  let damage = getUnitDerivedStats(attacker).attack + weapon.power[defender.domain] - getUnitDerivedStats(defender).defense;
  if (hasSpirit(attacker, 10)) damage *= 3;
  if (hasSpirit(attacker, 4)) damage *= 2;
  if (hasSpirit(defender, 3)) damage /= 2;
  return Math.max(1, Math.floor(damage));
}

export function selectCounterWeapon(stage: StageDef, attacker: UnitState, defender: UnitState): WeaponDef | null {
  const mech = getMech(defender.mechId);
  const [w1, w2] = [getWeapon(mech.weapon1Id), getWeapon(mech.weapon2Id)].map(w =>
    w.kind === 'attack' && canTargetUnitWithWeapon(stage, defender, attacker, w, true) ? w : null);
  if (w1 && w2) return w1.power[attacker.domain] > w2.power[attacker.domain] ? w1 : w2;
  return w1 ?? w2;
}

export function strikeEstimate(state: BattleState | undefined, stage: StageDef, units: readonly UnitState[], source: UnitState, weapon: WeaponDef, target: UnitState) {
  const { power, accuracy, tags } = state?.operation && weapon.kind !== 'map'
    ? tactics(state, stage, source, target) : { power: 100, accuracy: 0, tags: [] };
  const rate = calculateHitRate(stage, units, source, weapon, target);
  return { tags, hitRate: hasSpirit(target, 8) ? 0 : Math.min(100, rate + accuracy),
    damage: Math.max(1, Math.floor(calculateDamage(source, weapon, target) * power / 100)) };
}

export function buildBattleForecast(stage: StageDef, allUnits: readonly UnitState[], attacker: UnitState, weapon: WeaponDef, defender: UnitState, state?: BattleState) {
  const counterWeapon = selectCounterWeapon(stage, attacker, defender);
  const attack = strikeEstimate(state, stage, allUnits, attacker, weapon, defender);
  const counter = counterWeapon && strikeEstimate(state, stage, allUnits, defender, counterWeapon, attacker);
  const difference = getUnitDerivedStats(attacker).speed - getUnitDerivedStats(defender).speed;
  return {
    weapon, ...attack, counterTags: counter?.tags ?? [], doubleAttack: difference >= 50,
    counterWeapon, counterHitRate: counter?.hitRate ?? 0,
    counterDamage: counter?.damage ?? 0,
    counterDoubleAttack: counterWeapon !== null && difference <= -50,
  };
}

export function calculateKillExpAndMoney(allyLevelBefore: number, enemyUnit: UnitState): { exp: number; money: number } {
  const mech = getMech(enemyUnit.mechId);
  const diff = enemyUnit.level - allyLevelBefore;
  let exp = mech.rewardExp * enemyUnit.level;
  if (diff >= 0) exp = exp * (Math.min(diff, 8) + 2) * 0.5;
  else exp /= Math.max(diff, -5) * -1 * 2;
  return { exp: Math.max(1, Math.floor(exp)), money: mech.rewardMoney * 10 };
}

function rewardKill(state: BattleState, source: UnitState, target: UnitState): void {
  if (source.side !== 'ally' || target.side !== 'enemy') return;
  const reward = calculateKillExpAndMoney(source.level, target);
  if (state.operation?.drill) reward.money = 0;
  state.money += reward.money;
  state.presentationEvents.push({ type: 'reward', unitId: source.id, ...reward });
  awardExperience(state, source, reward.exp);
}

function endAction(unit: UnitState): void {
  unit.hasActed = true;
  unit.originBeforeMove = null;
}

function strike(state: BattleState, stage: StageDef, source: UnitState, weapon: WeaponDef, target: UnitState, counter: boolean, rng: () => number, options: CombatOptions, estimate?: { hitRate: number; damage: number }): void {
  if (source.hp <= 0 || target.hp <= 0 || !state.units.includes(source) || !state.units.includes(target)) return;
  const roll = estimate ?? strikeEstimate(undefined, stage, state.units, source, weapon, target);
  const hit = weapon.kind === 'map' || rng() * 100 < roll.hitRate;
  const damage = hit ? roll.damage : 0;
  const oldHp = target.hp;
  target.hp = Math.max(0, target.hp - damage);
  state.presentationEvents.push({ type: 'combatStrike', attackerId: source.id, defenderId: target.id, weaponId: weapon.id, hit, damage, remainingHp: target.hp, counter });
  if (hit) {
    // Keep the impact position available even when the victim is about to be removed.
    if (!options.scripted && !state.eventDepth) notifyEnemyHit(state, target, stage);
    state.presentationEvents.push({ type: 'hpChange', unitId: target.id, amount: target.hp - oldHp, remainingHp: target.hp });
    const op = state.operation;
    if (op && source.side === 'ally' && !state.eventDepth) {
      if (weapon.kind !== 'map' && supported(state.units, source)) op.linked++;
      if (!target.hp) {
        op.kills++;
        if (counter) op.counters++;
        if (!op.pilots.includes(source.pilotId)) op.pilots.push(source.pilotId);
      }
    }
    if (target.hp === 0) rewardKill(state, source, target);
    processDamageConsequences(state, stage, rng);
  }
}

/** Mutates only the supplied state; every strike is recorded before its event consequences. */
export function resolveAttack(state: BattleState, attackerId: string, weapon: WeaponDef, defenderId: string, rng: () => number = Math.random, options: CombatOptions = {}): void {
  if (weapon.kind === 'map') { resolveMapWeapon(state, attackerId, weapon, rng, options); return; }
  if (weapon.kind === 'repair') { resolveRepair(state, attackerId, defenderId, options); return; }
  const stage = options.stage ?? getStage(state.stageId);
  const attacker = requireUnit(state, attackerId);
  const defender = requireUnit(state, defenderId);
  if ((!options.scripted && attacker.hasActed) || !canTargetUnitWithWeapon(stage, attacker, defender, weapon, !!options.scripted)) throw new Error('Illegal attack');
  const forecast = buildBattleForecast(stage, state.units, attacker, weapon, defender, options.scripted ? undefined : state);
  const counter = state.operation ? { damage: forecast.counterDamage, hitRate: forecast.counterHitRate } : undefined;
  endAction(attacker);
  strike(state, stage, attacker, weapon, defender, false, rng, options, state.operation ? forecast : undefined);
  if (terminal(state)) return;
  if (forecast.counterWeapon && canTargetUnitWithWeapon(stage, defender, attacker, forecast.counterWeapon, true)) strike(state, stage, defender, forecast.counterWeapon, attacker, true, rng, options, counter);
  if (terminal(state)) return;
  if (forecast.doubleAttack && canTargetUnitWithWeapon(stage, attacker, defender, weapon, true)) strike(state, stage, attacker, weapon, defender, false, rng, options, state.operation ? forecast : undefined);
  else if (forecast.counterDoubleAttack && forecast.counterWeapon && canTargetUnitWithWeapon(stage, defender, attacker, forecast.counterWeapon, true)) strike(state, stage, defender, forecast.counterWeapon, attacker, true, rng, options, counter);
}

export function resolveMapWeapon(state: BattleState, attackerId: string, weapon: WeaponDef = getWeapon(66), rng: () => number = Math.random, options: CombatOptions = {}): void {
  const stage = options.stage ?? getStage(state.stageId);
  const attacker = requireUnit(state, attackerId);
  if (weapon.id !== 66 || attacker.carrierUnitId !== null || isPendingLaunch(attacker) || (!options.scripted && attacker.hasActed)) throw new Error('Illegal MAP weapon action');
  const targets = getValidTargetsForWeapon(stage, state.units, attacker, weapon, !!options.scripted);
  if (!targets.length && !options.scripted) throw new Error('MAP weapon has no targets');
  endAction(attacker);
  state.presentationEvents.push({ type: 'mapWeapon', unitId: attackerId, weaponId: weapon.id, targetIds: targets.map(t => t.id) });
  for (const target of targets) {
    if (state.phase === 'victory' || state.phase === 'defeat') break;
    strike(state, stage, attacker, weapon, target, false, rng, options);
  }
}

export function resolveRepair(state: BattleState, repairerId: string, targetId: string, options: CombatOptions = {}): void {
  const stage = options.stage ?? getStage(state.stageId);
  const repairer = requireUnit(state, repairerId);
  const target = requireUnit(state, targetId);
  if ((!options.scripted && repairer.hasActed) || !canTargetUnitWithWeapon(stage, repairer, target, getWeapon(164), !!options.scripted)) throw new Error('Illegal repair');
  const amount = healUnit(target, getUnitDerivedStats(repairer).maxHp / 2);
  endAction(repairer);
  state.presentationEvents.push({ type: 'hpChange', unitId: targetId, amount, remainingHp: target.hp });
}
