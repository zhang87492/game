import type {
  LocaleMode, MapStyle, MechDef, NamedDef, PilotDef, SpiritDef, SpiritId,
  StageDef, TerrainTileInfo, WeaponDef,
} from '../types/game';
import {
  rawMechs, rawPilots, rawWeapons, rawSpirits, rawTerrain,
  experienceThresholds, terrainHitModifiers, pilotAvatarIds,
} from './generated/rawTables';
import { rawStages } from './generated/rawStages';
import { officialMechNames, officialPilotNames, officialWeaponNames, officialStageTitles } from './names';

function requiredName(names: readonly string[], id: number, label: string): string {
  const value = names[id];
  if (!value) throw new RangeError(`Missing official ${label} name for ID ${id}`);
  return value;
}

function withNames<T extends Omit<NamedDef, 'officialName'>>(
  rows: readonly T[], names: readonly string[], label: string,
): (T & { officialName: string })[] {
  return rows.map(row => ({ ...row, officialName: requiredName(names, row.id, label) }));
}

const mechs: readonly MechDef[] = withNames(rawMechs, officialMechNames, 'mech');
const pilots: readonly PilotDef[] = withNames(rawPilots, officialPilotNames, 'pilot');
const weapons: readonly WeaponDef[] = withNames(rawWeapons, officialWeaponNames, 'weapon');
const stages: readonly StageDef[] = rawStages.map(stage => ({
  ...stage, officialTitle: requiredName(officialStageTitles, stage.id, 'stage'),
}));

function byId<T extends { id: number }>(rows: readonly T[], id: number, label: string): T {
  if (!Number.isInteger(id)) throw new RangeError(`Invalid ${label} ID: ${id}`);
  const row = rows.find(item => item.id === id);
  if (!row) throw new RangeError(`Unknown ${label} ID: ${id}`);
  return row;
}

export function getStage(stageId: number): StageDef { return byId(stages, stageId, 'stage'); }
export function getAllStages(): readonly StageDef[] { return stages; }
export function getMech(mechId: number): MechDef { return byId(mechs, mechId, 'mech'); }
export function getPilot(pilotId: number): PilotDef { return byId(pilots, pilotId, 'pilot'); }
export function getWeapon(weaponId: number): WeaponDef { return byId(weapons, weaponId, 'weapon'); }
export function getSpirit(spiritId: SpiritId): SpiritDef { return byId(rawSpirits, spiritId, 'spirit'); }
export function getAllSpirits(): readonly SpiritDef[] { return rawSpirits; }

/** The reference derives level i by comparing total EXP with table[i]. */
export function getExpThresholdForNextLevel(currentLevel: number): number {
  if (!Number.isSafeInteger(currentLevel) || currentLevel < 1) {
    throw new RangeError(`Level must be a positive integer: ${currentLevel}`);
  }
  return experienceThresholds[currentLevel] ?? Number.POSITIVE_INFINITY;
}

// Air / land / sea. Tile IDs are shared by different terrain across map styles
// (e.g. desert and indoor wall), so tune by the source table's terrain name.
const movementOverrides: Partial<Record<string, TerrainTileInfo['movementCosts']>> = {
  山地: [2, 3, 4],
  海: [1, 4, 1],
  沙漠: [1, 3, 3],
  草地: [1, 1, 2],
  裂地板: [1, 3, 3],
  回复站: [1, 1, 1],
};

export function getTerrainInfo(style: MapStyle, kind: number): TerrainTileInfo {
  const table = rawTerrain[style];
  if (!table || !Number.isInteger(kind) || kind < 0 || kind >= table.names.length) {
    throw new RangeError(`Unknown terrain ${style}:${kind}`);
  }
  const override = movementOverrides[table.names[kind]];
  const movementCosts: TerrainTileInfo['movementCosts'] = override ? [...override] : [
    table.movementCosts[0][kind], table.movementCosts[1][kind], table.movementCosts[2][kind],
  ];
  return {
    style, kind, name: table.names[kind], movementCosts,
    hitModifier: terrainHitModifiers[kind], isSupply: kind === 10,
    isImpassableWall: movementCosts.every(cost => cost >= 999),
  };
}

/** Names are chosen at render time so changing locale never mutates game data. */
export function getDisplayName(def: NamedDef, mode: LocaleMode = 'official'): string {
  return mode === 'classic' ? def.classicName : def.officialName;
}

function assetPath(relativePath: string): string {
  return `${import.meta.env.BASE_URL}assets/${relativePath}`;
}

export function getMechAssetPaths(mechId: number): { allySprite: string; enemySprite: string; portrait: string; fallback: string } {
  const mech = getMech(mechId);
  const fallback = assetPath('img/undefined.png');
  return {
    allySprite: mech.assets.allySprite === null ? fallback : assetPath(`img/${mech.assets.allySprite}`),
    enemySprite: mech.assets.enemySprite === null ? fallback : assetPath(`img/${mech.assets.enemySprite}`),
    portrait: mech.assets.portrait === null ? fallback : assetPath(`img/${mech.assets.portrait}`),
    fallback,
  };
}

export function getPilotAvatarPath(pilotId: number): string {
  getPilot(pilotId);
  const avatarId = pilotAvatarIds[pilotId];
  return avatarId === null ? assetPath('img/undefined.png') : assetPath(`img/people/${avatarId}.png`);
}
