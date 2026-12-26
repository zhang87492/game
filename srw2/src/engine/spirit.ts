import { getSpirit, getStage } from '../data/catalog';
import type { BattleState, GridPosition, SpiritId, StageDef, UnitState } from '../types/game';
import { getTerrainMovementCost, isOnMap, isPendingLaunch, isReservedMoveOrigin } from './pathfinding';
import { getUnitDerivedStats, healUnit, syncGetterSp } from './stats';
import { anchored, requireUnit, syncCarrierPassengers } from './carrier';
import { processDamageConsequences } from './events';
import { notifyEnemyHit } from './alert';

export interface SpiritTarget { unitId?: string; position?: GridPosition }
const buffSpirits = new Set<SpiritId>([1, 2, 3, 4, 6, 7, 8, 10, 16]);

export function canCastSpirit(caster: UnitState, spiritId: SpiritId): boolean {
  return caster.hp > 0 && caster.side === 'ally' && caster.carrierUnitId === null && !caster.hasActed && caster.sp >= getSpirit(spiritId).spCost;
}

/** Target validation precedes charging SP, so cancelled/invalid selections cost nothing. */
export function castSpirit(state: BattleState, casterId: string, spiritId: SpiritId, target: SpiritTarget = {}, rng: () => number = Math.random, stage: StageDef = getStage(state.stageId)): void {
  const caster = requireUnit(state, casterId);
  if (!canCastSpirit(caster, spiritId)) throw new Error('Spirit cannot be cast');
  let ally: UnitState | undefined;
  if ([5, 11, 12].includes(spiritId)) {
    ally = target.unitId ? state.units.find(u => u.id === target.unitId && u.hp > 0 && u.side === 'ally') : undefined;
    if (!ally) throw new Error('Select a living ally');
  }
  if (spiritId === 12) {
    if (!ally || anchored(state, ally) || ally.carrierUnitId !== null || isPendingLaunch(ally) || !target.position || !Number.isFinite(getTerrainMovementCost(stage, target.position, ally.domain)) || isReservedMoveOrigin(state.units, ally.id, target.position) || state.units.some(u => isOnMap(u) && u.x === target.position!.x && u.y === target.position!.y)) throw new Error('Teleport requires an empty unreserved passable interior tile and a launched ally');
  }
  const cost = getSpirit(spiritId).spCost;
  caster.sp -= cost;
  syncGetterSp(caster);
  state.presentationEvents.push({ type: 'spirit', unitId: caster.id, spiritId, spCost: cost });
  const heal = (unit: UnitState, amount: number) => {
    const gained = healUnit(unit, amount);
    if (gained) state.presentationEvents.push({ type: 'hpChange', unitId: unit.id, amount: gained, remainingHp: unit.hp });
  };
  if (buffSpirits.has(spiritId)) {
    if (!caster.activeSpirits.includes(spiritId)) caster.activeSpirits.push(spiritId);
  } else if (spiritId === 0 || spiritId === 9) heal(caster, spiritId === 0 ? 50 : getUnitDerivedStats(caster).maxHp);
  else if (spiritId === 5 || spiritId === 11) heal(ally!, spiritId === 5 ? 50 : getUnitDerivedStats(ally!).maxHp);
  else if (spiritId === 13 || spiritId === 15 || spiritId === 18) {
    for (const unit of state.units.filter(u => u.side === 'ally' && u.hp > 0)) heal(unit, spiritId === 13 ? 50 : spiritId === 15 ? 100 : getUnitDerivedStats(unit).maxHp);
  } else if (spiritId === 12) {
    const unit = ally!;
    const from = { x: unit.x, y: unit.y };
    unit.x = target.position!.x;
    unit.y = target.position!.y;
    unit.originBeforeMove = null;
    syncCarrierPassengers(state, unit);
    state.presentationEvents.push({ type: 'unitMove', unitId: unit.id, path: [from, { x: unit.x, y: unit.y }], teleport: true });
  } else if (spiritId === 14 || spiritId === 17) {
    const enemies = state.units.filter(u => u.side === 'enemy' && u.hp > 0);
    state.presentationEvents.push({ type: 'mapWeapon', unitId: caster.id, weaponId: 66, targetIds: enemies.map(u => u.id) });
    for (const enemy of enemies) {
      if (!state.units.includes(enemy) || enemy.hp <= 0) continue;
      const oldHp = enemy.hp;
      const damage = Math.round(rng() * (spiritId === 14 ? 100 : 250));
      if (damage > 0) notifyEnemyHit(state, enemy, stage);
      enemy.hp = Math.max(0, oldHp - damage);
      state.presentationEvents.push({ type: 'hpChange', unitId: enemy.id, amount: enemy.hp - oldHp, remainingHp: enemy.hp });
      if (!enemy.hp && state.operation) {
        state.operation.kills++;
        if (!state.operation.pilots.includes(caster.pilotId)) state.operation.pilots.push(caster.pilotId);
      }
      processDamageConsequences(state, stage, rng);
      if (state.phase === 'victory' || state.phase === 'defeat') break;
    }
  }
}
