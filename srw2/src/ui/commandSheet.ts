import { missionGoal } from './operationsView';
import { isAce, objectives, parts, supported } from '../engine/operations';
import { getDisplayName, getMech, getMechAssetPaths, getPilot, getPilotAvatarPath, getSpirit, getStage, getWeapon } from '../data/catalog';
import { canPersuade, getAvailableTransforms, getLaunchablePassengers, getUnitDerivedStats, getValidTargetsForWeapon, isCarrierUnit, isOnMap, isPendingLaunch } from '../engine';
import type { BattleState, GameSettings, UnitState, WeaponDef } from '../types/game';
import { button, element, portrait } from './dom';
import { bilingual, weaponRangeLabel } from './presentation';
export interface CommandActions {
  weapon: (weapon: WeaponDef) => void; spirits: () => void; undo: () => void; wait: () => void;
  transform: () => void; launch: () => void; persuade: (target: UnitState) => void; next: () => void; end: () => void; cancelTarget: () => void;
}
function meter(label: string, value: number, max: number, className: string): HTMLElement {
  const row = element('div', 'meter-row'); row.append(element('small', '', `${label} ${value} / ${max}`));
  const bar = element('progress', className); bar.max = Math.max(1, max); bar.value = value; bar.setAttribute('aria-label', label); row.append(bar); return row;
}
export function commandSheet(battle: BattleState, unit: UnitState | null, settings: GameSettings, actions: CommandActions, busy: boolean, targeting: boolean): HTMLElement {
  const sheet = element('section', 'command-sheet'); sheet.setAttribute('aria-label', '战术指令');
  const active = unit && unit.side === 'ally' && !unit.hasActed && isOnMap(unit) && battle.phase === 'ally';
  if (unit) {
    const pilot = getPilot(unit.pilotId); const mech = getMech(unit.mechId); const stats = getUnitDerivedStats(unit);
    const header = element('div', 'unit-header');
    header.append(portrait(getPilotAvatarPath(unit.pilotId), getDisplayName(pilot, settings.localeMode), 'pilot-avatar'), portrait(getMechAssetPaths(unit.mechId).portrait, getDisplayName(mech, settings.localeMode), 'unit-portrait'));
    const name = element('div', 'unit-names'); name.append(element('strong', '', bilingual(mech, settings.localeMode)), element('small', 'muted', bilingual(pilot, settings.localeMode)), element('small', '', `Lv.${unit.level} · EXP ${unit.exp} · ${['空', '陆', '海'][unit.domain]}${unit.hasActed ? ' · 已待命' : ''}`)); header.append(name);
    const gauges = element('div', 'unit-gauges'); gauges.append(meter('HP', unit.hp, stats.maxHp, 'hp-bar'), meter('SP', unit.sp, stats.maxSp, 'sp-bar'));
    const statsRow = element('div', 'stat-row'); for (const text of [`机动 ${stats.effectiveMovement}`, `强度 ${stats.attack}`, `防卫 ${stats.defense}`, `速度 ${stats.speed}`]) statsRow.append(element('span', '', text));
    sheet.append(header, gauges, statsRow);
    if (battle.operation) {
      const info = [];
      if (unit.side === 'enemy') info.push('下回合预判 · 紫格落点 / 红圈目标，随局势改变');
      if (unit.side === 'ally' && battle.operation.pilots.includes(unit.pilotId)) info.push('默契已激活');
      if (isAce(battle.operation, unit)) info.push(parts[battle.operation.part]);
      if (supported(battle.units, unit)) info.push('相邻协同');
      if (unit.id === battle.operation.commander) info.push(unit.hp * 2 <= stats.maxHp ? '指挥机 · 过载' : '指挥机');
      if (info.length) sheet.append(element('small', 'accent-text', info.join(' · ')));
    }
    if (unit.activeSpirits.length) { const chips = element('div', 'chip-row'); for (const id of unit.activeSpirits) chips.append(element('span', 'badge spirit-chip', getDisplayName(getSpirit(id), settings.localeMode))); sheet.append(chips); }
  }
  if (active && unit) {
    const grid = element('div', 'action-grid'); const mech = getMech(unit.mechId);
    for (const [index, id] of [mech.weapon1Id, mech.weapon2Id].entries()) {
      const weapon = getWeapon(id); const targets = getValidTargetsForWeapon(getStage(battle.stageId), battle.units, unit, weapon);
      const control = button(`武器 ${index + 1} · ${bilingual(weapon, settings.localeMode)}`, () => actions.weapon(weapon), 'weapon', busy || id === 0 || !targets.length, 'weapon-button');
      control.append(element('small', '', `${weaponRangeLabel(weapon)} · 火力 ${weapon.power.join('/')} ${!targets.length ? '· 无可用目标' : ''}`)); grid.append(control);
    }
    grid.append(button('精神', actions.spirits, 'spirit', busy), button('撤回', actions.undo, 'undo', busy || !unit.originBeforeMove));
    if (getAvailableTransforms(unit).length) grid.append(button('变形', actions.transform, 'transform', busy));
    if (isCarrierUnit(unit) && getLaunchablePassengers(battle, unit.id).length) grid.append(button('起飞', actions.launch, 'launch', busy));
    const persuade = battle.units.find(target => canPersuade(battle, unit.id, target.id));
    if (persuade) grid.append(button('劝降', () => actions.persuade(persuade), 'talk', busy, 'recruit-button'));
    if (targeting) grid.append(button('取消瞄准', actions.cancelTarget, 'back', busy));
    grid.append(button('待命', actions.wait, 'wait', busy || isPendingLaunch(unit), 'primary')); sheet.append(grid);
  } else {
    const allies = battle.units.filter(u => u.side === 'ally' && u.hp > 0); const count = allies.filter(u => !u.hasActed && isOnMap(u)).length;
    sheet.append(element('strong', 'objective-banner', missionGoal(battle)), element('p', 'muted', `未行动我军 ${count} / 总我军 ${allies.length} · 剩余敌军 ${battle.units.filter(u => u.side === 'enemy' && u.hp > 0).length}`));
    if (battle.operation) sheet.append(element('small', 'accent-text', objectives(battle).map(item => item.text).join(' · ')));
    const grid = element('div', 'action-grid'); grid.append(button('下一台未行动', actions.next, 'next', busy || count === 0), button('结束回合', actions.end, 'wait', busy || battle.phase !== 'ally', 'primary')); sheet.append(grid);
  }
  return sheet;
}
