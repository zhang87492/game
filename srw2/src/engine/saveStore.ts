import { drills, parts, points, unlockedBreaker } from './operations';
import type { Workshop } from '../types/game';
import { getMech, getPilot, getStage, getWeapon as getWeaponForValidation } from '../data/catalog';
import { DEFAULT_GAME_SETTINGS } from '../types/game';
import type { BattleState, CampaignState, GameSettings, SaveData, UnitState } from '../types/game';
import { getLevelForExp, getUnitDerivedStats } from './stats';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export interface SlotSummary {
  slot: number; empty: boolean; savedAt?: string; stageId?: number;
  turn?: number; money?: number; averageAllyLevel?: number;
}
interface StoredSave { savedAt: string; data: SaveData }
const prefix = 'srw2:v1:';

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Invalid save: ${message}`);
}
function record(value: unknown, label: string): asserts value is Record<string, unknown> {
  ensure(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}
function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
function numberList(value: unknown, min: number, max: number): value is number[] {
  return Array.isArray(value) && value.every(n => integer(n, min, max)) && new Set(value).size === value.length;
}
function stringOrNull(value: unknown): value is string | null { return value === null || (typeof value === 'string' && value.length > 0); }
function knownId(value: unknown, lookup: (id: number) => unknown, label: string): void {
  ensure(integer(value), `${label} must be an integer`);
  try { lookup(value); } catch { throw new Error(`Invalid save: unknown ${label} ${value}`); }
}
function position(value: unknown, width: number, height: number): void {
  record(value, 'position');
  ensure(integer(value.x, 1, width - 2) && integer(value.y, 1, height - 2), 'position is outside stage interior');
}

function validateSettings(value: unknown): asserts value is GameSettings {
  record(value, 'settings');
  ensure(value.localeMode === 'official' || value.localeMode === 'classic', 'settings.localeMode');
  ensure(typeof value.unlockAllStages === 'boolean', 'settings.unlockAllStages');
  ensure(value.battleSpeed === 1 || value.battleSpeed === 2, 'settings.battleSpeed');
  ensure(typeof value.soundEnabled === 'boolean', 'settings.soundEnabled');
  ensure(value.theme === 'dark' || value.theme === 'light', 'settings.theme');
}

function validateCampaign(value: unknown): asserts value is CampaignState {
  record(value, 'campaign');
  ensure(numberList(value.unlockedStageIds, 1, 26) && value.unlockedStageIds.includes(1), 'campaign.unlockedStageIds must contain stage 1 and only IDs 1..26');
  ensure(numberList(value.clearedStageIds, 1, 26), 'campaign.clearedStageIds must be IDs 1..26');
  ensure(integer(value.currentStageId, 1, 26), 'campaign.currentStageId must be 1..26');
  ensure(integer(value.money), 'campaign.money must be a nonnegative integer');
  if (value.workshop !== undefined) {
    const w = value.workshop;
    record(w, 'workshop');
    ensure(integer(w.cycle, 1) && integer(w.weapons, 0, 5) && integer(w.armor, 0, 5) && integer(w.training, 0, 5), 'workshop levels');
    record(w.records, 'ratings');
    for (const [key, grade] of Object.entries(w.records)) {
      ensure(/^(normal|hard|expert)-([1-9]|1[0-9]|2[0-6]|hold|escort|hunt)$/.test(key) && integer(grade, 0, 3), 'rating');
    }
    ensure(points(w as unknown as Workshop) >= 0, 'research budget');
  }
  record(value.pilotExp, 'campaign.pilotExp');
  for (const [key, exp] of Object.entries(value.pilotExp)) {
    ensure(/^(0|[1-9]\d*)$/.test(key), 'campaign.pilotExp pilot ID');
    knownId(Number(key), getPilot, 'pilot ID');
    ensure(integer(exp), 'pilot EXP must be a nonnegative integer');
  }
  const getter = [value.pilotExp[8], value.pilotExp[9], value.pilotExp[10]];
  if (getter.some(exp => exp !== undefined)) ensure(getter.every(exp => exp === getter[0]), 'Getter EXP must be synchronized');
}

function validateUnit(value: unknown, stageId: number): asserts value is UnitState {
  record(value, 'battle unit');
  ensure(value.booster === undefined || typeof value.booster === 'boolean', 'booster');
  const stage = getStage(stageId);
  ensure(typeof value.id === 'string' && value.id.length > 0, 'unit.id');
  knownId(value.pilotId, getPilot, 'pilot ID');
  knownId(value.mechId, getMech, 'mech ID');
  ensure(value.side === 'ally' || value.side === 'enemy', 'unit.side');
  ensure(integer(value.level, 1, 10000) && integer(value.exp) && integer(value.hp) && integer(value.sp), 'unit level/EXP/HP/SP');
  ensure(value.domain === 0 || value.domain === 1 || value.domain === 2, 'unit.domain');
  ensure(typeof value.hasMoved === 'boolean' && typeof value.hasActed === 'boolean', 'unit action flags');
  ensure(numberList(value.activeSpirits, 0, 18), 'unit.activeSpirits');
  ensure(integer(value.aiActivationTurn), 'unit.aiActivationTurn');
  ensure(stringOrNull(value.carrierUnitId), 'unit.carrierUnitId');
  position(value, stage.borderedWidth, stage.borderedHeight);
  if (value.originBeforeMove !== null) {
    position(value.originBeforeMove, stage.borderedWidth, stage.borderedHeight);
    record(value.originBeforeMove, 'unit.originBeforeMove');
    ensure(value.originBeforeMove.launchedFromCarrierId === undefined || stringOrNull(value.originBeforeMove.launchedFromCarrierId), 'unit launch origin');
  }
  if (value.getterPilotSp !== undefined) {
    record(value.getterPilotSp, 'unit.getterPilotSp');
    ensure(Object.keys(value.getterPilotSp).every(id => ['8', '9', '10'].includes(id)), 'Getter SP pilot IDs');
    for (const id of [8, 9, 10]) ensure(integer(value.getterPilotSp[id]), 'Getter SP pools');
  }
}

function validateBattle(value: unknown): asserts value is BattleState {
  record(value, 'battle');
  ensure(integer(value.stageId, 1, 26) && integer(value.turn, 1), 'battle stage/turn');
  ensure(['ally', 'enemy', 'victory', 'defeat'].includes(String(value.phase)), 'battle.phase must be resumable');
  ensure(Array.isArray(value.units) && Array.isArray(value.destroyedAllies), 'battle units');
  for (const unit of [...value.units, ...value.destroyedAllies]) validateUnit(unit, value.stageId);
  ensure(stringOrNull(value.selectedUnitId), 'battle.selectedUnitId');
  const stage = getStage(value.stageId);
  ensure(numberList(value.completedImmediateEvents, 0, stage.immediateEvents.length - 1), 'completed immediate event indices');
  ensure(numberList(value.completedAfterBoomEvents, 0, 88) && value.completedAfterBoomEvents.every(id => stage.afterBoomEvents[id] !== undefined), 'completed after-boom pilot IDs');
  ensure(typeof value.recruitmentCompleted === 'boolean', 'battle.recruitmentCompleted');
  ensure(integer(value.money) && integer(value.nextUnitSequence, 1) && value.eventDepth === 0, 'battle bookkeeping or unfinished scripted event');
  validateCampaign(value.campaign);
  const op = value.operation;
  if (op !== undefined) {
    record(op, 'operation');
    ensure(value.campaign.workshop && (op.difficulty === 'normal' || op.difficulty === 'hard' || op.difficulty === 'expert'), 'difficulty');
    ensure(typeof op.part === 'string' && Object.hasOwn(parts, op.part) && stage.allySpawns.some(s => s.pilotId === op.ace), 'loadout');
    if (op.part === 'breaker') ensure(unlockedBreaker(value.campaign.workshop), 'locked part');
    ensure(typeof op.commander === 'string' && integer(op.linked) && integer(op.kills) && integer(op.counters) && numberList(op.pilots, 0, 88), 'mission progress');
    if (op.drill !== undefined) ensure(Object.entries(drills).some(([id, d]) => id === op.drill && d.stage === value.stageId), 'drill map');
    if (value.phase === 'victory') ensure(integer(op.grade, 0, 3) && integer(op.bonus, 0, 4), 'result');
  }
  ensure(Array.isArray(value.presentationEvents), 'battle.presentationEvents');
  // The queue is presentation-only and is validated before being preserved on import.
  for (const event of value.presentationEvents) validatePresentationEvent(event, value.stageId);
}

function validatePresentationEvent(event: unknown, stageId: number): void {
  record(event, 'presentation event');
  const id = (key: string) => ensure(typeof event[key] === 'string' && event[key] !== '', `presentation ${key}`);
  const num = (key: string, min = 0) => ensure(integer(event[key], min), `presentation ${key}`);
  switch (event.type) {
    case 'dialogue':
      ensure(Array.isArray(event.lines), 'dialogue lines');
      for (const line of event.lines) { record(line, 'dialogue line'); knownId(line.pilotId, getPilot, 'speaker ID'); ensure(typeof line.classicText === 'string', 'dialogue text'); }
      break;
    case 'unitSpawn': validateUnit(event.unit, stageId); break;
    case 'unitMove': {
      id('unitId'); ensure(Array.isArray(event.path) && event.path.length > 0, 'movement path');
      const stage = getStage(stageId);
      for (const point of event.path) position(point, stage.borderedWidth, stage.borderedHeight);
      ensure(event.teleport === undefined || typeof event.teleport === 'boolean', 'teleport flag'); break;
    }
    case 'combatStrike':
      id('attackerId'); id('defenderId'); knownId(event.weaponId, getWeaponForValidation, 'weapon ID'); num('damage'); num('remainingHp');
      ensure(typeof event.hit === 'boolean' && typeof event.counter === 'boolean', 'combat flags'); break;
    case 'mapWeapon':
      id('unitId'); knownId(event.weaponId, getWeaponForValidation, 'weapon ID');
      ensure(Array.isArray(event.targetIds) && event.targetIds.every(id => typeof id === 'string' && id.length > 0), 'MAP targets'); break;
    case 'hpChange': id('unitId'); num('amount', -Number.MAX_SAFE_INTEGER); num('remainingHp'); break;
    case 'destruction': { id('unitId'); const stage = getStage(stageId); position(event.position, stage.borderedWidth, stage.borderedHeight); break; }
    case 'unitRemove': id('unitId'); break;
    case 'music': ensure(typeof event.musicId === 'string' || integer(event.musicId), 'music cue'); break;
    case 'levelUp':
      id('unitId'); for (const key of ['fromLevel', 'toLevel', 'maxHp', 'maxSp', 'attack', 'defense', 'speed']) num(key); break;
    case 'reward': id('unitId'); num('exp'); num('money'); break;
    case 'spirit': id('unitId'); ensure(integer(event.spiritId, 0, 18), 'spirit ID'); num('spCost'); break;
    case 'transform': id('unitId'); knownId(event.mechId, getMech, 'mech ID'); knownId(event.pilotId, getPilot, 'pilot ID'); break;
    case 'board': case 'launch': id('unitId'); id('carrierId'); break;
    case 'stageClear': ensure(integer(event.stageId, 1, 26), 'cleared stage'); num('money'); break;
    case 'defeat': ensure(integer(event.stageId, 1, 26), 'defeated stage'); break;
    default: throw new Error('Invalid save: unknown presentation event');
  }
}

// Keep catalog lookups (including sparse/unknown IDs) as the validation authority.

function validateSaveData(value: unknown): asserts value is SaveData {
  record(value, 'payload');
  ensure(value.version === 1, 'version must be 1');
  validateSettings(value.settings);
  validateCampaign(value.campaign);
  if (value.battle !== null) {
    validateBattle(value.battle);
    const battle = value.battle;
    const all = [...battle.units, ...battle.destroyedAllies];
    const ids = new Set(all.map(unit => unit.id));
    ensure(ids.size === all.length, 'duplicate unit IDs');
    ensure(battle.selectedUnitId === null || battle.units.some(unit => unit.id === battle.selectedUnitId), 'selected unit does not exist');
    ensure(battle.destroyedAllies.every(unit => unit.side === 'ally' && unit.hp === 0), 'destroyed allies');
    ensure(all.every(unit => !/^(ally|enemy)-\d+$/.test(unit.id) || Number(unit.id.slice(unit.id.indexOf('-') + 1)) < battle.nextUnitSequence), 'unit sequence would reuse an ID');
    for (const unit of all) {
      const stats = getUnitDerivedStats(unit);
      ensure(unit.hp <= stats.maxHp && unit.sp <= stats.maxSp, 'unit HP/SP exceeds capacity');
      ensure(unit.domain === getMech(unit.mechId).domain, 'unit domain does not match mech');
      if (unit.side === 'ally') ensure(unit.level === getLevelForExp(unit.exp), 'ally level does not match EXP');
      if (unit.getterPilotSp) {
        for (const id of [8, 9, 10]) ensure(unit.getterPilotSp[id] <= getPilot(id).initialSp + 5 * (unit.level - 1), 'Getter SP exceeds capacity');
        if (unit.pilotId >= 8 && unit.pilotId <= 10) ensure(unit.getterPilotSp[unit.pilotId] === unit.sp, 'active Getter SP is not synchronized');
      }
      const carrierId = unit.carrierUnitId ?? unit.originBeforeMove?.launchedFromCarrierId;
      if (carrierId) {
        const carrier = battle.units.find(candidate => candidate.id === carrierId && candidate.side === 'ally' && candidate.pilotId === 54 && candidate.hp > 0);
        ensure(unit.side === 'ally' && carrier && carrier.id !== unit.id, 'passenger carrier reference');
        if (unit.carrierUnitId !== null) ensure(unit.x === carrier.x && unit.y === carrier.y, 'passenger position');
      }
    }
    const a = value.campaign;
    const b = battle.campaign;
    ensure(JSON.stringify(a.workshop) === JSON.stringify(b.workshop) && a.money === b.money && a.currentStageId === b.currentStageId &&
      JSON.stringify([...a.unlockedStageIds].sort((a, b) => a - b)) === JSON.stringify([...b.unlockedStageIds].sort((a, b) => a - b)) &&
      JSON.stringify([...a.clearedStageIds].sort((a, b) => a - b)) === JSON.stringify([...b.clearedStageIds].sort((a, b) => a - b)) &&
      Object.keys(a.pilotExp).length === Object.keys(b.pilotExp).length && Object.entries(a.pilotExp).every(([id, exp]) => b.pilotExp[Number(id)] === exp), 'campaign and battle campaign disagree');
    battle.campaign = value.campaign;
  }
}

export function importSaveFromJson(rawJson: string): SaveData {
  let value: unknown;
  try { value = JSON.parse(rawJson); } catch { throw new Error('Invalid save: corrupted JSON'); }
  validateSaveData(value);
  return value;
}
export function exportSaveToJson(saveData: SaveData): string {
  const raw = JSON.stringify(saveData);
  importSaveFromJson(raw);
  return raw;
}

export function getSelectableStageIds(campaign: CampaignState, settings: GameSettings): number[] {
  return settings.unlockAllStages ? Array.from({ length: 26 }, (_, i) => i + 1) : [...new Set([1, ...campaign.unlockedStageIds.filter(id => integer(id, 1, 26))])].sort((a, b) => a - b);
}

function defaultStorage(): StorageLike {
  // Access lazily so the UI can report denied storage instead of claiming a volatile save succeeded.
  return {
    getItem: key => globalThis.localStorage.getItem(key),
    setItem: (key, value) => { globalThis.localStorage.setItem(key, value); },
    removeItem: key => { globalThis.localStorage.removeItem(key); },
  };
}

export function createSaveStore(storage: StorageLike = defaultStorage()) {
  const slotKey = (slot: number) => {
    if (!integer(slot, 1, 6)) throw new RangeError('Manual save slot must be 1..6');
    return `${prefix}slot:${slot}`;
  };
  const read = (key: string): StoredSave | null => {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new Error('Invalid save: corrupted stored JSON'); }
    record(value, 'stored save');
    ensure(typeof value.savedAt === 'string' && Number.isFinite(Date.parse(value.savedAt)), 'savedAt');
    validateSaveData(value.data);
    return { savedAt: value.savedAt, data: value.data };
  };
  const write = (key: string, data: SaveData) => {
    const snapshot = importSaveFromJson(exportSaveToJson(data));
    storage.setItem(key, JSON.stringify({ savedAt: new Date().toISOString(), data: snapshot }));
  };
  return {
    loadSettings(): GameSettings {
      try {
        const raw = storage.getItem(`${prefix}settings`);
        if (raw === null) return { ...DEFAULT_GAME_SETTINGS };
        const value: unknown = JSON.parse(raw); validateSettings(value); return value;
      }
      catch { return { ...DEFAULT_GAME_SETTINGS }; }
    },
    saveSettings(settings: GameSettings): void { validateSettings(settings); storage.setItem(`${prefix}settings`, JSON.stringify(settings)); },
    saveAuto(data: SaveData): void { write(`${prefix}auto`, data); },
    loadAuto(): SaveData | null { return read(`${prefix}auto`)?.data ?? null; },
    hasAutoSave(): boolean { try { return read(`${prefix}auto`) !== null; } catch { return false; } },
    saveToSlot(slot: number, data: SaveData): void { write(slotKey(slot), data); },
    loadFromSlot(slot: number): SaveData | null { return read(slotKey(slot))?.data ?? null; },
    deleteSlot(slot: number): void { storage.removeItem(slotKey(slot)); },
    listSlots(): SlotSummary[] {
      return Array.from({ length: 6 }, (_, index) => {
        const slot = index + 1;
        const saved = read(slotKey(slot));
        if (!saved) return { slot, empty: true };
        const { battle, campaign } = saved.data;
        const allies = battle ? [...battle.units, ...battle.destroyedAllies].filter(u => u.side === 'ally') : [];
        return {
          slot, empty: false, savedAt: saved.savedAt, stageId: battle?.stageId ?? campaign.currentStageId,
          turn: battle?.turn, money: campaign.money + (battle && battle.phase !== 'victory' ? battle.money : 0),
          averageAllyLevel: allies.length ? allies.reduce((sum, u) => sum + u.level, 0) / allies.length : undefined,
        };
      });
    },
    exportSaveToJson, importSaveFromJson,
  };
}
