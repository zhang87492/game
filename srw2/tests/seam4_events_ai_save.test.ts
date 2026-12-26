import { describe, expect, it, vi } from 'vitest';
import { getStage, getWeapon } from '../src/data/catalog';
import { DEFAULT_GAME_SETTINGS } from '../src/types/game';
import type { SaveData, StageEvent } from '../src/types/game';
import {
  createBattleStateForStage, createCampaignState, getUnitDerivedStats, spawnUnit,
  planEnemyAction, runEnemyAction, canPersuade, executePersuade, evaluateCondition,
  processDamageConsequences, runStageEvents, checkAndHandleVictory, endAllyTurn,
  findNextActiveAlly, drainPresentationEvents, createSaveStore, exportSaveToJson,
  importSaveFromJson, getSelectableStageIds, resolveAttack, castSpirit, beginPassengerLaunch,
} from '../src/engine';
import type { StorageLike } from '../src/engine';
import { arena, battle, unit } from './engineFixtures';

describe('Seam 4: all campaign stages and enemy decisions', () => {
  it.each(Array.from({ length: 26 }, (_, i) => i + 1))('replays Stage %i round scripts and roundtrips their resulting state', id => {
    const state = createBattleStateForStage(id, createCampaignState(), () => 0);
    const stage = getStage(id);
    for (const turn of Object.keys(stage.roundEvents).map(Number).filter(turn => turn > 1).sort((a, b) => a - b)) {
      state.turn = turn; runStageEvents(state, stage.roundEvents[turn], () => 0, stage);
      expect(state.eventDepth).toBe(0);
      for (const u of state.units) {
        expect(u.x).toBeGreaterThan(0); expect(u.x).toBeLessThan(stage.borderedWidth - 1);
        expect(u.y).toBeGreaterThan(0); expect(u.y).toBeLessThan(stage.borderedHeight - 1);
      }
      const data: SaveData = { version: 1, settings: { ...DEFAULT_GAME_SETTINGS }, campaign: state.campaign, battle: state };
      expect(importSaveFromJson(exportSaveToJson(data))).toEqual(data);
    }
  });
  it.each(Array.from({ length: 26 }, (_, i) => i + 1))('settles Stage %i victory once, unlocks its successor, and restores victory/defeat saves', id => {
    const state = createBattleStateForStage(id, createCampaignState(), () => 0);
    for (let pass = 0; pass < 5 && state.phase !== 'victory'; pass++) {
      for (const u of state.units) {
        if (u.side === 'enemy') u.hp = 0;
        else if (id === 21) u.y = 28;
      }
      processDamageConsequences(state, getStage(id), () => 0);
    }
    expect(state.phase).toBe('victory');
    expect(state.campaign.clearedStageIds).toContain(id);
    expect(state.campaign.unlockedStageIds).toContain(Math.min(26, id + 1));
    expect(state.campaign.currentStageId).toBe(Math.min(26, id + 1));
    const reward = state.campaign.money; checkAndHandleVictory(state);
    expect(state.campaign.money).toBe(reward);
    expect(state.presentationEvents.filter(e => e.type === 'stageClear')).toHaveLength(1);
    const data: SaveData = { version: 1, settings: { ...DEFAULT_GAME_SETTINGS }, campaign: state.campaign, battle: state };
    expect(importSaveFromJson(exportSaveToJson(data))).toEqual(data);
    const lost = createBattleStateForStage(id, createCampaignState(), () => 0);
    for (const u of lost.units.filter(u => u.side === 'ally')) u.hp = 0;
    processDamageConsequences(lost, getStage(id), () => 0);
    expect(lost.phase).toBe('defeat');
    data.campaign = lost.campaign; data.battle = lost;
    expect(importSaveFromJson(exportSaveToJson(data))).toEqual(data);
  });
  it.each(Array.from({ length: 26 }, (_, i) => i + 1))('initializes Stage %i and emits spawn/dialogue snapshots', id => {
    const state = createBattleStateForStage(id, createCampaignState(), () => 0);
    expect(state).toMatchObject({ stageId: id, turn: 1, phase: 'ally', eventDepth: 0 });
    expect(state.units.length).toBeGreaterThan(0);
    expect(new Set(state.units.map(u => u.id)).size).toBe(state.units.length);
    expect(state.presentationEvents.some(e => e.type === 'dialogue')).toBe(true);
    for (const u of state.units) {
      expect(u.hp).toBeGreaterThan(0);
      expect(u.hp).toBeLessThanOrEqual(getUnitDerivedStats(u).maxHp);
      expect(u.carrierUnitId).toBeNull();
    }
  });
  it('persists cumulative pilot EXP and initializes each Getter pilot’s SP pool', () => {
    const campaign = createCampaignState(); campaign.pilotExp = { 8: 80, 9: 80, 10: 80, 6: 170 };
    const state = createBattleStateForStage(1, campaign);
    const getter = state.units.find(u => u.pilotId === 8)!;
    expect(getter).toMatchObject({ level: 3, exp: 80, getterPilotSp: { 8: 60, 9: 60, 10: 60 } });
    expect(state.units.find(u => u.pilotId === 6)).toMatchObject({ exp: 170, level: 4 });
    const explicit = spawnUnit(state, { x: 1, y: 1, pilotId: 8, mechId: 2, initialExp: 30 }, 'ally');
    expect(explicit.level).toBe(2); expect(campaign.pilotExp[10]).toBe(30);
  });
  it('keeps the original activation deadline outside alert range', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy', aiActivationTurn: 2 });
    const a = unit('a', { x: 12 }); const state = battle([e, a]); state.turn = 2;
    runEnemyAction(state, e.id, () => 0, stage);
    expect(e).toMatchObject({ hasActed: true, x: 2, y: 2 }); expect(a.hp).toBe(320);
    e.hasActed = false; state.turn = 3;
    expect(planEnemyAction(state, e, stage).position.x).toBeGreaterThan(e.x);
  });
  it('chooses a kill shot over higher raw damage to a healthy target, preferring no move', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy' });
    const healthy = unit('healthy', { x: 3, mechId: 54, hp: 1000 });
    const kill = unit('kill', { x: 2, y: 3, hp: 1 }); const state = battle([e, healthy, kill]);
    const plan = planEnemyAction(state, e, stage);
    expect(plan.targetId).toBe('kill'); expect(plan.position).toEqual({ x: 2, y: 2 });
    expect(e.hasMoved).toBe(false); // Planning is pure.
  });
  it('compares every kill candidate instead of taking the first low-accuracy kill', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy' });
    const evasive = unit('evasive', { x: 3, hp: 1, level: 25 });
    const reliable = unit('reliable', { x: 2, y: 3, hp: 1 });
    const state = battle([e, evasive, reliable]); const before = JSON.stringify(state);
    expect(planEnemyAction(state, e, stage).targetId).toBe(reliable.id);
    expect(JSON.stringify(state)).toBe(before);
  });
  it('chooses the accurate sword over a stronger gun when both can finish the target', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy', hasMoved: true });
    const ally = unit('a', { x: 3, hp: 50 }); const state = battle([e, ally]);
    expect(planEnemyAction(state, e, stage).weapon?.id).toBe(1);
  });
  it('does not fire at a target with a zero hit chance', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy' });
    const ally = unit('a', { x: 3, activeSpirits: [8] }); const state = battle([e, ally]);
    const plan = runEnemyAction(state, e.id, () => 0, stage);
    expect(plan.weapon).toBeNull(); expect(ally.hp).toBe(320);
    expect(state.presentationEvents.some(event => event.type === 'combatStrike')).toBe(false);
  });
  it('includes the second strike when evaluating a reliable kill', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy', level: 18, hp: 1000 });
    const target = unit('target', { x: 3, hp: 160, mechId: 34 });
    const other = unit('other', { x: 2, y: 3, hp: 1000, mechId: 34 });
    const state = battle([e, other, target]);
    const plan = planEnemyAction(state, e, stage);
    expect(plan.targetId).toBe(target.id);
    expect(plan.predictedDamage).toBe(160);
  });
  it('does not value a second strike that a lethal counterattack prevents', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy', level: 18, hp: 1, hasMoved: true });
    const target = unit('target', { x: 3, hp: 170, activeSpirits: [6] });
    const safe = unit('safe', { x: 2, y: 3, hp: 170, mechId: 0 });
    const state = battle([e, target, safe]);
    expect(planEnemyAction(state, e, stage).targetId).toBe(safe.id);
  });
  it('moves onto cover when it reduces the expected counterattack at equal outgoing damage', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy', x: 2, y: 2 });
    const ally = unit('a', { x: 4, y: 2, hp: 320 });
    stage.grid[4][1] = 7;
    const plan = planEnemyAction(battle([e, ally]), e, stage);
    expect(plan.position).toEqual({ x: 4, y: 1 });
  });
  it('scores MAP damage across all targets and prefers it to a single attack', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy', mechId: 23, hasMoved: true });
    const near = unit('near', { x: 3, hp: 320 }); const far = unit('far', { x: 4, hp: 320 });
    const farther = unit('farther', { x: 5, hp: 320 }); const state = battle([e, near, far, farther]);
    const plan = planEnemyAction(state, e, stage);
    expect(plan.weapon?.id).toBe(66);
    expect(plan.predictedDamage).toBe(274);
  });
  it('does not plan a second move for an enemy restored after movement', () => {
    const stage = arena(); const e = unit('e', { side: 'enemy', hasMoved: true });
    const ally = unit('a', { x: 10 }); const state = battle([e, ally]);
    const plan = runEnemyAction(state, e.id, () => 0, stage);
    expect(plan.position).toEqual({ x: 2, y: 2 }); expect(plan.weapon).toBeNull();
    expect(e.hasActed).toBe(true);
  });
  it.each(['horizontal', 'vertical'])('approaches the nearest ally along a %s corridor at coordinate 1', direction => {
    const stage = direction === 'horizontal' ? arena('A', 18, 1) : arena('A', 1, 18);
    const e = unit('e', { side: 'enemy', x: 1, y: 1 });
    const ally = unit('a', { x: direction === 'horizontal' ? 15 : 1, y: direction === 'vertical' ? 15 : 1 });
    const boarded = unit('p', { x: 2, y: 1, carrierUnitId: 'carrier' });
    const state = battle([e, ally, boarded]);
    const plan = planEnemyAction(state, e, stage);
    expect(plan.targetId).toBeNull();
    expect(plan.position).toEqual(direction === 'horizontal' ? { x: 7, y: 1 } : { x: 1, y: 7 });
    runEnemyAction(state, e.id, () => 0, stage); expect(e.hasMoved).toBe(true);
  });
});

describe('Seam 4: recruitment, immediate events, scripts and victory', () => {
  it.each([8, 9, 10])('Stage 6 allows Getter pilot %i to retry persuasion below 200 HP', pilotId => {
    const stage = getStage(6);
    const recruiter = unit('r', { pilotId }); const enemy = unit('e', { side: 'enemy', pilotId: 44, mechId: 90, hp: 200, x: 3 });
    const state = battle([recruiter, enemy], 6);
    expect(canPersuade(state, recruiter.id, enemy.id)).toBe(true);
    expect(executePersuade(state, recruiter.id, enemy.id)).toBe(false);
    expect(state.recruitmentCompleted).toBe(false); expect(recruiter.hasActed).toBe(true);
    expect(state.presentationEvents).toContainEqual({ type: 'dialogue', lines: stage.persuadeRule!.talksFail });
    recruiter.hasActed = false; enemy.hp = 199;
    expect(executePersuade(state, recruiter.id, enemy.id)).toBe(true);
    const joined = state.units.find(u => u.pilotId === 44)!;
    expect(joined).toMatchObject({ side: 'ally', x: 3, y: 2, mechId: stage.persuadeRule!.joinedMechId, exp: stage.persuadeRule!.joinedExp, hasActed: false });
    expect(joined.hp).toBe(getUnitDerivedStats(joined).maxHp);
    expect(state.recruitmentCompleted).toBe(true); expect(state.phase).toBe('victory');
    expect(canPersuade(state, recruiter.id, enemy.id)).toBe(false);
  });
  it('Stage 3 recruits Nina/Lalah without an HP condition', () => {
    const recruiter = unit('r'); const enemy = unit('e', { side: 'enemy', pilotId: 43, mechId: 60, x: 3 });
    const state = battle([recruiter, enemy], 3);
    expect(executePersuade(state, recruiter.id, enemy.id)).toBe(true);
    expect(state.units.find(u => u.pilotId === 43)).toMatchObject({ side: 'ally', mechId: 60, exp: 1800 });
  });
  it('Stage 8 damage immediately spawns Duke and Boss, then moves and attacks exactly once', () => {
    const state = createBattleStateForStage(8); const boss = state.units.find(u => u.pilotId === 33)!;
    const caster = state.units.find(u => u.side === 'ally')!; caster.sp = 200;
    castSpirit(state, caster.id, 14, {}, () => 0.01);
    expect(state.completedImmediateEvents).toEqual([0]);
    const duke = state.units.find(u => u.pilotId === 14 && u.side === 'ally')!;
    const rescuer = state.units.find(u => u.pilotId === 18 && u.side === 'ally')!;
    expect(duke).toBeDefined(); expect(rescuer).toBeDefined();
    expect(state.presentationEvents.some(e => e.type === 'unitMove' && e.unitId === rescuer.id && e.path.at(-1)?.y === boss.y - 1)).toBe(true);
    expect(state.presentationEvents.some(e => e.type === 'combatStrike' && e.attackerId === rescuer.id && e.defenderId === boss.id)).toBe(true);
    const count = state.presentationEvents.filter(e => e.type === 'unitSpawn').length;
    processDamageConsequences(state, getStage(8), () => 0);
    expect(state.presentationEvents.filter(e => e.type === 'unitSpawn')).toHaveLength(count);
  });
  it('Stage 24 spawns phase-two mech 159 before allowing victory on pilot 88’s death', () => {
    const state = createBattleStateForStage(24);
    const enemy = state.units.find(u => u.pilotId === 88)!;
    state.units = state.units.filter(u => u.side === 'ally' || u.id === enemy.id);
    const attacker = state.units.find(u => u.side === 'ally')!;
    attacker.x = enemy.x - 1; attacker.y = enemy.y; attacker.activeSpirits = [6]; enemy.hp = 1;
    resolveAttack(state, attacker.id, getWeapon(1), enemy.id, () => 0);
    expect(state.completedImmediateEvents).toEqual([0]);
    expect(state.units.find(u => u.pilotId === 88)).toMatchObject({ mechId: 159, level: 47, side: 'enemy' });
    expect(state.units).not.toContain(enemy); expect(state.phase).toBe('ally');
    expect(state.presentationEvents.some(e => e.type === 'stageClear')).toBe(false);
  });
  it('Stage 21 evacuation passes at y=28 and fails at y=27 even if other allies boarded', () => {
    const ship = unit('ship', { pilotId: 54, y: 28 }); const ally = unit('a', { y: 27 });
    const passenger = unit('p', { y: 28, carrierUnitId: ship.id }); const state = battle([ship, ally, passenger], 21);
    expect(evaluateCondition(state, getStage(21).victoryCondition!)).toBe(false);
    expect(checkAndHandleVictory(state)).toBe(false);
    ally.y = 28; expect(checkAndHandleVictory(state)).toBe(true); expect(state.phase).toBe('victory');
  });
  it('supports HasPeople across Getter pilots, HP checks and RobotBoom', () => {
    const getter = unit('g', { pilotId: 9, hp: 100 }); const state = battle([getter]);
    expect(evaluateCondition(state, { type: 'HasPeople', peopleId: 8 })).toBe(true);
    expect(evaluateCondition(state, { type: 'hpLessThan', peopleId: 9, hpTarget: 100 })).toBe(false);
    expect(evaluateCondition(state, { type: 'hpLessThanMax', peopleId: 9 })).toBe(true);
    expect(evaluateCondition(state, { type: 'RobotBoom', peopleId: 9 })).toBe(false);
    getter.hp = 0; expect(evaluateCondition(state, { type: 'RobotBoom', peopleId: 9 })).toBe(true);
  });
  it('runs all script variants including MAP slot 2, explicit movement, branch dialogue and removal', () => {
    const stage = arena(); const caster = unit('c', { pilotId: 20, mechId: 23 });
    const target = unit('t', { pilotId: 3, side: 'enemy', x: 5, hp: 1000 }); const state = battle([caster, target]);
    const events: StageEvent[] = [
      { type: 'talks', lines: [{ pilotId: 20, classicText: 'start' }] },
      { type: 'checkAndTalk', check: { type: 'HasPeople', peopleId: 20 }, talksTrue: [{ pilotId: 20, classicText: 'present' }], talksFalse: [] },
      { type: 'moveRobot', peopleId: 20, x: 1, y: 2 },
      { type: 'attackRobot', peopleId: 20, weaponSlot: 2, targetPeopleId: null },
      { type: 'addRobots', spawns: [{ x: 7, y: 2, pilotId: 7, mechId: 29 }] },
      { type: 'addEnemys', spawns: [{ x: 8, y: 2, pilotId: 3, mechId: 54, level: 2, aiActivationTurn: 0 }], music: 'NoMusic' },
      { type: 'playMusic', musicId: 82 }, { type: 'removeRobot', peopleId: 7 },
    ];
    runStageEvents(state, events, () => 0, stage);
    expect(caster.x).toBe(1); expect(target.hp).toBeLessThan(1000);
    expect(state.units.some(u => u.pilotId === 7)).toBe(false);
    expect(state.units.some(u => u.mechId === 54 && u.level === 2)).toBe(true);
    expect(state.presentationEvents).toContainEqual({ type: 'music', musicId: 82 });
    expect(state.presentationEvents).toContainEqual({ type: 'dialogue', lines: [{ pilotId: 20, classicText: 'present' }] });
    expect(state.eventDepth).toBe(0);
  });
  it('snapshots living and destroyed allies, synchronizes Getter EXP, and credits victory once', () => {
    const a = unit('a', { exp: 30 }); const getter = unit('g', { pilotId: 10, exp: 80, hp: 0 });
    const state = battle([a]); state.destroyedAllies = [getter]; state.money = 120;
    expect(checkAndHandleVictory(state, arena())).toBe(true);
    expect(state.campaign).toMatchObject({ money: 120, clearedStageIds: [1], unlockedStageIds: [1, 2], pilotExp: { 6: 30, 8: 80, 9: 80, 10: 80 } });
    checkAndHandleVictory(state, arena()); expect(state.campaign.money).toBe(120);
  });
  it('ends in defeat if all allies are destroyed', () => {
    const state = battle([unit('a', { hp: 0 }), unit('e', { side: 'enemy' })]);
    processDamageConsequences(state, arena()); expect(state.phase).toBe('defeat'); expect(state.destroyedAllies).toHaveLength(1);
  });
  it('cycles next-active allies, skips boarded/acted units and drains presentation snapshots', () => {
    const a = unit('a'); const b = unit('b', { hasActed: true }); const p = unit('p', { carrierUnitId: 's' }); const c = unit('c');
    const state = battle([a, b, p, c]); state.selectedUnitId = 'a';
    expect(findNextActiveAlly(state)?.id).toBe('c'); state.selectedUnitId = 'c'; expect(findNextActiveAlly(state)?.id).toBe('a');
    state.presentationEvents.push({ type: 'music', musicId: 82 });
    expect(drainPresentationEvents(state)).toEqual([{ type: 'music', musicId: 82 }]); expect(state.presentationEvents).toEqual([]);
  });
  it('increments the turn once, runs round events, enemy AI and then ally recovery', () => {
    const state = createBattleStateForStage(1);
    for (const u of state.units.filter(u => u.side === 'enemy')) u.aiActivationTurn = 999;
    const a = state.units.find(u => u.side === 'ally')!; a.activeSpirits = [7]; a.hasActed = true;
    endAllyTurn(state, () => 0);
    expect(state).toMatchObject({ turn: 2, phase: 'ally' });
    expect(a).toMatchObject({ activeSpirits: [], hasMoved: false, hasActed: false });
  });
  it('returns an unfinished launch preview to the carrier before the enemy phase', () => {
    const state = createBattleStateForStage(1);
    const carrier = state.units.find(u => u.pilotId === 54)!;
    const passenger = state.units.find(u => u.pilotId === 6)!;
    passenger.carrierUnitId = carrier.id; passenger.x = carrier.x; passenger.y = carrier.y;
    for (const enemy of state.units.filter(u => u.side === 'enemy')) enemy.aiActivationTurn = 999;
    beginPassengerLaunch(state, passenger.id);
    endAllyTurn(state, () => 0);
    expect(passenger).toMatchObject({ carrierUnitId: carrier.id, x: carrier.x, y: carrier.y, hasActed: false, originBeforeMove: null });
  });
});

function memoryStorage(): StorageLike {
  const values = new Map<string, string>();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); } };
}
function save(): SaveData {
  const state = createBattleStateForStage(1);
  return { version: 1, settings: { ...DEFAULT_GAME_SETTINGS }, campaign: state.campaign, battle: state };
}

describe('Seam 4: three-tier save persistence and validation', () => {
  it.each(['preBattle', 'event'] as const)('rejects an unrestorable %s phase', phase => {
    const data = save(); data.battle!.phase = phase;
    expect(() => importSaveFromJson(JSON.stringify(data))).toThrow(/resumable/);
  });
  it('reports denied or exhausted persistent storage instead of claiming a volatile save succeeded', () => {
    const storage: StorageLike = {
      getItem: () => { throw new Error('Storage denied'); },
      setItem: () => { throw new Error('Quota exceeded'); },
      removeItem: () => { throw new Error('Storage denied'); },
    };
    vi.stubGlobal('localStorage', storage);
    try {
      const store = createSaveStore();
      expect(store.loadSettings()).toEqual(DEFAULT_GAME_SETTINGS);
      expect(() => store.loadAuto()).toThrow(/denied/);
      expect(() => store.saveAuto(save())).toThrow(/Quota/);
      expect(() => store.saveToSlot(1, save())).toThrow(/Quota/);
      expect(() => store.saveSettings({ ...DEFAULT_GAME_SETTINGS })).toThrow(/Quota/);
    } finally { vi.unstubAllGlobals(); }
  });
  it('persists settings separately and returns defaults when absent', () => {
    const storage = memoryStorage(); const store = createSaveStore(storage);
    expect(store.loadSettings()).toEqual(DEFAULT_GAME_SETTINGS);
    store.saveSettings({ ...DEFAULT_GAME_SETTINGS, localeMode: 'classic', unlockAllStages: true });
    expect(createSaveStore(storage).loadSettings()).toMatchObject({ localeMode: 'classic', unlockAllStages: true });
    expect(store.hasAutoSave()).toBe(false); expect(store.loadAuto()).toBeNull();
  });
  it('roundtrips autosave with detached snapshots and restores the shared campaign reference', () => {
    const storage = memoryStorage(); const store = createSaveStore(storage); const original = save();
    store.saveAuto(original); expect(store.hasAutoSave()).toBe(true);
    const loaded = createSaveStore(storage).loadAuto()!;
    expect(loaded).toEqual(original); expect(loaded.battle?.campaign).toBe(loaded.campaign);
    original.campaign.money = 999; expect(loaded.campaign.money).toBe(0);
    loaded.battle!.units[0].hp = 1; expect(store.loadAuto()!.battle!.units[0].hp).toBeGreaterThan(1);
  });
  it('provides exactly six manual slots with metadata, overwrites and deletes independently of autosave', () => {
    const store = createSaveStore(memoryStorage()); const data = save();
    expect(store.listSlots()).toEqual([1, 2, 3, 4, 5, 6].map(slot => ({ slot, empty: true })));
    store.saveAuto(data); data.campaign.money = 200;
    for (let slot = 1; slot <= 6; slot++) store.saveToSlot(slot, data);
    const summaries = store.listSlots();
    expect(summaries.map(s => s.slot)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(summaries[0]).toMatchObject({ empty: false, stageId: 1, turn: 1, money: 200 });
    expect(Number.isFinite(Date.parse(summaries[0].savedAt!))).toBe(true);
    expect(summaries[0].averageAllyLevel).toBeGreaterThanOrEqual(1);
    data.battle!.turn = 5; store.saveToSlot(1, data);
    expect(store.loadFromSlot(1)?.battle?.turn).toBe(5); expect(store.loadFromSlot(2)?.battle?.turn).toBe(1);
    store.deleteSlot(1); expect(store.loadFromSlot(1)).toBeNull(); expect(store.listSlots()[0].empty).toBe(true);
    expect(store.loadAuto()?.campaign.money).toBe(0);
    expect(() => store.saveToSlot(0, data)).toThrow(/1\.\.6/); expect(() => store.deleteSlot(7)).toThrow();
  });
  it('exports and imports full saves and campaign-only saves', () => {
    const data = save(); expect(importSaveFromJson(exportSaveToJson(data))).toEqual(data);
    data.battle = null; expect(importSaveFromJson(exportSaveToJson(data))).toEqual(data);
  });
  it.each([
    (s: SaveData) => { s.version = 2 as 1; },
    (s: SaveData) => { s.settings.localeMode = 'invalid' as 'official'; },
    (s: SaveData) => { s.settings.unlockAllStages = 'yes' as unknown as boolean; },
    (s: SaveData) => { s.campaign.currentStageId = 27; },
    (s: SaveData) => { s.campaign.unlockedStageIds = [0, 1]; },
    (s: SaveData) => { s.battle!.units[0].pilotId = 999; },
    (s: SaveData) => { s.battle!.units[0].mechId = 999; },
    (s: SaveData) => { s.battle!.units[0].hp = -1; },
    (s: SaveData) => { s.battle!.units[0].carrierUnitId = 'missing'; },
    (s: SaveData) => { s.battle!.units.push({ ...s.battle!.units[0] }); },
  ])('rejects corrupted or inconsistent fields (%#)', corrupt => {
    const data = save(); corrupt(data);
    expect(() => importSaveFromJson(JSON.stringify(data))).toThrow(/Invalid save/);
  });
  it('rejects invalid JSON and incomplete payloads with clear errors', () => {
    for (const raw of ['{', 'null', '[]', '{}', '{"version":1}']) expect(() => importSaveFromJson(raw)).toThrow(/Invalid save/);
  });
  it('selects sorted unlocked stages, always includes 1, and toggles all 26 stages without mutating progression', () => {
    const campaign = createCampaignState(); campaign.unlockedStageIds = [5, 3, 3];
    expect(getSelectableStageIds(campaign, { ...DEFAULT_GAME_SETTINGS })).toEqual([1, 3, 5]);
    expect(getSelectableStageIds(campaign, { ...DEFAULT_GAME_SETTINGS, unlockAllStages: true })).toEqual(Array.from({ length: 26 }, (_, i) => i + 1));
    expect(campaign.unlockedStageIds).toEqual([5, 3, 3]);
  });
});
