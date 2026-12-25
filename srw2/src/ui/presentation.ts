import { getDisplayName, getMech, getPilot, getStage } from '../data/catalog';
import { translateDialogue } from '../data/names';
import type { LocaleMode, StageDef, TalkLine, UnitState, WeaponDef } from '../types/game';
import { getEffectiveWeaponRange } from '../engine/pathfinding';
export const stageTitle = (id: number, locale: LocaleMode): string => locale === 'official' ? getStage(id).officialTitle : getStage(id).classicTitle;
export const bilingual = (def: { officialName: string; classicName: string }, locale: LocaleMode): string => {
  const primary = locale === 'official' ? def.officialName : def.classicName;
  const secondary = locale === 'official' ? def.classicName : def.officialName;
  return primary === secondary ? primary : `${primary} / ${secondary}`;
};
export const unitName = (unit: UnitState, locale: LocaleMode): string => `${getDisplayName(getMech(unit.mechId), locale)} · ${getDisplayName(getPilot(unit.pilotId), locale)}`;
export function formatVictoryObjective(stage: StageDef): string {
  const condition = stage.victoryCondition;
  if (condition?.type === 'AllRobotsPositionYMore') return `胜利条件：全军撤离至南端 (Y ≥ ${condition.value})`;
  return '胜利条件：全灭敌军';
}
export const dialoguePresentation = (line: TalkLine, locale: LocaleMode): { speaker: string; text: string } => ({ speaker: getDisplayName(getPilot(line.pilotId), locale), text: translateDialogue(line.classicText, locale) });
export function weaponRangeLabel(weapon: WeaponDef): string {
  const range = getEffectiveWeaponRange(weapon);
  return weapon.kind === 'repair' ? '修理 1' : weapon.kind === 'map' ? `地图炮 2-${range}` : range <= 1 ? `射程 ${range}` : `射程 2-${range}`;
}
