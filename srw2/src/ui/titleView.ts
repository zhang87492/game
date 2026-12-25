import { difficulties, drills, ranks, recordKey } from '../engine/operations';
import type { Difficulty } from '../types/game';
import { getAllStages } from '../data/catalog';
import { getSelectableStageIds } from '../engine/saveStore';
import type { CampaignState, GameSettings, SaveData } from '../types/game';
import { button, element } from './dom';
import { icon } from './icons';
import { stageTitle } from './presentation';

interface TitleActions { continue: () => void; stages: () => void; saves: () => void; settings: () => void }

export function titleView(auto: SaveData | null, settings: GameSettings, actions: TitleActions): HTMLElement {
  const view = element('main', 'title-view');
  const crest = element('div', 'game-crest'); crest.innerHTML = icon('crest');
  view.append(
    crest,
    element('p', 'eyebrow', 'SUPER ROBOT WARS II'),
    element('h1', '', '第二次超级机器人大战'),
    element('p', 'title-subtitle', '现代彩色重制版'),
  );
  const nav = element('nav', 'title-actions'); nav.setAttribute('aria-label', '主菜单');
  if (auto) {
    const id = auto.battle?.stageId ?? auto.campaign.currentStageId;
    const op = auto.battle?.operation;
    const name = op?.drill ? drills[op.drill].name : `第 ${id} 话 ${stageTitle(id, settings.localeMode)}`;
    if (!auto.battle) {
      nav.append(button('继续战役 · 选关', actions.continue, 'play', false, 'primary'));
    } else {
      const cont = button('', actions.continue, 'play', false, 'primary continue-btn');
      const copy = element('span', 'continue-copy');
      copy.append(
        element('strong', '', '继续战斗'),
        element('small', 'continue-meta num', `${difficulties[op?.difficulty ?? 'classic']} · ${name} · 第 ${auto.battle.turn} 回合`),
      );
      cont.querySelector('span')?.replaceWith(copy);
      nav.append(cont);
    }
  }
  nav.append(
    button('战役选关', actions.stages, 'map'),
    button('存档与备份', actions.saves, 'save'),
    button('游戏设置', actions.settings, 'settings'),
  );
  view.append(nav, element('p', 'title-footnote muted', '26 话完整战役 · 离线战术终端'));
  return view;
}

export function stageSelectView(campaign: CampaignState, settings: GameSettings, onStart: (id: number) => void, onUnlock: (value: boolean) => void, onBack: () => void, mode: Difficulty = 'classic'): HTMLElement {
  const view = element('main', 'stage-select');
  const header = element('header', 'page-heading');
  header.append(
    button('返回', onBack, 'back', false, 'compact-btn'),
    element('h1', '', '战役选关'),
    element('span', 'badge num page-progress', `已通关 ${campaign.clearedStageIds.length} / 26`),
  );
  view.append(header);

  const toggle = element('label', 'switch-row');
  const check = element('input'); check.type = 'checkbox'; check.role = 'switch'; check.checked = settings.unlockAllStages;
  check.addEventListener('change', () => onUnlock(check.checked));
  toggle.append(element('span', '', '解锁全 26 话自由选关'), check);
  view.append(toggle);

  const available = getSelectableStageIds(campaign, settings);
  const cards = element('div', 'stage-list');
  const styles = { A: '平原山林', B: '荒漠基地', C: '要塞室内', D: '宇宙空间' } as const;
  for (const stage of getAllStages()) {
    const unlocked = available.includes(stage.id);
    const cleared = campaign.clearedStageIds.includes(stage.id);
    const card = button('', () => onStart(stage.id), undefined, !unlocked, 'stage-card');
    card.replaceChildren();
    const head = element('div', 'stage-card-head');
    head.append(element('span', 'eyebrow num', `第 ${String(stage.id).padStart(2, '0')} 话`));
    const badges = element('div', 'chip-row');
    const grade = campaign.workshop?.records[recordKey(stage.id, { difficulty: mode })];
    if (grade !== undefined) {
      badges.append(element('span', grade === 3 ? 'badge rank-badge rank-s' : 'badge rank-badge spirit-chip', `${ranks[grade]} 级`));
    }
    badges.append(element('span', cleared ? 'badge success-badge' : unlocked ? 'badge spirit-chip' : 'badge', cleared ? '已通关' : unlocked ? '可出击' : '未解锁'));
    head.append(badges);

    const titles = element('div', 'stage-card-titles');
    titles.append(
      element('strong', '', stageTitle(stage.id, settings.localeMode)),
      element('small', 'muted', settings.localeMode === 'official' ? stage.classicTitle : stage.officialTitle),
    );
    const meta = element('small', 'muted num stage-card-meta', `${styles[stage.mapStyle]} · ${stage.interiorWidth}×${stage.interiorHeight}`);
    card.append(head, titles, meta);
    cards.append(card);
  }
  view.append(cards);
  return view;
}
