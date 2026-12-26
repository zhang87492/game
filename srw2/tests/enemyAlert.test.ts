import { describe, expect, it } from 'vitest';
import { getStage } from '../src/data/catalog';
import { DEFAULT_GAME_SETTINGS } from '../src/types/game';
import { enemyAlertRadius, isEnemyActive, refreshEnemyAlerts } from '../src/engine/alert';
import {
  castSpirit, createBattleStateForStage, endAllyTurn, exportSaveToJson, importSaveFromJson,
  computeTerrainDistanceMap, manhattanDistance, planEnemyAction, positionKey, runEnemyAction, runEnemyTurn,
} from '../src/engine';
import { arena, battle, unit } from './engineFixtures';

describe('Enemy alert and pursuit', () => {
  it('previews proximity without committing it, then persists activation across saves', () => {
    const state = createBattleStateForStage(1);
    const stage = getStage(1);
    const enemy = state.units.find(u => u.x === 9 && u.y === 4)!;
    const ally = state.units.find(u => u.side === 'ally')!;
    ally.x = 9; ally.y = 11;
    expect(isEnemyActive(state, enemy, stage)).toBe(false);
    ally.y = 10;
    expect(isEnemyActive(state, { ...enemy }, stage)).toBe(true);
    planEnemyAction(state, enemy, stage);
    expect(enemy.aiActivationTurn).toBe(8);
    refreshEnemyAlerts(state, stage);
    ally.y = 11;
    const saved = exportSaveToJson({ version: 1, settings: { ...DEFAULT_GAME_SETTINGS }, campaign: state.campaign, battle: state });
    expect(importSaveFromJson(saved).battle!.units.find(u => u.id === enemy.id)?.aiActivationTurn).toBe(0);
  });

  it('advances one reserve wave at a time even if an emplacement survives', () => {
    const state = createBattleStateForStage(1);
    const stage = getStage(1);
    const active = () => state.units.filter(u => u.side === 'enemy' && !u.aiActivationTurn && u.mechId !== 171);
    state.units.push(unit('gun', { side: 'enemy', mechId: 171 }));
    for (const count of [5, 3, 5]) {
      refreshEnemyAlerts(state, stage);
      expect(active()).toHaveLength(count);
      const front = active();
      state.units = state.units.filter(u => !front.includes(u));
    }
  });

  it('keeps a four-tile commander perimeter and ignores boarded allies', () => {
    const state = createBattleStateForStage(1);
    const boss = state.units.find(u => u.x === 13 && u.y === 2)!;
    const ally = state.units.find(u => u.side === 'ally')!;
    ally.x = 13; ally.y = 7;
    expect(isEnemyActive(state, boss, getStage(1))).toBe(false);
    ally.y = 6;
    expect(isEnemyActive(state, boss, getStage(1))).toBe(true);
    ally.carrierUnitId = 'ship';
    expect(isEnemyActive(state, boss, getStage(1))).toBe(false);
  });

  it.each([[5, 40], [6, 4], [8, 33], [9, 33]])('protects scripted guards in stage %i', (id, pilotId) => {
    const state = createBattleStateForStage(id);
    const guard = state.units.find(u => u.side === 'enemy' && u.pilotId === pilotId && u.aiActivationTurn > 0)!;
    expect(enemyAlertRadius(state, guard, getStage(id))).toBe(0);
  });

  it.each([14, 17] as const)('awakens enemies damaged by spirit %i', id => {
    const caster = unit('a', { sp: 500 });
    const guard = unit('e', { side: 'enemy', x: 15, aiActivationTurn: 12 });
    const state = battle([caster, guard]);
    castSpirit(state, caster.id, id, {}, () => 0.1, arena());
    expect(guard.aiActivationTurn).toBe(0);
  });

  it('revisits an earlier guard if a later attacker falls to a counter', () => {
    const guard = unit('guard', { side: 'enemy', x: 9, y: 4, aiActivationTurn: 8 });
    const attacker = unit('attacker', { side: 'enemy', x: 4, y: 11, hp: 1 });
    const ally = unit('a', { x: 4, y: 12, hp: 1000 });
    const state = battle([guard, attacker, ally]);
    state.phase = 'enemy';
    runEnemyTurn(state, () => 0);
    expect(attacker.hp).toBe(0);
    expect(guard.aiActivationTurn).toBe(0);
    expect(state.presentationEvents.filter(ev => ev.type === 'unitMove' && ev.unitId === guard.id)).toHaveLength(1);
  });

  it('backs a ranged unit out of its blind spot and fires next turn', () => {
    const enemy = unit('e', { side: 'enemy', mechId: 70, pilotId: 3, x: 4, y: 11 });
    const ally = unit('a', { x: 4, y: 12 });
    const state = battle([enemy, ally]);
    expect(runEnemyAction(state, enemy.id).weapon).toBeNull();
    expect(manhattanDistance(enemy, ally)).toBeGreaterThanOrEqual(2);
    enemy.hasMoved = enemy.hasActed = false;
    expect(planEnemyAction(state, enemy).targetId).toBe(ally.id);
  });

  it('pursues a valid land target past a sea unit it cannot hit', () => {
    const enemy = unit('e', { side: 'enemy', mechId: 42, pilotId: 2, x: 4, y: 11 });
    const sea = unit('sea', { domain: 2, x: 4, y: 12 });
    const land = unit('land', { x: 4, y: 18 });
    const plan = planEnemyAction(battle([enemy, sea, land]), enemy);
    const costs = computeTerrainDistanceMap(getStage(1), land, enemy.domain);
    expect(costs.get(positionKey(plan.position))!).toBeLessThan(costs.get(positionKey(enemy))!);
  });

  it.each(Array.from({ length: 26 }, (_, i) => i + 1))('completes the first enemy phase in stage %i', id => {
    const state = createBattleStateForStage(id, undefined, () => 0.4);
    endAllyTurn(state, () => 0.4);
    expect(state.phase).toBe('ally');
    expect(state.turn).toBe(2);
  });
});
