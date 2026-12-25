import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { getAllStages, getDisplayName, getMech, getPilot, getStage, getWeapon } from '../src/data/catalog';
import { translateDialogue } from '../src/data/names';
import {
  buildBattleForecast, cancelMove, canTargetUnitWithWeapon, computeReachableTiles,
  createBattleStateForStage, createSaveStore, drainPresentationEvents, getEffectiveWeaponRange,
  getSelectableStageIds, isOnMap, moveUnit, resolveAttack,
} from '../src/engine';
import type { StorageLike } from '../src/engine/saveStore';
import { DEFAULT_GAME_SETTINGS, type LocaleMode, type SaveData } from '../src/types/game';
import { bilingual, dialoguePresentation, formatVictoryObjective, stageTitle, unitName, weaponRangeLabel } from '../src/ui/presentation';
import { MapRenderer } from '../src/render/mapRenderer';

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : entry.name.endsWith('.ts') ? [path] : [];
  });
}
function memoryStorage(): StorageLike {
  const values = new Map<string, string>();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); } };
}

describe('Seam 5: presentation source and complete tactical flow', () => {
  it('renders a move from its origin when the first RAF timestamp predates the animation request', async () => {
    const frames = new Map<number, FrameRequestCallback>(); let nextFrame = 1;
    const translations: number[][] = [];
    const context = new Proxy<Record<string, unknown>>({}, {
      get: (target, key: string) => target[key] ?? (key === 'translate' ? (...values: number[]) => translations.push(values) : () => {}),
      set: (target, key: string, value) => { target[key] = value; return true; },
    });
    const canvas = {
      width: 0, height: 0, tabIndex: -1, getContext: () => context,
      getBoundingClientRect: () => ({ width: 375, height: 430 }), setAttribute: () => {}, addEventListener: () => {},
    };
    vi.stubGlobal('window', { devicePixelRatio: 1, matchMedia: () => ({ matches: false }), setTimeout });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 0; });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#101c30' }));
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { const id = nextFrame++; frames.set(id, callback); return id; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    let renderer: MapRenderer | undefined;
    try {
      const state = createBattleStateForStage(1, undefined, () => 0); const ally = state.units.find(u => u.side === 'ally')!;
      renderer = new MapRenderer(canvas as unknown as HTMLCanvasElement, () => {});
      renderer.setScene(getStage(1), state);
      const origin = { x: ally.x, y: ally.y };
      const movement = renderer.animateMove(ally.id, [origin, { x: ally.x + 1, y: ally.y }]);
      const frame = [...frames.values()][0]; frames.clear();
      expect(() => frame(99)).not.toThrow();
      expect(translations).toContainEqual([origin.x * renderer.tileSize, origin.y * renderer.tileSize]);
      renderer.skipAnimations(); await movement;
    } finally { renderer?.destroy(); clock.mockRestore(); vi.unstubAllGlobals(); }
  });
  it('contains no pictographic emoji in any TypeScript source, including generated data', () => {
    const files = sourceFiles(fileURLToPath(new URL('../src', import.meta.url)));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter(path => /\p{Extended_Pictographic}/u.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it.each<LocaleMode>(['official', 'classic'])('renders and drains Stage 1 dialogue in %s mode', locale => {
    const state = createBattleStateForStage(1, undefined, () => 0);
    const events = drainPresentationEvents(state);
    const lines = events.flatMap(event => event.type === 'dialogue' ? event.lines : []);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(dialoguePresentation(line, locale)).toEqual({ speaker: getDisplayName(getPilot(line.pilotId), locale), text: translateDialogue(line.classicText, locale) });
    }
    expect(drainPresentationEvents(state)).toEqual([]);
    expect(stageTitle(1, locale)).toBe(locale === 'official' ? getStage(1).officialTitle : getStage(1).classicTitle);
    const ally = state.units.find(unit => unit.side === 'ally')!;
    expect(unitName(ally, locale)).toContain(getDisplayName(getMech(ally.mechId), locale));
    expect(bilingual(getMech(ally.mechId), locale)).toContain(getDisplayName(getMech(ally.mechId), locale));
  });

  it('preserves a Stage 1 move/undo/forecast/attack through auto, slot and JSON saves', () => {
    const state = createBattleStateForStage(1, undefined, () => 0); const stage = getStage(1);
    const opening = drainPresentationEvents(state);
    expect(opening.some(event => event.type === 'dialogue')).toBe(true);
    const ally = state.units.find(unit => unit.side === 'ally' && unit.pilotId === 6)!;
    expect(ally).toBeDefined(); const origin = { x: ally.x, y: ally.y };
    const destination = computeReachableTiles(stage, state.units, ally).find(tile =>
      (tile.x !== ally.x || tile.y !== ally.y) && !state.units.some(unit => isOnMap(unit) && unit.x === tile.x && unit.y === tile.y));
    expect(destination).toBeDefined();
    const path = moveUnit(state, ally.id, destination!);
    expect(path[0]).toEqual(origin); expect(ally.hasMoved).toBe(true);
    expect(ally.originBeforeMove).toEqual(origin);
    expect(drainPresentationEvents(state)).toContainEqual({ type: 'unitMove', unitId: ally.id, path });
    cancelMove(state, ally.id);
    expect(ally).toMatchObject({ ...origin, hasMoved: false, originBeforeMove: null });
    expect(drainPresentationEvents(state).some(event => event.type === 'unitMove')).toBe(true);

    // Arrange a legal skirmish using actual Stage 1 units, terrain and weapons.
    const enemy = state.units.find(unit => unit.side === 'enemy')!;
    const mech = getMech(ally.mechId);
    const weapon = [mech.weapon1Id, mech.weapon2Id].map(getWeapon).find(item => item.kind === 'attack' && item.power[enemy.domain] > 0)!;
    expect(weapon).toBeDefined();
    let placed = false;
    for (let x = 1; x < stage.borderedWidth - 1 && !placed; x++) {
      for (let y = 1; y < stage.borderedHeight - 1; y++) {
        if (state.units.some(unit => unit.id !== enemy.id && isOnMap(unit) && unit.x === x && unit.y === y)) continue;
        enemy.x = x; enemy.y = y;
        if (canTargetUnitWithWeapon(stage, ally, enemy, weapon)) { placed = true; break; }
      }
    }
    expect(placed).toBe(true);
    const forecast = buildBattleForecast(stage, state.units, ally, weapon, enemy);
    expect(forecast.hitRate).toBeGreaterThanOrEqual(0); expect(forecast.hitRate).toBeLessThanOrEqual(100);
    expect(forecast.damage).toBeGreaterThan(0);
    expect(weaponRangeLabel(weapon)).toContain(String(getEffectiveWeaponRange(weapon)));
    const hp = enemy.hp; resolveAttack(state, ally.id, weapon, enemy.id, () => 0);
    expect(ally.hasActed).toBe(true); expect(ally.originBeforeMove).toBeNull();
    const exchange = drainPresentationEvents(state);
    const strike = exchange.find(event => event.type === 'combatStrike' && event.attackerId === ally.id);
    expect(strike).toMatchObject({ type: 'combatStrike', weaponId: weapon.id, damage: forecast.hitRate > 0 ? forecast.damage : 0, remainingHp: forecast.hitRate > 0 ? Math.max(0, hp - forecast.damage) : hp });
    expect(drainPresentationEvents(state)).toEqual([]);

    const storage = memoryStorage(); const store = createSaveStore(storage);
    const data: SaveData = { version: 1, settings: { ...DEFAULT_GAME_SETTINGS }, campaign: state.campaign, battle: state };
    store.saveAuto(data); store.saveToSlot(1, data);
    const reopened = createSaveStore(storage); const auto = reopened.loadAuto()!; const slot = reopened.loadFromSlot(1)!;
    expect(auto).toEqual(data); expect(slot).toEqual(data);
    expect(auto.battle!.campaign).toBe(auto.campaign); expect(auto.battle).not.toBe(state);
    expect(reopened.importSaveFromJson(reopened.exportSaveToJson(slot))).toEqual(data);
    expect(reopened.listSlots()).toHaveLength(6);
    const progression = [...data.campaign.unlockedStageIds];
    data.settings.unlockAllStages = true; store.saveSettings(data.settings);
    expect(getSelectableStageIds(data.campaign, reopened.loadSettings())).toEqual(getAllStages().map(stage => stage.id));
    expect(getSelectableStageIds(data.campaign, reopened.loadSettings())).toHaveLength(26);
    expect(data.campaign.unlockedStageIds).toEqual(progression);
    store.saveAuto(data); expect(reopened.loadAuto()!.settings.unlockAllStages).toBe(true);
  });

  it('formats standard and evacuation objectives and keeps locale names distinct', () => {
    expect(formatVictoryObjective(getStage(1))).toBe('胜利条件：全灭敌军');
    expect(formatVictoryObjective(getStage(21))).toBe('胜利条件：全军撤离至南端 (Y ≥ 28)');
    const line = { pilotId: 6, classicText: '大卫：刚达出击！' };
    expect(dialoguePresentation(line, 'official')).toEqual({ speaker: '阿姆罗', text: '阿姆罗：高达出击！' });
    expect(dialoguePresentation(line, 'classic').text).toBe(line.classicText);
    const escapeLine = getStage(21).preBattleTalks[0];
    expect(dialoguePresentation(escapeLine, 'official').text).toBe('布莱德，敌人还在反抗吗？');
    expect(dialoguePresentation(escapeLine, 'classic').text).toBe('乔，敌人还在反抗吗？');
    expect(translateDialogue('乔！当心，乔。乔舰长，出发！', 'official')).toBe('布莱德！当心，布莱德。布莱德舰长，出发！');
    expect(translateDialogue('乔装出发，休息后再前进。', 'official')).toBe('乔装出发，休息后再前进。');
    expect(translateDialogue('恐龙，能出发？', 'official')).toBe('恐龙，能出发？');
    expect(translateDialogue('发，确认！龙，欧文，路易！休，等等！', 'official')).toBe('花园丽，确认！龙马，神隼人，巴武藏！白河愁，等等！');
  });
});
