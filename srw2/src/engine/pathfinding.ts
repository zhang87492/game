import { getTerrainInfo } from '../data/catalog';
import type { GridPosition, StageDef, UnitDomain, UnitState, WeaponDef } from '../types/game';
import { getUnitDerivedStats } from './stats';
import { isCarrierUnit } from './carrier';

export interface ReachableTile extends GridPosition { cost: number; remainingMovement: number }
export const positionKey = (p: GridPosition): string => `${p.x},${p.y}`;
export const manhattanDistance = (a: GridPosition, b: GridPosition): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const isOnMap = (unit: UnitState): boolean => unit.hp > 0 && unit.carrierUnitId === null;

/** An uncommitted move must retain a free tile for undo. Launch origins belong to the carrier. */
export function isReservedMoveOrigin(units: readonly UnitState[], unitId: string, position: GridPosition): boolean {
  return units.some(u => u.id !== unitId && isOnMap(u) && !u.hasActed && u.originBeforeMove &&
    !u.originBeforeMove.launchedFromCarrierId && u.originBeforeMove.x === position.x && u.originBeforeMove.y === position.y);
}

export function isPendingLaunch(unit: UnitState): boolean {
  return !!unit.originBeforeMove?.launchedFromCarrierId && !unit.hasMoved;
}

export function getTerrainMovementCost(stage: StageDef, position: GridPosition, domain: UnitDomain): number {
  const { x, y } = position;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x <= 0 || y <= 0 || x >= stage.borderedWidth - 1 || y >= stage.borderedHeight - 1) return Infinity;
  const terrain = getTerrainInfo(stage.mapStyle, stage.grid[x][y]);
  const cost = terrain.movementCosts[domain];
  return terrain.movementCosts[0] >= 9999 || cost >= 999 ? Infinity : cost;
}

/** Dijkstra uses stable cardinal order to make tied routes reproducible. */
function search(stage: StageDef, start: GridPosition, domain: UnitDomain, budget: number, blocked: (p: GridPosition) => boolean, reverse = false) {
  const costs = new Map<string, number>([[positionKey(start), 0]]);
  const previous = new Map<string, GridPosition>();
  const pending = [{ ...start, cost: 0 }];
  while (pending.length) {
    pending.sort((a, b) => a.cost - b.cost);
    const current = pending.shift()!;
    if (costs.get(positionKey(current)) !== current.cost) continue;
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
      const next = { x: current.x + dx, y: current.y + dy };
      const entering = getTerrainMovementCost(stage, next, domain);
      if (!Number.isFinite(entering) || blocked(next)) continue;
      const step = reverse ? getTerrainMovementCost(stage, current, domain) : entering;
      const cost = current.cost + step;
      const key = positionKey(next);
      if (cost > budget || cost >= (costs.get(key) ?? Infinity)) continue;
      costs.set(key, cost);
      previous.set(key, { x: current.x, y: current.y });
      pending.push({ ...next, cost });
    }
  }
  return { costs, previous };
}

/** Remaining cost TO the goal, accounting for directional entry costs, ignoring units. */
export function computeTerrainDistanceMap(stage: StageDef, goal: GridPosition, domain: UnitDomain): Map<string, number> {
  return search(stage, goal, domain, Infinity, () => false, true).costs;
}

/** Transit only. Enemy-occupied destinations are still excluded below. */
function canPassEnemy(stage: StageDef, mover: UnitState, enemy: UnitState): boolean {
  if (isCarrierUnit(enemy) || enemy.domain !== 1) return false;
  if (mover.domain === 0) return true;
  const seaTile = 5;
  return mover.domain === 2 && stage.grid[enemy.x][enemy.y] === seaTile;
}

function movementSearch(stage: StageDef, units: readonly UnitState[], unit: UnitState) {
  const blockers = new Set(units.filter(u =>
    isOnMap(u) && u.side !== unit.side && !canPassEnemy(stage, unit, u)
  ).map(positionKey));
  return search(stage, unit, unit.domain, getUnitDerivedStats(unit).effectiveMovement, p => blockers.has(positionKey(p)));
}

export function computeReachableTiles(stage: StageDef, units: readonly UnitState[], unit: UnitState): ReachableTile[] {
  if (unit.hp <= 0 || unit.carrierUnitId !== null) return [];
  const { costs } = movementSearch(stage, units, unit);
  const result: ReachableTile[] = [];
  for (const [key, cost] of costs) {
    const [x, y] = key.split(',').map(Number);
    if (isReservedMoveOrigin(units, unit.id, { x, y })) continue;
    const occupants = units.filter(u => u.id !== unit.id && isOnMap(u) && u.x === x && u.y === y);
    if ((x !== unit.x || y !== unit.y) && occupants.some(u => u.side !== unit.side || !isCarrierUnit(u) || unit.side !== 'ally')) continue;
    if (unit.originBeforeMove?.launchedFromCarrierId && occupants.length) continue;
    result.push({ x, y, cost, remainingMovement: getUnitDerivedStats(unit).effectiveMovement - cost });
  }
  return result;
}

/** Includes both origin and destination; null denotes an illegal destination. */
export function findMovePath(stage: StageDef, units: readonly UnitState[], unit: UnitState, targetPos: GridPosition): GridPosition[] | null {
  if (!computeReachableTiles(stage, units, unit).some(p => p.x === targetPos.x && p.y === targetPos.y)) return null;
  const { previous } = movementSearch(stage, units, unit);
  const path: GridPosition[] = [{ x: targetPos.x, y: targetPos.y }];
  let point = path[0];
  while (point.x !== unit.x || point.y !== unit.y) {
    const parent = previous.get(positionKey(point));
    if (!parent) return null;
    path.unshift(parent);
    point = parent;
  }
  return path;
}

export function getEffectiveWeaponRange(weapon: WeaponDef): number {
  if (weapon.id === 0 || weapon.range <= 0) return 0;
  if (weapon.id === 164) return 1;
  return weapon.range >= 128 ? weapon.range & 0x0f : weapon.range;
}

export function canUseWeaponAfterMove(weapon: WeaponDef): boolean {
  return getEffectiveWeaponRange(weapon) === 1 || weapon.kind === 'map' || weapon.kind === 'repair';
}

function distanceInRange(attacker: GridPosition, target: GridPosition, weapon: WeaponDef): boolean {
  const range = getEffectiveWeaponRange(weapon);
  const d = manhattanDistance(attacker, target);
  return range === 1 ? d === 1 : range > 1 && d >= 2 && d <= range;
}

export function canTargetUnitWithWeapon(stage: StageDef, attacker: UnitState, target: UnitState, weapon: WeaponDef, ignoreMovedConstraint = false): boolean {
  if (!isOnMap(attacker) || !isOnMap(target)) return false;
  if (isPendingLaunch(attacker)) return false;
  if (!ignoreMovedConstraint && attacker.hasMoved && !canUseWeaponAfterMove(weapon)) return false;
  if (target.x <= 0 || target.y <= 0 || target.x >= stage.borderedWidth - 1 || target.y >= stage.borderedHeight - 1) return false;
  if (!distanceInRange(attacker, target, weapon)) return false;
  if (weapon.kind === 'repair') return attacker.id !== target.id && attacker.side === target.side && manhattanDistance(attacker, target) === 1 && target.hp < getUnitDerivedStats(target).maxHp;
  return attacker.side !== target.side && weapon.power[target.domain] > 0;
}

export function getValidTargetsForWeapon(stage: StageDef, units: readonly UnitState[], attacker: UnitState, weapon: WeaponDef, ignoreMovedConstraint = false): UnitState[] {
  return units.filter(u => canTargetUnitWithWeapon(stage, attacker, u, weapon, ignoreMovedConstraint));
}

/** Geometric overlay; target faction/domain checks belong to getValidTargetsForWeapon. */
export function getWeaponRangeOverlay(stage: StageDef, attacker: UnitState, weapon: WeaponDef, ignoreMovedConstraint = false): GridPosition[] {
  if (!isOnMap(attacker) || (!ignoreMovedConstraint && attacker.hasMoved && !canUseWeaponAfterMove(weapon))) return [];
  const result: GridPosition[] = [];
  for (let x = 1; x < stage.borderedWidth - 1; x += 1) for (let y = 1; y < stage.borderedHeight - 1; y += 1) {
    if (distanceInRange(attacker, { x, y }, weapon)) result.push({ x, y });
  }
  return result;
}
