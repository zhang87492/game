import { describe, expect, it } from 'vitest';
import { getStage, getWeapon } from '../src/data/catalog';
import {
  computeReachableTiles, findMovePath, getEffectiveWeaponRange, getTerrainMovementCost,
  canUseWeaponAfterMove, canTargetUnitWithWeapon, getValidTargetsForWeapon, getWeaponRangeOverlay,
} from '../src/engine';
import type { UnitDomain } from '../src/types/game';
import { arena, battle, unit } from './engineFixtures';
import { moveUnit } from '../src/engine/carrier';

describe('Seam 2: terrain and weighted tactical routes', () => {
  it.each([1, 3, 7, 14])('uses Stage %i style and column-major coordinates for all domains', stageId => {
    const stage = getStage(stageId);
    expect(stage.mapStyle).toBe(stageId === 1 ? 'A' : stageId === 3 ? 'B' : stageId === 7 ? 'C' : 'D');
    // Test real stage tiles against independent reference table literals.
    const expected = [1, 1, 2];
    for (const domain of [0, 1, 2] satisfies UnitDomain[]) {
      let checked = 0;
      for (let x = 1; x <= stage.interiorWidth; x++) for (let y = 1; y <= stage.interiorHeight; y++) {
        if (stage.grid[x][y] === 1) { expect(getTerrainMovementCost(stage, { x, y }, domain)).toBe(expected[domain]); checked++; }
      }
      expect(checked).toBeGreaterThan(0);
      expect(getTerrainMovementCost(stage, { x: 0, y: 1 }, domain)).toBe(Infinity);
    }
  });

  it.each(['A', 'B', 'C', 'D'] as const)('charges Air 1, Land 4, Sea 1 to enter water in style %s', style => {
    const stage = arena(style); stage.grid[3][2] = 5;
    for (const [domain, cost] of [[0, 1], [1, 4], [2, 1]] as const) {
      const mover = unit('mover', { domain });
      expect(computeReachableTiles(stage, [mover], mover).find(p => p.x === 3 && p.y === 2)?.cost).toBe(cost);
    }
  });

  it.each([
    ['A', 4, [3, 2, 1]], ['B', 8, [6, 2, 2]], ['A', 6, [6, 6, 3]],
    ['A', 5, [6, 1, 6]], ['C', 3, [6, 2, 2]], ['C', 4, [6, 6, 6]],
    ['D', 10, [6, 6, 6]],
  ] as const)('limits six movement points on %s terrain %i', (style, kind, distances) => {
    const stage = arena(style, 8, 1);
    for (let x = 2; x <= 8; x++) stage.grid[x][1] = kind;
    for (const domain of [0, 1, 2] as const) {
      const mover = unit('u', { x: 1, y: 1, domain });
      const tiles = computeReachableTiles(stage, [mover], mover);
      expect(Math.max(...tiles.map(p => p.x)) - 1).toBe(distances[domain]);
    }
  });

  it.each([8, 9, 11])('cannot enter indoor wall kind %i even with Air movement', kind => {
    const stage = arena('C'); stage.grid[3][2] = kind;
    for (const domain of [0, 1, 2] satisfies UnitDomain[]) {
      const mover = unit('u', { domain });
      expect(findMovePath(stage, [mover], mover, { x: 3, y: 2 })).toBeNull();
    }
  });

  it('blocks space kind 11 and prefers a cheaper detour over a direct mountain route', () => {
    const space = arena('D'); space.grid[3][2] = 11;
    expect(getTerrainMovementCost(space, { x: 3, y: 2 }, 0)).toBe(Infinity);
    const stage = arena(); const mover = unit('u', { x: 1 });
    stage.grid[2][2] = 4; stage.grid[3][2] = 4;
    const reachable = computeReachableTiles(stage, [mover], mover);
    expect(reachable.find(p => p.x === 4 && p.y === 2)?.cost).toBe(5);
    const path = findMovePath(stage, [mover], mover, { x: 4, y: 2 });
    expect(path).toHaveLength(6);
    expect(path?.[0]).toEqual({ x: 1, y: 2 });
    expect(path?.at(-1)).toEqual({ x: 4, y: 2 });
  });

  it('extends movement 6 -> 9 -> 11 with 加速 and 疾风, without stacking', () => {
    const stage = arena(); const mover = unit('u', { x: 1, y: 1 });
    const farthest = () => Math.max(...computeReachableTiles(stage, [mover], mover).filter(p => p.y === 1).map(p => p.x));
    expect(farthest()).toBe(7);
    mover.activeSpirits = [1]; expect(farthest()).toBe(10);
    mover.activeSpirits = [1, 7]; expect(farthest()).toBe(12);
  });

  it.each([
    // mover, blocker, terrain, can pass
    [0, 1, 1, true], [0, 0, 1, false], [0, 2, 5, false],
    [1, 1, 1, false], [1, 0, 1, false], [1, 2, 1, false],
    [2, 1, 5, true], [2, 1, 1, false], [2, 0, 5, false], [2, 2, 5, false],
  ] as const)('domain %i crossing enemy %i on terrain %i: %s', (domain, other, terrain, pass) => {
    const stage = arena('A', 3, 1);
    stage.grid[2][1] = terrain;
    const mover = unit('m', { x: 1, y: 1, domain });
    const enemy = unit('e', { x: 2, y: 1, side: 'enemy', domain: other });
    const state = battle([mover, enemy]);
    const end = { x: 3, y: 1 };
    expect(findMovePath(stage, state.units, mover, enemy)).toBeNull();
    if (pass) {
      expect(moveUnit(state, mover.id, end, stage)).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }, end]);
      expect(enemy.x).toBe(2);
    } else {
      expect(() => moveUnit(state, mover.id, end, stage)).toThrow('Destination is not reachable');
    }
  });

  it.each([0, 1, 2] as const)('carrier intercepts enemy domain %i even over water', domain => {
    const stage = arena('A', 3, 1);
    stage.grid[2][1] = 5;
    const mover = unit('enemy', { x: 1, y: 1, side: 'enemy', domain });
    const guard = unit('guard', { x: 2, y: 1, domain: 1 });
    const path = () => findMovePath(stage, [mover, guard], mover, { x: 3, y: 1 });
    expect(!!path()).toBe(domain !== 1);
    guard.pilotId = 54;
    expect(path()).toBeNull();
  });

  it('traverses allies but stops only on empty tiles or Bright’s carrier; enemies block the corridor', () => {
    const stage = arena('A', 8, 1);
    const mover = unit('u', { x: 1, y: 1 });
    const blocker = unit('b', { x: 2, y: 1 });
    const units = [mover, blocker];
    expect(findMovePath(stage, units, mover, { x: 3, y: 1 })).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }]);
    expect(findMovePath(stage, units, mover, blocker)).toBeNull();
    blocker.pilotId = 54; expect(findMovePath(stage, units, mover, blocker)).toHaveLength(2);
    blocker.side = 'enemy'; expect(findMovePath(stage, units, mover, { x: 3, y: 1 })).toBeNull();
    blocker.carrierUnitId = 'off-map'; expect(findMovePath(stage, units, mover, { x: 3, y: 1 })).not.toBeNull();
    blocker.carrierUnitId = null; blocker.hp = 0; expect(findMovePath(stage, units, mover, { x: 3, y: 1 })).not.toBeNull();
    expect(findMovePath(stage, units, mover, mover)).toEqual([{ x: 1, y: 1 }]);
  });
});

describe('Seam 2: weapon selection and overlays', () => {
  it('decodes ROM ranges and preserves the no-weapon sentinel', () => {
    expect(getEffectiveWeaponRange({ ...getWeapon(11), range: 230 })).toBe(6);
    expect(getEffectiveWeaponRange({ ...getWeapon(11), range: 231 })).toBe(7);
    expect(getEffectiveWeaponRange(getWeapon(164))).toBe(1);
    expect(getEffectiveWeaponRange(getWeapon(0))).toBe(0);
    expect(getEffectiveWeaponRange({ ...getWeapon(11), range: 0 })).toBe(0);
  });
  it('enforces the ranged blind spot, outer range, moved restriction and counter exception', () => {
    const stage = arena(); const attacker = unit('a'); const target = unit('t', { side: 'enemy', x: 3 });
    const weapon = getWeapon(11);
    expect(canTargetUnitWithWeapon(stage, attacker, target, weapon)).toBe(false);
    target.x = 4; expect(canTargetUnitWithWeapon(stage, attacker, target, weapon)).toBe(true);
    target.x = 6; expect(canTargetUnitWithWeapon(stage, attacker, target, weapon)).toBe(true);
    target.x = 7; expect(canTargetUnitWithWeapon(stage, attacker, target, weapon)).toBe(false);
    target.x = 4; attacker.hasMoved = true;
    expect(canTargetUnitWithWeapon(stage, attacker, target, weapon)).toBe(false);
    expect(canTargetUnitWithWeapon(stage, attacker, target, weapon, true)).toBe(true);
    expect(getWeaponRangeOverlay(stage, attacker, weapon)).toEqual([]);
    expect(canUseWeaponAfterMove(getWeapon(1))).toBe(true);
    expect(canUseWeaponAfterMove(weapon)).toBe(false);
  });
  it('permits MAP after moving but excludes adjacent and Sea targets', () => {
    const stage = arena(); const attacker = unit('a', { hasMoved: true });
    const adjacent = unit('adj', { side: 'enemy', x: 3 });
    const distant = unit('far', { side: 'enemy', x: 4 });
    const sea = unit('sea', { side: 'enemy', x: 5, domain: 2 });
    expect(canUseWeaponAfterMove(getWeapon(66))).toBe(true);
    expect(getValidTargetsForWeapon(stage, [adjacent, distant, sea], attacker, getWeapon(66)).map(u => u.id)).toEqual(['far']);
    const overlay = getWeaponRangeOverlay(stage, attacker, getWeapon(66));
    expect(overlay).not.toContainEqual({ x: 3, y: 2 });
    expect(overlay).toContainEqual({ x: 4, y: 2 });
    distant.carrierUnitId = 'carrier';
    expect(canTargetUnitWithWeapon(stage, attacker, distant, getWeapon(66))).toBe(false);
  });
  it('repairs only injured adjacent allies and cannot repair self or boarded passengers', () => {
    const stage = arena(); const healer = unit('h', { hasMoved: true });
    const target = unit('t', { x: 3, hp: 100 }); const repair = getWeapon(164);
    expect(canTargetUnitWithWeapon(stage, healer, target, repair)).toBe(true);
    target.hp = 320; expect(canTargetUnitWithWeapon(stage, healer, target, repair)).toBe(false);
    target.hp = 100; target.side = 'enemy'; expect(canTargetUnitWithWeapon(stage, healer, target, repair)).toBe(false);
    target.side = 'ally'; target.carrierUnitId = 'ship'; expect(canTargetUnitWithWeapon(stage, healer, target, repair)).toBe(false);
    expect(canTargetUnitWithWeapon(stage, healer, healer, repair)).toBe(false);
  });
});
