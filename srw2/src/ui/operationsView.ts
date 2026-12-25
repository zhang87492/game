import { getDisplayName, getMech, getMechAssetPaths, getPilot, getPilotAvatarPath, getStage } from '../data/catalog';
import { difficultyLevel, missionTargets, difficulties, drills, objectives, parts, points, ranks, recordKey, upgrade, upgrades, workshop, unlockedBreaker } from '../engine/operations';
import type { BattleState, CampaignState, Difficulty, Drill, GameSettings, Part, Sortie, Workshop } from '../types/game';
import { button, element, modal, portrait } from './dom';
import { bilingual, formatVictoryObjective, stageTitle } from './presentation';

export function missionName(state: BattleState, settings: GameSettings): string {
  const drill = state.operation?.drill;
  return drill ? drills[drill].name : '第 ' + state.stageId + ' 话 · ' + stageTitle(state.stageId, settings.localeMode);
}
export function missionGoal(state: BattleState): string {
  const drill = state.operation?.drill;
  return drill ? drills[drill].goal : formatVictoryObjective(getStage(state.stageId));
}

const RULE_ITEMS = [
  '相邻友机提供援攻与掩护，敌军同样适用；地图炮不受编队与改造影响。',
  '金标指挥机有相邻护卫时额外减伤 15%，半血后从下次交战起伤害 +25%。',
  '机师首次击坠后激活默契，参与援攻再 +8%；携带精神状态时再 +5%。',
  '研发点按各难度最佳评级发放（C/B/A/S 对应 1~4 点），重玩仅补差额。',
] as const;

function splitLabel(text: string): [string, string] {
  const [name, detail = ''] = text.split(' · ');
  return [name, detail];
}

function rulesDisclosure(): HTMLElement {
  const box = element('details', 'rules-disclosure');
  box.append(element('summary', '', '战术规则说明'));
  const list = element('ul', 'rules-list');
  for (const item of RULE_ITEMS) list.append(element('li', '', item));
  box.append(list);
  return box;
}

function rankBadge(grade: number): HTMLElement {
  const cls = grade === 3 ? 'badge rank-badge rank-s' : grade >= 1 ? 'badge rank-badge spirit-chip' : 'badge rank-badge';
  return element('span', cls, `${ranks[grade]} 级`);
}

export function report(state: BattleState): HTMLElement {
  const op = state.operation!;
  const panel = element('section', 'ops-panel ops-report');
  const head = element('div', 'ops-row-between');
  const titleGroup = element('div', 'chip-row');
  titleGroup.append(element('span', 'badge spirit-chip', difficulties[op.difficulty]), element('strong', '', op.grade === undefined ? '作战目标' : '作战评级'));
  head.append(titleGroup);
  if (op.grade !== undefined) {
    const score = element('div', 'chip-row');
    score.append(rankBadge(op.grade));
    if (op.bonus) score.append(element('span', 'badge success-badge num', `研发点 +${op.bonus}`));
    head.append(score);
  }
  panel.append(head, element('p', 'ops-goal-text', missionGoal(state)));

  const list = element('ul', 'ops-checklist');
  for (const item of objectives(state)) {
    const row = element('li', 'ops-check-item');
    row.append(
      element('span', item.met ? 'badge success-badge' : 'badge', item.met ? '达成' : '未达成'),
      element('span', item.met ? 'num' : 'muted num', item.text),
    );
    list.append(row);
  }
  const [partName, partDetail] = splitLabel(parts[op.part]);
  const meta = element('div', 'chip-row');
  meta.append(
    element('span', 'badge num', `击坠 ${op.kills}`),
    element('span', 'badge', partDetail ? `${partName} · ${partDetail}` : partName),
  );
  panel.append(list, meta, rulesDisclosure());
  return panel;
}

export function modePanel(campaign: CampaignState, mode: Difficulty, choose: (value: Difficulty) => void, play: (id: Drill) => void, cycle: () => void): HTMLElement {
  const panel = element('section', 'ops-panel');
  const head = element('div', 'ops-row-between');
  head.append(element('span', 'eyebrow', '作战模式'));
  if (mode !== 'classic') {
    const w = campaign.workshop ?? workshop();
    head.append(element('span', 'badge spirit-chip num', `第 ${w.cycle} 周目 · ${points(w)} 研发点`));
  }
  panel.append(head);

  const grid = element('div', 'ops-modes');
  for (const key of Object.keys(difficulties) as Difficulty[]) {
    const pick = button(difficulties[key], () => choose(key), undefined, false, key === mode ? 'selected' : '');
    pick.setAttribute('aria-pressed', String(mode === key));
    grid.append(pick);
  }
  panel.append(grid);

  if (mode === 'classic') {
    panel.append(element('p', 'ops-note muted', '沿用原版战役规则，共享主线进度，不启用战术协同与研发改造。'));
    return panel;
  }

  const w = campaign.workshop ?? workshop();
  const modeDesc: Record<Exclude<Difficulty, 'classic'>, string> = {
    normal: '启用相邻协同、指挥机与整备工坊，适合初次挑战。',
    hard: '敌军更积极集火，孤立受伤 +6%，评级时限缩短 1 回合。',
    expert: '优先追击受损单位，孤立受伤 +12%，评级时限缩短 2 回合。',
  };
  panel.append(element('p', 'ops-note muted', modeDesc[mode]));

  const drillHead = element('div', 'ops-row-between ops-divider');
  drillHead.append(
    element('strong', 'ops-subtitle', '独立演习'),
    element('span', unlockedBreaker(w) ? 'badge success-badge' : 'muted ops-caption', unlockedBreaker(w) ? '已解锁 · 破阵核心' : '任一演习 S 级解锁隐藏零件'),
  );
  panel.append(drillHead);

  const list = element('div', 'ops-drills');
  for (const drill of Object.keys(drills) as Drill[]) {
    const def = drills[drill];
    const grade = w.records[recordKey(def.stage, { difficulty: mode, drill })];
    const card = button('', () => play(drill), undefined, false, 'drill-card');
    card.replaceChildren();
    const top = element('div', 'ops-row-between full-width');
    top.append(element('strong', '', def.name), grade === undefined ? element('span', 'badge', '未挑战') : rankBadge(grade));
    card.append(top, element('small', 'muted', def.goal));
    list.append(card);
  }
  panel.append(list, element('small', 'muted', '演习使用固定机师等级，不改写主线进度；出击会更新自动档，切换前建议手动留档。'));
  if (campaign.clearedStageIds.length === 26 && campaign.workshop) {
    panel.append(button('开启下一周目', cycle, 'next', false, 'full-width'));
  }
  return panel;
}

const UPGRADE_RATE: Record<keyof typeof upgrades, string> = {
  weapons: '全队伤害 +',
  armor: '全队减伤 +',
  training: '援攻/掩护 +',
};

export function prepare(id: number, campaign: CampaignState, settings: GameSettings, difficulty: Difficulty, drill: Drill | undefined, deploy: (sortie: Sortie, draft: Workshop) => void): void {
  const stage = getStage(id);
  const title = drill ? drills[drill].name : `第 ${id} 话 · ${stageTitle(id, settings.localeMode)}`;
  const view = modal(title);
  const draft = { ...(campaign.workshop ?? workshop()) };
  const sortie: Sortie = { difficulty, drill, ace: stage.allySpawns[0].pilotId, part: 'scope' };
  const target = missionTargets(id, difficultyLevel(difficulty, draft.cycle), drill);

  const summary = element('section', 'ops-section');
  summary.append(element('p', 'objective-banner', drill ? drills[drill].goal : formatVictoryObjective(stage)));
  const targetsWrap = element('div', 'ops-targets');
  targetsWrap.append(element('span', 'eyebrow', 'S 级评级条件'));
  const targetChips = element('div', 'chip-row');
  targetChips.append(
    element('span', 'badge spirit-chip num', `${target.limit} 回合内`),
    element('span', 'badge spirit-chip', '零战损'),
    element('span', 'badge spirit-chip num', `${target.label} ${target.count}`),
  );
  targetsWrap.append(targetChips);
  summary.append(targetsWrap);

  const loadout = element('section', 'ops-section');
  loadout.append(element('strong', 'ops-section-title', '出击配置'));

  const pilotField = element('div', 'ops-field');
  const pilotLabel = element('label', 'ops-field-label', '指定王牌机师');
  const pilotSelect = element('select', 'ops-select');
  pilotSelect.id = 'ops-pilot-select';
  pilotLabel.htmlFor = pilotSelect.id;
  for (const spawn of stage.allySpawns) {
    pilotSelect.add(new Option(`${getDisplayName(getPilot(spawn.pilotId), settings.localeMode)} · ${getDisplayName(getMech(spawn.mechId), settings.localeMode)}`, String(spawn.pilotId)));
  }
  const pilotPreview = element('div', 'ops-pilot-preview');
  const drawPilotPreview = () => {
    const spawn = stage.allySpawns.find(s => s.pilotId === sortie.ace) ?? stage.allySpawns[0];
    const p = getPilot(spawn.pilotId);
    const m = getMech(spawn.mechId);
    pilotPreview.replaceChildren(
      portrait(getPilotAvatarPath(spawn.pilotId), getDisplayName(p, settings.localeMode), 'pilot-avatar compact'),
      portrait(getMechAssetPaths(spawn.mechId).portrait, getDisplayName(m, settings.localeMode), 'unit-portrait compact'),
      (() => {
        const info = element('div', 'unit-names');
        info.append(element('strong', '', bilingual(m, settings.localeMode)), element('small', 'muted', bilingual(p, settings.localeMode)));
        return info;
      })(),
    );
  };
  pilotSelect.onchange = () => { sortie.ace = Number(pilotSelect.value); drawPilotPreview(); };
  drawPilotPreview();
  pilotField.append(pilotLabel, pilotSelect, pilotPreview);

  const partField = element('div', 'ops-field');
  partField.append(element('span', 'ops-field-label', '强化零件（装备于指定机师）'));
  const partGrid = element('div', 'part-grid');
  const availableParts = (Object.keys(parts) as Part[]).filter(key => key !== 'breaker' || unlockedBreaker(draft));
  const drawParts = () => {
    partGrid.replaceChildren();
    for (const key of availableParts) {
      const [name, detail] = splitLabel(parts[key]);
      const card = button('', () => { sortie.part = key; drawParts(); }, undefined, false, `part-card${sortie.part === key ? ' selected' : ''}`);
      card.setAttribute('aria-pressed', String(sortie.part === key));
      card.replaceChildren(element('strong', '', name), element('small', 'muted', detail));
      partGrid.append(card);
    }
  };
  drawParts();
  partField.append(partGrid);
  if (!unlockedBreaker(draft)) {
    partField.append(element('small', 'muted', '任意演习取得 S 级可解锁隐藏零件「破阵核心」。'));
  }
  loadout.append(pilotField, partField);

  const workshopBox = element('section', 'ops-section');
  const drawWorkshop = () => {
    const avail = points(draft);
    const hasAllocation = draft.weapons > 0 || draft.armor > 0 || draft.training > 0;
    const head = element('div', 'ops-row-between');
    head.append(element('strong', 'ops-section-title', '整备工坊'), element('span', 'badge spirit-chip num', `可用研发点 ${avail}`));
    const list = element('div', 'upgrade-list');
    for (const key of Object.keys(upgrades) as (keyof typeof upgrades)[]) {
      const [name] = splitLabel(upgrades[key]);
      const lv = draft[key];
      const cost = lv + 1;
      const row = element('div', 'upgrade-row');
      const info = element('div', 'upgrade-info');
      info.append(
        element('strong', '', name),
        element('small', 'muted num', lv > 0 ? `当前 ${UPGRADE_RATE[key]}${lv * 3}%` : `未强化 · 每级 +3%`),
      );
      const pips = element('div', 'level-pips');
      pips.setAttribute('aria-label', `${name} 等级 ${lv} / 5`);
      for (let i = 1; i <= 5; i++) pips.append(element('span', i <= lv ? 'pip filled' : 'pip'));
      info.append(pips);
      const act = button(cost > 5 ? '已满级' : `升级 · ${cost} 点`, () => { upgrade(draft, key); drawWorkshop(); }, undefined, cost > 5 || avail < cost, 'upgrade-btn num');
      row.append(info, act);
      list.append(row);
    }
    const foot = element('div', 'ops-row-between ops-workshop-foot');
    foot.append(
      element('small', 'muted', '确认出击后保存分配，支持随时免费重置。'),
      button('重置分配', () => { draft.armor = draft.training = draft.weapons = 0; drawWorkshop(); }, 'undo', !hasAllocation, 'compact-btn'),
    );
    workshopBox.replaceChildren(head, list, foot);
  };
  drawWorkshop();

  view.body.append(summary, loadout, workshopBox, rulesDisclosure());
  view.footer.append(
    button(`${difficulties[difficulty]} · 确认出击`, () => { view.close(); deploy(sortie, draft); }, 'play', false, 'primary full-width'),
  );
}
