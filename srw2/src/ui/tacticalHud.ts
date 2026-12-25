import type { BattleState, GameSettings, GridPosition } from '../types/game';
import { getStage, getTerrainInfo } from '../data/catalog';
import { isOnMap, isPendingLaunch } from '../engine';
import { button, element } from './dom';
import { missionName } from './operationsView';
import { difficulties } from '../engine/operations';

export type InteractionMode = 'idle' | 'unitSelected' | 'weaponTargeting' | 'spiritAllyTargeting' | 'teleportTileTargeting' | 'enemyTurn';

export function tacticalHud(battle: BattleState, settings: GameSettings, actions: { next: () => void; zoomIn: () => void; zoomOut: () => void; center: () => void; menu: () => void }, busy: boolean): HTMLElement {
  const view = element('header', 'top-hud');
  const title = element('div', 'hud-summary');
  title.append(element('strong', 'hud-title', missionName(battle, settings)));
  const meta = element('div', 'hud-meta num');
  if (battle.operation) meta.append(element('span', 'badge spirit-chip', difficulties[battle.operation.difficulty]));
  meta.append(
    element('small', 'muted', `第 ${battle.turn} 回合`),
    element('small', 'muted', `¥${battle.campaign.money + (battle.phase === 'victory' ? 0 : battle.money)}`),
  );
  title.append(meta);

  const count = battle.units.filter(u => u.side === 'ally' && isOnMap(u) && !u.hasActed).length;
  const controls = element('nav', 'hud-controls'); controls.setAttribute('aria-label', '战场控制');
  controls.append(button(`下一台 (${count})`, actions.next, 'next', busy || count === 0, 'num'));
  for (const [label, action, glyph] of [['放大地图', actions.zoomIn, 'plus'], ['缩小地图', actions.zoomOut, 'minus'], ['居中地图', actions.center, 'center'], ['战场菜单', actions.menu, 'menu']] as const) {
    const control = button('', action, glyph, busy && glyph === 'menu', 'icon-button');
    control.setAttribute('aria-label', label); control.title = label;
    controls.append(control);
  }
  view.append(title, controls);
  return view;
}

export function terrainStrip(battle: BattleState, inspected: GridPosition | null, mode: InteractionMode): HTMLElement {
  const strip = element('div', 'terrain-bar');
  const stage = getStage(battle.stageId);
  if (inspected) {
    const tile = getTerrainInfo(stage.mapStyle, stage.grid[inspected.x][inspected.y]);
    const costs = tile.movementCosts.map((n, i) => `${['空', '陆', '海'][i]}${n >= 999 ? '×' : n}`).join(' ');
    strip.append(element('span', 'terrain-info num', `${tile.name} · ${tile.isImpassableWall ? '不可通行' : costs} · ${tile.isSupply ? '补给 +30% HP' : `命中修正 ${Math.round(tile.hitModifier * 100)}%`}`));
  }
  const selected = battle.units.find(unit => unit.id === battle.selectedUnitId);
  const hint = mode === 'unitSelected' && selected && isPendingLaunch(selected)
    ? '点选蓝格离开母舰后行动 · 撤回取消出击'
    : ({
      idle: '点选我军，或点按「下一台」切换未行动机体',
      unitSelected: '蓝格数字为每格消耗，默认 1 · 红圈目标 · 金格搭载',
      weaponTargeting: '点选高亮目标，预览后确认开火',
      spiritAllyTargeting: '点选我军或从列表选择目标',
      teleportTileTargeting: '点选青色空格，完成传真',
      enemyTurn: '敌方行动演出中，可随时跳过',
    })[mode];
  strip.append(element('span', 'context-hint', hint));
  strip.setAttribute('role', 'status');
  return strip;
}
