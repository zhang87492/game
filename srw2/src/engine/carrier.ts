import { getStage, getTerrainInfo } from '../data/catalog';
import type { BattleState, EnginePresentationEvent, GridPosition, StageDef, UnitState } from '../types/game';
import { findMovePath, isOnMap, isPendingLaunch } from './pathfinding';
import { getUnitDerivedStats, healUnit } from './stats';

export function isCarrierUnit(unit: UnitState): boolean { return unit.side === 'ally' && unit.pilotId === 54; }

export function anchored(state: BattleState, unit: UnitState): boolean {
  return state.operation?.drill === 'hold' && isCarrierUnit(unit);
}

export function requireUnit(state: BattleState, id: string): UnitState {
  const unit = state.units.find(u => u.id === id && u.hp > 0);
  if (!unit) throw new Error(`Living unit not found: ${id}`);
  return unit;
}

export function syncCarrierPassengers(state: BattleState, carrier: UnitState): void {
  for (const passenger of state.units.filter(u => u.carrierUnitId === carrier.id)) {
    passenger.x = carrier.x;
    passenger.y = carrier.y;
  }
}

export function boardCarrier(state: BattleState, passengerId: string, carrierId: string): void {
  const passenger = requireUnit(state, passengerId);
  const carrier = requireUnit(state, carrierId);
  if (!isCarrierUnit(carrier) || passenger.side !== 'ally' || passenger.id === carrier.id || isCarrierUnit(passenger) || passenger.hasActed || passenger.carrierUnitId !== null) throw new Error('Unit cannot board this carrier');
  if (passenger.x !== carrier.x || passenger.y !== carrier.y) {
    if (passenger.hasMoved) throw new Error('Passenger has already moved');
    const path = findMovePath(getStage(state.stageId), state.units, passenger, carrier);
    if (!path) throw new Error('Carrier is not reachable');
    passenger.x = carrier.x;
    passenger.y = carrier.y;
    state.presentationEvents.push({ type: 'unitMove', unitId: passenger.id, path });
  }
  passenger.carrierUnitId = carrier.id;
  passenger.hasMoved = false;
  passenger.hasActed = true;
  passenger.originBeforeMove = null;
  state.presentationEvents.push({ type: 'board', unitId: passenger.id, carrierId });
}

export function getLaunchablePassengers(state: BattleState, carrierId: string): UnitState[] {
  const carrier = state.units.find(u => u.id === carrierId && u.hp > 0 && isCarrierUnit(u));
  return carrier ? state.units.filter(u => u.carrierUnitId === carrierId && !u.hasActed && u.hp > 0) : [];
}

export function beginPassengerLaunch(state: BattleState, passengerId: string): UnitState {
  const passenger = requireUnit(state, passengerId);
  const carrier = passenger.carrierUnitId === null ? undefined : state.units.find(u => u.id === passenger.carrierUnitId && u.hp > 0 && isCarrierUnit(u));
  if (!carrier || passenger.hasActed) throw new Error('Passenger cannot launch');
  passenger.x = carrier.x;
  passenger.y = carrier.y;
  passenger.originBeforeMove = { x: carrier.x, y: carrier.y, launchedFromCarrierId: carrier.id };
  passenger.carrierUnitId = null;
  passenger.hasMoved = false;
  state.selectedUnitId = passenger.id;
  state.presentationEvents.push({ type: 'launch', unitId: passenger.id, carrierId: carrier.id });
  return passenger;
}

export function moveUnit(state: BattleState, unitId: string, destination: GridPosition, stage: StageDef = getStage(state.stageId)): GridPosition[] {
  const unit = requireUnit(state, unitId);
  if (anchored(state, unit)) throw new Error('守卫中的母舰必须留在原位');
  if (unit.hasActed || unit.hasMoved || unit.carrierUnitId !== null) throw new Error('Unit cannot move');
  if (unit.x === destination.x && unit.y === destination.y) throw new Error('Select a different destination');
  const path = findMovePath(stage, state.units, unit, destination);
  if (!path) throw new Error('Destination is not reachable');
  unit.originBeforeMove ??= { x: unit.x, y: unit.y };
  unit.x = destination.x;
  unit.y = destination.y;
  unit.hasMoved = true;
  syncCarrierPassengers(state, unit);
  state.presentationEvents.push({ type: 'unitMove', unitId, path });
  const carrier = state.units.find(u => u.id !== unit.id && isOnMap(u) && isCarrierUnit(u) && u.x === unit.x && u.y === unit.y);
  if (carrier && !unit.originBeforeMove.launchedFromCarrierId) boardCarrier(state, unit.id, carrier.id);
  return path;
}

export function waitUnit(state: BattleState, unitId: string): void {
  const unit = requireUnit(state, unitId);
  if (state.phase !== 'ally' || unit.side !== 'ally' || !isOnMap(unit) || unit.hasActed || isPendingLaunch(unit)) throw new Error('Move out of the carrier before waiting');
  unit.hasActed = true;
  unit.originBeforeMove = null;
}

export function cancelMove(state: BattleState, unitId: string): void {
  const unit = requireUnit(state, unitId);
  const origin = unit.originBeforeMove;
  if (unit.hasActed || !origin) throw new Error('Movement can only be undone before acting');
  const from = { x: unit.x, y: unit.y };
  const carrier = origin.launchedFromCarrierId ? requireUnit(state, origin.launchedFromCarrierId) : null;
  if (!carrier && state.units.some(other => other.id !== unit.id && isOnMap(other) && other.x === origin.x && other.y === origin.y)) throw new Error('Undo destination is occupied');
  unit.x = carrier?.x ?? origin.x;
  unit.y = carrier?.y ?? origin.y;
  unit.carrierUnitId = carrier?.id ?? null;
  unit.hasMoved = false;
  unit.hasActed = false;
  unit.originBeforeMove = null;
  syncCarrierPassengers(state, unit);
  state.presentationEvents.push({ type: 'unitMove', unitId, path: [from, { x: unit.x, y: unit.y }] });
}

export function applyTurnStartRecovery(stage: StageDef, units: readonly UnitState[]): EnginePresentationEvent[] {
  const effects: EnginePresentationEvent[] = [];
  for (const unit of units) {
    unit.activeSpirits = [];
    unit.hasMoved = false;
    unit.hasActed = false;
    unit.originBeforeMove = null;
    if (unit.hp <= 0) continue;
    if (unit.carrierUnitId !== null || getTerrainInfo(stage.mapStyle, stage.grid[unit.x][unit.y]).isSupply) {
      const amount = healUnit(unit, Math.floor(getUnitDerivedStats(unit).maxHp * 0.3));
      if (amount) effects.push({ type: 'hpChange', unitId: unit.id, amount, remainingHp: unit.hp });
    }
  }
  return effects;
}
