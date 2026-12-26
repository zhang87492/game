import { missionGoal } from './operationsView';
import { enemyAlertRadius, isEnemyActive } from '../engine/alert';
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
  const row = element('div', 'meter-row');
  const head = element('div', 'meter-head');
  head.append(element('small', 'muted', label), element('small', 'num', `${value} / ${max}`));
  const bar = element('progress', className); bar.max = Math.max(1, max); bar.value = value; bar.setAttribute('aria-label', label);
  row.append(head, bar);
  return row;
}

export function commandSheet(battle: BattleState, unit: UnitState | null, settings: GameSettings, actions: CommandActions, busy: boolean, targeting: boolean): HTMLElement {
  const sheet = element('section', 'command-sheet'); sheet.setAttribute('aria-label', '战术指令');
  const active = unit && unit.side === 'ally' && !unit.hasActed && isOnMap(unit) && battle.phase === 'ally';

  if (unit) {
    const pilot = getPilot(unit.pilotId); const mech = getMech(unit.mechId); const stats = getUnitDerivedStats(unit);
    const header = element('div', 'unit-header');
    header.append(
      portrait(getPilotAvatarPath(unit.pilotId), getDisplayName(pilot, settings.localeMode), 'pilot-avatar'),
      portrait(getMechAssetPaths(unit.mechId).portrait, getDisplayName(mech, settings.localeMode), 'unit-portrait'),
    );
    const name = element('div', 'unit-names');
    name.append(element('strong', '', bilingual(mech, settings.localeMode)), element('small', 'muted', bilingual(pilot, settings.localeMode)));
    const sub = element('div', 'chip-row unit-meta-row');
    sub.append(
      element('small', 'muted num', `Lv.${unit.level} · EXP ${unit.exp}`),
      element('span', 'badge', ['空', '陆', '海'][unit.domain]),
    );
    if (unit.hasActed) sub.append(element('span', 'badge', '已待命'));
    name.append(sub);
    header.append(name);

    const gauges = element('div', 'unit-gauges');
    gauges.append(meter('HP', unit.hp, stats.maxHp, 'hp-bar'), meter('SP', unit.sp, stats.maxSp, 'sp-bar'));

    const statsRow = element('div', 'stat-row');
    for (const [label, value] of [['机动', stats.effectiveMovement], ['强度', stats.attack], ['防卫', stats.defense], ['速度', stats.speed]] as const) {
      const cell = element('div', 'stat-cell');
      cell.append(element('small', 'muted', label), element('strong', 'num', String(value)));
      statsRow.append(cell);
    }
    sheet.append(header, gauges, statsRow);

    const chips = element('div', 'chip-row');
    if (unit.side === 'enemy') {
      const stage = getStage(battle.stageId);
      const next = { ...battle, turn: battle.turn + 1 };
      const radius = enemyAlertRadius(next, unit, stage);
      const status = isEnemyActive(next, unit, stage) ? '下回合主动行动'
        : radius ? `警戒 ${radius} 格 · 最迟第 ${unit.aiActivationTurn + 1} 回合出击`
        : '固定待机';
      chips.append(element('span', 'badge', status));
    }
    if (battle.operation) {
      if (unit.id === battle.operation.commander) {
        chips.append(element('span', 'badge rank-s', unit.hp * 2 <= stats.maxHp ? '指挥机 · 过载 +25%' : '金标指挥机'));
      }
      if (unit.side === 'ally' && battle.operation.pilots.includes(unit.pilotId)) chips.append(element('span', 'badge success-badge', '默契已激活'));
      if (isAce(battle.operation, unit)) chips.append(element('span', 'badge spirit-chip', parts[battle.operation.part].split(' · ')[0]));
      if (supported(battle.units, unit)) chips.append(element('span', 'badge spirit-chip', '相邻协同'));
    }
    for (const id of unit.activeSpirits) chips.append(element('span', 'badge spirit-chip', getDisplayName(getSpirit(id), settings.localeMode)));
    if (chips.childElementCount) sheet.append(chips);
    if (battle.operation && unit.side === 'enemy') {
      sheet.append(element('small', 'muted enemy-plan-hint', '下回合预判：紫格落点 / 红圈目标（随局势变化）'));
    }
  }

  if (active && unit) {
    const grid = element('div', 'action-grid'); const mech = getMech(unit.mechId);
    for (const [index, id] of [mech.weapon1Id, mech.weapon2Id].entries()) {
      const weapon = getWeapon(id); const targets = getValidTargetsForWeapon(getStage(battle.stageId), battle.units, unit, weapon);
      const control = button(`武器 ${index + 1} · ${bilingual(weapon, settings.localeMode)}`, () => actions.weapon(weapon), 'weapon', busy || id === 0 || !targets.length, 'weapon-button');
      control.append(element('small', 'num', `${weaponRangeLabel(weapon)} · 火力 ${weapon.power.join('/')}${!targets.length ? ' · 无目标' : ''}`));
      grid.append(control);
    }
    grid.append(button('精神', actions.spirits, 'spirit', busy), button('撤回', actions.undo, 'undo', busy || !unit.originBeforeMove));
    if (getAvailableTransforms(unit).length) grid.append(button('变形', actions.transform, 'transform', busy));
    if (isCarrierUnit(unit) && getLaunchablePassengers(battle, unit.id).length) grid.append(button('起飞', actions.launch, 'launch', busy));
    const persuade = battle.units.find(target => canPersuade(battle, unit.id, target.id));
    if (persuade) grid.append(button('劝降', () => actions.persuade(persuade), 'talk', busy, 'recruit-button'));
    if (targeting) grid.append(button('取消瞄准', actions.cancelTarget, 'back', busy));
    grid.append(button('待命', actions.wait, 'wait', busy || isPendingLaunch(unit), 'primary'));
    sheet.append(grid);
  } else {
    const allies = battle.units.filter(u => u.side === 'ally' && u.hp > 0);
    const count = allies.filter(u => !u.hasActed && isOnMap(u)).length;
    const enemies = battle.units.filter(u => u.side === 'enemy' && u.hp > 0).length;
    sheet.append(
      element('strong', 'objective-banner', missionGoal(battle)),
      element('div', 'overview-counts num', `未行动我军 ${count} / ${allies.length} · 剩余敌军 ${enemies}`),
    );
    if (battle.operation) {
      const chips = element('div', 'chip-row');
      for (const item of objectives(battle)) {
        chips.append(element('span', item.met ? 'badge success-badge num' : 'badge num', item.text));
      }
      sheet.append(chips);
    }
    const grid = element('div', 'action-grid');
    grid.append(button('下一台未行动', actions.next, 'next', busy || count === 0), button('结束回合', actions.end, 'wait', busy || battle.phase !== 'ally', 'primary'));
    sheet.append(grid);
  }
  return sheet;
}
