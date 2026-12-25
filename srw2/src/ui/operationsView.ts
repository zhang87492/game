import { getDisplayName, getPilot, getStage } from '../data/catalog';
import { difficultyLevel, missionTargets, difficulties, drills, objectives, parts, points, ranks, recordKey, upgrade, upgrades, workshop, unlockedBreaker } from '../engine/operations';
import type { BattleState, CampaignState, Difficulty, Drill, GameSettings, Part, Sortie, Workshop } from '../types/game';
import { button, element, modal } from './dom';
import { formatVictoryObjective, stageTitle } from './presentation';

export function missionName(state: BattleState, settings: GameSettings): string {
  const drill = state.operation?.drill;
  return drill ? drills[drill].name : '第 ' + state.stageId + ' 话 · ' + stageTitle(state.stageId, settings.localeMode);
}
export function missionGoal(state: BattleState): string {
  const drill = state.operation?.drill;
  return drill ? drills[drill].goal : formatVictoryObjective(getStage(state.stageId));
}
const rules = '相邻友机提供援攻和掩护，敌军也能协同。金标指挥机有邻军时额外减伤 15%，半血后下次交战起伤害 +25%。机师首次击坠后，本话援攻再加 8%，携带精神状态再加 5%。地图炮不受编队与改造影响。';
export function report(state: BattleState) {
  const op = state.operation!;
  const panel = element('section', 'ops-panel');
  panel.append(element('strong', 'accent-text', difficulties[op.difficulty] + ' · ' + (op.grade === undefined ? '作战目标' : ranks[op.grade] + ' 级 · 研发点 +' + op.bonus)),
    element('p', '', missionGoal(state)));
  for (const item of objectives(state)) panel.append(element('small', item.met ? 'accent-text' : 'muted', (item.met ? '达成  ' : '未达成  ') + item.text));
  panel.append(element('small', 'muted', '击坠 ' + op.kills + ' · ' + parts[op.part]), element('small', 'muted', rules));
  return panel;
}
export function modePanel(campaign: CampaignState, mode: Difficulty, choose: (value: Difficulty) => void, play: (id: Drill) => void, cycle: () => void) {
  const panel = element('section', 'ops-panel');
  const grid = element('div', 'ops-modes');
  for (const key of Object.keys(difficulties) as Difficulty[]) {
    const pick = button(difficulties[key], () => choose(key), undefined, false, key === mode ? 'selected' : '');
    pick.setAttribute('aria-pressed', String(mode === key)); grid.append(pick);
  }
  panel.append(grid);
  if (mode === 'classic') panel.append(element('small', 'muted', '原有战役规则 · 共享战役进度，不启用战术加成'));
  else {
    const w = campaign.workshop ?? workshop();
    panel.append(element('small', 'muted', ({
      normal: '相邻协同与指挥机 · 适合初次挑战',
      hard: '更积极的集火 · 孤立受伤 +6% · 评级时限缩短 1 回合',
      expert: '优先追击伤员 · 孤立受伤 +12% · 评级时限缩短 2 回合',
    })[mode]), element('strong', '', '独立演习  /  第 ' + w.cycle + ' 周目 · ' + points(w) + ' 研发点'));
    const list = element('div', 'ops-drills');
    for (const drill of Object.keys(drills) as Drill[]) {
      const grade = w.records[recordKey(drills[drill].stage, { difficulty: mode, drill })];
      list.append(button(drills[drill].name + (grade === undefined ? '' : ' · ' + ranks[grade]), () => play(drill)));
    }
    panel.append(list, element('small', 'muted', '演习使用固定等级。任一演习获 S 级解锁隐藏零件。出击会更新自动档，请先手动保存进行中的战斗。'));
    if (campaign.clearedStageIds.length === 26 && campaign.workshop) panel.append(button('开启下一周目', cycle, 'next'));
  }
  return panel;
}

export function prepare(id: number, campaign: CampaignState, settings: GameSettings, difficulty: Difficulty, drill: Drill | undefined, deploy: (sortie: Sortie, draft: Workshop) => void) {
  const stage = getStage(id);
  const view = modal(drill ? drills[drill].name : stageTitle(id, settings.localeMode));
  const draft = { ...(campaign.workshop ?? workshop()) };
  const sortie: Sortie = { difficulty, drill, ace: stage.allySpawns[0].pilotId, part: 'scope' };
  const target = missionTargets(id, difficultyLevel(difficulty, draft.cycle), drill);
  const controls = element('div', 'ops-panel');
  const pilot = element('select', 'ops-select'); pilot.setAttribute('aria-label', '装备机师');
  for (const spawn of stage.allySpawns) pilot.add(new Option(getDisplayName(getPilot(spawn.pilotId), settings.localeMode), String(spawn.pilotId)));
  pilot.onchange = () => { sortie.ace = Number(pilot.value); };
  const part = element('select', 'ops-select'); part.setAttribute('aria-label', '强化零件');
  for (const key of Object.keys(parts) as Part[]) {
    if (key !== 'breaker' || unlockedBreaker(draft)) part.add(new Option(parts[key], key));
  }
  part.value = sortie.part;
  part.onchange = () => { sortie.part = part.value as Part; };
  const draw = () => {
    controls.replaceChildren(element('strong', '', '整备工坊 · 可用研发点 ' + points(draft)));
    for (const key of Object.keys(upgrades) as (keyof typeof upgrades)[]) {
      const cost = draft[key] + 1;
      controls.append(button(upgrades[key] + ' · Lv.' + draft[key] + (cost > 5 ? ' 已满' : ' / ' + cost + ' 点'),
        () => { upgrade(draft, key); draw(); }, undefined, cost > 5 || points(draft) < cost));
    }
    controls.append(button('重置分配 · 全额返还', () => { draft.armor = draft.training = draft.weapons = 0; draw(); }, 'undo'));
  };
  draw();
  view.body.append(element('p', 'objective-banner', drill ? drills[drill].goal : formatVictoryObjective(stage)),
    element('small', 'accent-text', 'S 级目标 · ' + target.limit + ' 回合内 / 零战损 / ' + target.label + ' ' + target.count),
    element('strong', '', '指定机师与强化零件'), pilot, part,
    button(difficulties[difficulty] + ' · 确认出击', () => { view.close(); deploy(sortie, draft); }, 'play', false, 'primary'),
    controls, element('small', 'muted', '出击时保存分配。首次获 C / B / A / S 级可得 1 / 2 / 3 / 4 点。同一难度重玩仅补差额。'),
    element('small', 'muted', rules));
}
