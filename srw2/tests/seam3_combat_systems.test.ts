import { describe, expect, it } from 'vitest';
import { getStage, getWeapon } from '../src/data/catalog';
import {
  calculateHitRate, calculateDamage, selectCounterWeapon, buildBattleForecast, calculateKillExpAndMoney,
  resolveAttack, resolveMapWeapon, resolveRepair, getLevelGrowthBonus, getLevelForExp, getUnitDerivedStats,
  castSpirit, getAvailableTransforms, applyTransform, boardCarrier, beginPassengerLaunch, cancelMove,
  moveUnit, getLaunchablePassengers, applyTurnStartRecovery, createBattleStateForStage, waitUnit, findMovePath,
} from '../src/engine';
import type { SpiritId } from '../src/types/game';
import { arena, battle, unit } from './engineFixtures';

describe('Seam 3: combat mathematics and exchanges', () => {
  it('uses terrain and distance, bypasses terrain for Sea, and applies 瞄准 after multiplication', () => {
    const stage = arena(); const a = unit('a'); const d = unit('d', { side: 'enemy', x: 4 });
    const weapon = { ...getWeapon(11), accuracy: 80 };
    expect(calculateHitRate(stage, [a, d], a, weapon, d)).toBe(80);
    stage.grid[4][2] = 7; expect(calculateHitRate(stage, [a, d], a, weapon, d)).toBe(64);
    d.domain = 2; expect(calculateHitRate(stage, [a, d], a, weapon, d)).toBe(80);
    d.domain = 1; d.x = 6; expect(calculateHitRate(stage, [a, d], a, weapon, d)).toBe(72);
    a.activeSpirits = [2]; expect(calculateHitRate(stage, [a, d], a, weapon, d)).toBe(82);
  });
  it('prioritizes 回避 over 必杀 and halves enemy hit after the 100% cap with 干扰', () => {
    const stage = arena(); const a = unit('a', { side: 'enemy', activeSpirits: [6] });
    const d = unit('d', { x: 3, activeSpirits: [8, 16] });
    expect(calculateHitRate(stage, [a, d], a, getWeapon(1), d)).toBe(0);
    d.activeSpirits = [16]; expect(calculateHitRate(stage, [a, d], a, getWeapon(1), d)).toBe(100);
    a.activeSpirits = []; expect(calculateHitRate(stage, [a, d], a, getWeapon(1), d)).toBe(50);
    d.hp = 0; expect(calculateHitRate(stage, [a, d], a, getWeapon(1), d)).toBe(100);
    expect(calculateHitRate(stage, [a, d], a, { ...getWeapon(1), accuracy: -100 }, d)).toBe(0);
  });
  it('stacks 热血, 强攻 and 防守 and clamps negative damage to one', () => {
    const a = unit('a'); const d = unit('d', { side: 'enemy' });
    expect(calculateDamage(a, getWeapon(1), d)).toBe(65);
    a.activeSpirits = [10]; expect(calculateDamage(a, getWeapon(1), d)).toBe(195);
    a.activeSpirits = [4]; expect(calculateDamage(a, getWeapon(1), d)).toBe(130);
    a.activeSpirits = [10, 4]; d.activeSpirits = [3]; expect(calculateDamage(a, getWeapon(1), d)).toBe(195);
    d.level = 1000; expect(calculateDamage(a, { ...getWeapon(1), power: [0, 0, 0] }, d)).toBe(1);
  });
  it('chooses highest counter firepower for the attacker domain and ignores defender movement', () => {
    const stage = arena(); const a = unit('a'); const d = unit('d', { x: 3, side: 'enemy', hasMoved: true });
    expect(selectCounterWeapon(stage, a, d)?.id).toBe(6);
    a.domain = 2; expect(selectCounterWeapon(stage, a, d)?.id).toBe(1);
    d.x = 4; expect(selectCounterWeapon(stage, a, d)).toBeNull();
  });
  it.each([false, true])('performs attack, counter, then the faster unit’s second strike (defender faster: %s)', defenderFaster => {
    const stage = arena();
    const a = unit('a', { level: defenderFaster ? 1 : 18, hp: 10000, activeSpirits: [6] });
    const d = unit('d', { x: 3, side: 'enemy', level: defenderFaster ? 18 : 1, hp: 10000, activeSpirits: [6] });
    const state = battle([a, d]);
    const forecast = buildBattleForecast(stage, state.units, a, getWeapon(1), d);
    expect(forecast.doubleAttack).toBe(!defenderFaster);
    expect(forecast.counterDoubleAttack).toBe(defenderFaster);
    resolveAttack(state, a.id, getWeapon(1), d.id, () => 0, { stage });
    expect(state.presentationEvents.filter(e => e.type === 'combatStrike').map(e => e.attackerId)).toEqual(defenderFaster ? ['a', 'd', 'd'] : ['a', 'd', 'a']);
    expect(a.hasActed).toBe(true);
  });
  it('requires a speed advantage of at least 50, not 49', () => {
    const stage = arena(); const a = unit('a', { level: 18 }); const d = unit('d', { x: 3, level: 1 });
    // Gundam speed growth is +3 per level: level 18 yields +51.
    expect(buildBattleForecast(stage, [a, d], a, getWeapon(1), d).doubleAttack).toBe(true);
    a.level = 17; expect(buildBattleForecast(stage, [a, d], a, getWeapon(1), d).doubleAttack).toBe(false);
  });
  it('grants EXP and money when an enemy dies to an allied counter on the enemy turn', () => {
    const stage = arena(); const ally = unit('ally', { x: 3, activeSpirits: [6] });
    const enemy = unit('enemy', { side: 'enemy', pilotId: 3, mechId: 54, hp: 1 });
    const state = battle([enemy, ally]); state.phase = 'enemy';
    resolveAttack(state, enemy.id, getWeapon(101), ally.id, () => 0, { stage });
    expect(state.units.map(u => u.id)).toEqual(['ally']);
    expect(ally.exp).toBe(18); expect(state.money).toBe(80);
    expect(state.phase).toBe('victory'); expect(state.campaign.money).toBe(80);
    expect(state.presentationEvents.filter(e => e.type === 'reward')).toHaveLength(1);
  });
  it('uses capped level differences for kill EXP, floors rewards and multiplies money by ten', () => {
    const enemy = unit('e', { side: 'enemy', pilotId: 3, mechId: 54, level: 20 });
    expect(calculateKillExpAndMoney(1, enemy)).toEqual({ exp: 1800, money: 80 });
    expect(calculateKillExpAndMoney(12, enemy)).toEqual({ exp: 1800, money: 80 });
    enemy.level = 1;
    expect(calculateKillExpAndMoney(6, enemy)).toEqual({ exp: 1, money: 80 });
    expect(calculateKillExpAndMoney(99, enemy)).toEqual({ exp: 1, money: 80 });
  });
  it('emits a level-up summary when kill EXP crosses a cumulative threshold', () => {
    const stage = arena(); const ally = unit('a', { exp: 29, activeSpirits: [6] });
    const enemy = unit('e', { x: 3, side: 'enemy', pilotId: 3, mechId: 54, hp: 1 });
    const state = battle([ally, enemy]);
    resolveAttack(state, ally.id, getWeapon(1), enemy.id, () => 0, { stage });
    expect(ally).toMatchObject({ exp: 47, level: 2, hp: 330, sp: 45 });
    expect(state.presentationEvents).toContainEqual({ type: 'levelUp', unitId: 'a', fromLevel: 1, toLevel: 2, maxHp: 330, maxSp: 45, attack: 72, defense: 57, speed: 75 });
  });
  it('resolves MAP without counters, excludes adjacent enemies, and rewards kills only', () => {
    const stage = arena(); const a = unit('a', { mechId: 23, hasMoved: true });
    const adjacent = unit('adj', { side: 'enemy', x: 3, hp: 1 });
    const kill = unit('kill', { side: 'enemy', pilotId: 3, mechId: 54, x: 4, hp: 1 });
    const survivor = unit('survive', { side: 'enemy', x: 5, hp: 1000 });
    const state = battle([a, adjacent, kill, survivor]);
    resolveMapWeapon(state, a.id, getWeapon(66), () => 0.99, { stage });
    expect(adjacent.hp).toBe(1); expect(survivor.hp).toBeLessThan(1000);
    expect(state.money).toBe(80);
    expect(state.presentationEvents.filter(e => e.type === 'combatStrike').every(e => !e.counter)).toBe(true);
  });
  it('repair heals half the repairer’s capacity and ends its action', () => {
    const stage = arena(); const a = unit('a', { mechId: 34, pilotId: 15 });
    const d = unit('d', { x: 3, hp: 100 }); const state = battle([a, d]);
    resolveRepair(state, a.id, d.id, { stage });
    expect(d.hp).toBe(240); expect(a.hasActed).toBe(true);
  });
});

describe('Seam 3: growth and all nineteen spirits', () => {
  it.each([[0, 2], [1, 2], [2, 5], [3, 10], [4, 1], [5, 1], [6, 1], [7, 1], [8, 3], [99, 1]])('growth code %i has the specified level-two increment %i', (code, expected) => {
    expect(getLevelGrowthBonus(code, 1)).toBe(0);
    expect(getLevelGrowthBonus(code, 2)).toBe(expected);
  });
  it('advances exactly on cumulative thresholds and includes mech growth in derived stats', () => {
    expect([0, 29, 30, 79, 80, 169, 170].map(getLevelForExp)).toEqual([1, 1, 2, 2, 3, 3, 4]);
    expect(getLevelGrowthBonus(7, 4)).toBe(6);
    expect(getUnitDerivedStats(unit('u', { level: 3 }))).toMatchObject({ maxHp: 340, speed: 78, attack: 74, defense: 59, maxSp: 50, baseMovement: 6 });
  });
  const buffs: SpiritId[] = [1, 2, 3, 4, 6, 7, 8, 10, 16];
  it.each(buffs)('casts self buff %i without consuming the action or duplicating the buff', spiritId => {
    const caster = unit('c', { sp: 500 }); const state = battle([caster]);
    castSpirit(state, caster.id, spiritId); castSpirit(state, caster.id, spiritId);
    expect(caster.activeSpirits).toEqual([spiritId]); expect(caster.sp).toBeLessThan(500); expect(caster.hasActed).toBe(false);
  });
  it.each([0, 9, 5, 11, 13, 15, 18] satisfies SpiritId[])('applies heal spirit %i with correct scope, amount and SP charge', spiritId => {
    const caster = unit('c', { hp: 10, sp: 500 }); const ally = unit('a', { hp: 20 });
    const dead = unit('dead', { hp: 0 }); const enemy = unit('e', { side: 'enemy', hp: 20 });
    const state = battle([caster, ally, dead, enemy]);
    castSpirit(state, caster.id, spiritId, { unitId: ally.id });
    const expected: Record<number, [number, number, number]> = {
      0: [60, 20, 490], 9: [320, 20, 440], 5: [10, 70, 470], 11: [10, 320, 430],
      13: [60, 70, 420], 15: [110, 120, 400], 18: [320, 320, 350],
    };
    expect([caster.hp, ally.hp, caster.sp]).toEqual(expected[spiritId]);
    expect(dead.hp).toBe(0); expect(enemy.hp).toBe(20);
  });
  it('teleports a carrier with its passengers and rejects occupied or border destinations before charging', () => {
    const stage = arena(); const caster = unit('c', { sp: 200 });
    const ship = unit('ship', { x: 4, pilotId: 54, mechId: 161 });
    const passenger = unit('p', { x: 4, carrierUnitId: ship.id }); const state = battle([caster, ship, passenger]);
    expect(() => castSpirit(state, caster.id, 12, { unitId: ship.id, position: { x: 0, y: 2 } }, () => 0, stage)).toThrow();
    expect(caster.sp).toBe(200);
    castSpirit(state, caster.id, 12, { unitId: ship.id, position: { x: 7, y: 5 } }, () => 0, stage);
    expect([ship.x, ship.y, passenger.x, passenger.y, caster.sp]).toEqual([7, 5, 7, 5, 50]);
  });
  it.each([[14, 50], [17, 125]] as const)('lightning %i uses injected RNG for %i damage and runs death events', (spiritId, damage) => {
    const stage = arena(); stage.afterBoomEvents[3] = [{ type: 'playMusic', musicId: 'boom-event' }];
    const caster = unit('c', { sp: 500 }); const enemy = unit('e', { side: 'enemy', pilotId: 3, hp: 500 });
    const doomed = unit('dead', { side: 'enemy', pilotId: 3, hp: 1, x: 5 }); const state = battle([caster, enemy, doomed]);
    castSpirit(state, caster.id, spiritId, {}, () => 0.5, stage);
    expect(enemy.hp).toBe(500 - damage); expect(state.units).not.toContain(doomed);
    expect(state.completedAfterBoomEvents).toEqual([3]);
    expect(state.presentationEvents).toContainEqual({ type: 'music', musicId: 'boom-event' });
  });
  it('rejects boarded, exhausted and insufficient-SP casters without charging them', () => {
    for (const overrides of [{ carrierUnitId: 'ship' }, { hasActed: true }, { sp: 0 }]) {
      const caster = unit('c', overrides); const state = battle([caster]); const sp = caster.sp;
      expect(() => castSpirit(state, caster.id, 0)).toThrow(); expect(caster.sp).toBe(sp);
    }
  });
});

describe('Seam 3: transformation and carrier lifecycle', () => {
  it('reserves undo origins against other moves and teleport until the first move is committed', () => {
    const stage = arena(); const a = unit('a'); const b = unit('b', { x: 4, sp: 200 });
    const state = battle([a, b]); const origin = { x: a.x, y: a.y };
    moveUnit(state, a.id, { x: 2, y: 3 }, stage);
    expect(findMovePath(stage, state.units, b, origin)).toBeNull();
    expect(() => moveUnit(state, b.id, origin, stage)).toThrow();
    expect(() => castSpirit(state, b.id, 12, { unitId: b.id, position: origin }, () => 0, stage)).toThrow();
    expect(b.sp).toBe(200);
    cancelMove(state, a.id);
    expect(a).toMatchObject({ ...origin, hasMoved: false });
    moveUnit(state, a.id, { x: 2, y: 3 }, stage); waitUnit(state, a.id);
    moveUnit(state, b.id, origin, stage);
    expect(b).toMatchObject(origin);
  });
  it('refuses undo onto a tile occupied by a scripted reinforcement without changing either unit', () => {
    const stage = arena(); const a = unit('a'); const state = battle([a]);
    moveUnit(state, a.id, { x: 2, y: 3 }, stage); state.units.push(unit('reinforcement'));
    expect(() => cancelMove(state, a.id)).toThrow(/occupied/);
    expect(a).toMatchObject({ x: 2, y: 3, hasMoved: true, originBeforeMove: { x: 2, y: 2 } });
  });
  it('requires a passenger to leave the carrier tile before waiting, repairing, or attacking', () => {
    const stage = arena(); const ship = unit('ship', { pilotId: 54, mechId: 161 });
    const passenger = unit('p', { carrierUnitId: ship.id, mechId: 23 });
    const enemy = unit('e', { side: 'enemy', x: 3 }); const state = battle([ship, passenger, enemy]);
    beginPassengerLaunch(state, passenger.id);
    expect(() => waitUnit(state, passenger.id)).toThrow();
    expect(() => moveUnit(state, passenger.id, ship, stage)).toThrow();
    expect(() => resolveAttack(state, passenger.id, getWeapon(1), enemy.id, () => 0, { stage })).toThrow();
    const injured = unit('injured', { x: 2, y: 3, hp: 100 }); state.units.push(injured);
    expect(() => resolveRepair(state, passenger.id, injured.id, { stage })).toThrow();
    expect(injured.hp).toBe(100); state.units.pop();
    enemy.x = 5;
    expect(() => resolveMapWeapon(state, passenger.id, getWeapon(66), () => 0, { stage })).toThrow();
    expect(passenger).toMatchObject({ hasActed: false, hasMoved: false, x: ship.x, y: ship.y });
    moveUnit(state, passenger.id, { x: 2, y: 3 }, stage);
    expect(findMovePath(stage, state.units, passenger, ship)).toBeNull();
    waitUnit(state, passenger.id);
    expect(passenger).toMatchObject({ hasActed: true, carrierUnitId: null, originBeforeMove: null, x: 2, y: 3 });
  });
  it('switches Getter 1/2/3 pilots with independent SP and shared HP/EXP', () => {
    const state = createBattleStateForStage(1); const getter = state.units.find(u => u.pilotId === 8)!;
    // Use the original Getter triplet, irrespective of later-stage weapon upgrades.
    getter.mechId = 2; getter.hp = 100; getter.exp = 80; getter.level = 3; getter.sp = 40;
    getter.getterPilotSp = { 8: 40, 9: 55, 10: 60 };
    expect(getAvailableTransforms(getter).map(m => m.id)).toEqual([3, 4]);
    applyTransform(getter, 3); expect([getter.pilotId, getter.sp, getter.exp, getter.hp]).toEqual([9, 55, 80, 100]);
    castSpirit(state, getter.id, 1); expect(getter.getterPilotSp?.[9]).toBe(45);
    applyTransform(getter, 4); expect([getter.pilotId, getter.sp]).toEqual([10, 60]);
    applyTransform(getter, 2); expect([getter.pilotId, getter.sp]).toEqual([8, 40]);
    applyTransform(getter, 3); expect(getter.sp).toBe(45);
  });
  it('transforms Zeta to Waverider and back, but cannot cross to unrelated forms', () => {
    const zeta = unit('z', { mechId: 130, pilotId: 11, hp: 123 });
    expect(getAvailableTransforms(zeta).map(m => m.id)).toEqual([131]);
    applyTransform(zeta, 131); expect([zeta.mechId, zeta.domain, zeta.pilotId, zeta.hp]).toEqual([131, 0, 11, 123]);
    applyTransform(zeta, 130); expect(zeta.domain).toBe(1);
    expect(() => applyTransform(zeta, 132)).toThrow();
    expect(getAvailableTransforms(unit('plain'))).toEqual([]);
  });
  it('boards, resets next turn, previews a launch, moves and undoes back into the carrier', () => {
    const stage = arena(); const ship = unit('ship', { pilotId: 54, mechId: 161, x: 4 });
    const passenger = unit('p', { x: 4 }); const state = battle([ship, passenger]);
    boardCarrier(state, passenger.id, ship.id);
    expect(passenger).toMatchObject({ carrierUnitId: 'ship', hasMoved: false, hasActed: true });
    expect(getLaunchablePassengers(state, ship.id)).toEqual([]);
    applyTurnStartRecovery(stage, state.units); expect(getLaunchablePassengers(state, ship.id)).toEqual([passenger]);
    beginPassengerLaunch(state, passenger.id); moveUnit(state, passenger.id, { x: 6, y: 2 }, stage);
    expect(passenger).toMatchObject({ x: 6, hasMoved: true, carrierUnitId: null });
    cancelMove(state, passenger.id);
    expect(passenger).toMatchObject({ x: 4, y: 2, carrierUnitId: 'ship', hasActed: false, hasMoved: false, originBeforeMove: null });
    beginPassengerLaunch(state, passenger.id); cancelMove(state, passenger.id);
    expect(passenger.carrierUnitId).toBe('ship');
  });
  it('undoes an ordinary move and moves boarded passengers with the carrier', () => {
    const stage = arena(); const ship = unit('s', { pilotId: 54, mechId: 161 });
    const p = unit('p', { carrierUnitId: 's' }); const state = battle([ship, p]);
    moveUnit(state, ship.id, { x: 3, y: 2 }, stage); expect(p.x).toBe(3);
    cancelMove(state, ship.id); expect([ship.x, p.x]).toEqual([2, 2]);
    ship.hasActed = true; expect(() => cancelMove(state, ship.id)).toThrow();
  });
  it('heals 30% on supply or inside a carrier once, caps HP, and resets action/buff flags', () => {
    const stage = arena(); stage.grid[2][2] = 10;
    const supply = unit('s', { hp: 100, activeSpirits: [7], hasMoved: true, hasActed: true });
    const passenger = unit('p', { hp: 100, carrierUnitId: 'carrier' });
    const full = unit('f', { hp: 310 }); const ordinary = unit('o', { x: 5, hp: 100 });
    applyTurnStartRecovery(stage, [supply, passenger, full, ordinary]);
    expect([supply.hp, passenger.hp, full.hp, ordinary.hp]).toEqual([196, 196, 320, 100]);
    expect(supply).toMatchObject({ activeSpirits: [], hasMoved: false, hasActed: false, originBeforeMove: null });
    expect(getStage(1).grid[11][13]).toBe(10);
  });
});
