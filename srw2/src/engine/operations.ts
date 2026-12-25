import { getStage, getTerrainInfo } from '../data/catalog';
import type { BattleState, CampaignState, Drill, Part, Sortie, StageDef, UnitState, Workshop } from '../types/game';
import { isOnMap, manhattanDistance } from './pathfinding';
import { getUnitDerivedStats, isGetterPilot, syncGetterSp } from './stats';

export const difficulties = { classic: '经典', normal: '普通', hard: '困难', expert: '极限' };
export const parts: Record<Part, string> = {
  breaker: '破阵核心 · 对有掩护的目标增伤 30%',
  booster: '推进器 · 移动 +1', scope: '瞄准镜 · 命中 +12', shield: '装甲板 · 减伤 20%', reactor: '反应炉 · 每回合恢复 6 SP',
};
export const drills = {
  hold: { stage: 1, name: '孤岛防线', goal: '守住母舰至第 6 回合，母舰不得离开初始位置', limit: 6 },
  escort: { stage: 2, name: '穿越封锁', goal: '8 回合内护送母舰至东侧 X ≥ 27', limit: 8 },
  hunt: { stage: 3, name: '猎鹰行动', goal: '7 回合内击坠金色标记的指挥机', limit: 7 },
};
export const ranks = ['C', 'B', 'A', 'S'];
export const upgrades = { weapons: '武器校准 · 全队伤害 +3%', armor: '装甲改造 · 全队减伤 3%', training: '协同训练 · 援攻与掩护各 +3%' };
export function workshop(): Workshop { return { weapons: 0, armor: 0, training: 0, cycle: 1, records: {} }; }
export function points(w: Workshop): number {
  return 2 + Object.values(w.records).reduce((sum, grade) => sum + grade + 1, 0)
    - [w.weapons, w.armor, w.training].reduce((sum, level) => sum + level * (level + 1) / 2, 0);
}
export function upgrade(w: Workshop, key: keyof typeof upgrades): boolean {
  if (w[key] >= 5 || points(w) <= w[key]) return false;
  w[key]++;
  return true;
}
export function recordKey(id: number, sortie: Pick<Sortie, 'difficulty' | 'drill'>): string {
  return sortie.difficulty + '-' + (sortie.drill ?? id);
}
export function newCycle(c: CampaignState): CampaignState {
  if (new Set(c.clearedStageIds).size !== 26 || !c.workshop) throw new Error('请先完成全部战役');
  return { currentStageId: 1, unlockedStageIds: [1], clearedStageIds: [], money: Math.floor(c.money / 2),
    pilotExp: {}, workshop: { ...c.workshop, records: { ...c.workshop.records }, cycle: c.workshop.cycle + 1 } };
}
export function unlockedBreaker(w: Workshop): boolean {
  return Object.entries(w.records).some(([key, grade]) => grade === 3 && /-(hold|escort|hunt)$/.test(key));
}
export function isAce(op: Sortie, u: UnitState): boolean {
  return u.side === 'ally' && (op.ace === u.pilotId || (isGetterPilot(op.ace) && isGetterPilot(u.pilotId)));
}
export function initializeOperation(state: BattleState, sortie: Sortie): void {
  if (sortie.difficulty === 'classic') return;
  state.campaign.workshop ??= workshop();
  if (sortie.part === 'breaker' && !unlockedBreaker(state.campaign.workshop)) throw new Error('需在任意演习取得 S 级');
  const enemies = state.units.filter(u => u.side === 'enemy');
  const leader = enemies.sort((a,b) => b.level - a.level || b.hp - a.hp)[0];
  state.operation = { ...sortie, commander: leader?.id ?? '', linked: 0, kills: 0, counters: 0, pilots: [] };
  for (const unit of state.units) {
    if (isAce(sortie, unit) && sortie.part === 'booster') unit.booster = true;
    if (unit.side === 'enemy' && sortie.drill) unit.aiActivationTurn = 0;
  }
}
export function recoverAce(state: BattleState): void {
  const op = state.operation;
  if (op?.part !== 'reactor') return;
  for (const unit of state.units) if (isAce(op, unit) && isOnMap(unit)) {
    unit.sp = Math.min(getUnitDerivedStats(unit).maxSp, unit.sp + 6);
    syncGetterSp(unit);
  }
}
export function pressure(state: BattleState): number {
  const op = state.operation;
  if (!op) return 0;
  return difficultyLevel(op.difficulty, state.campaign.workshop?.cycle ?? 1);
}
export function difficultyLevel(mode: Sortie['difficulty'], cycle: number): number {
  return (mode === 'expert' ? 2 : mode === 'hard' ? 1 : 0) + Math.min(2, cycle - 1);
}
export function supported(units: readonly UnitState[], unit: UnitState): boolean {
  return units.some(other => other.id !== unit.id && other.side === unit.side && isOnMap(other) && manhattanDistance(unit, other) === 1);
}
export function tactics(state: BattleState, stage: StageDef, source: UnitState, target: UnitState) {
  const op = state.operation;
  const tags: string[] = [];
  let power = 100;
  let accuracy = 0;
  if (!op) return { power, accuracy, tags };
  const w = state.campaign.workshop!;
  const level = pressure(state);
  const ally = source.side === 'ally';
  const support = supported(state.units, source);
  const cover = supported(state.units, target);
  const add = (name: string, amount: number) => {
    if (amount) { power += amount; tags.push(name + (amount > 0 ? ' +' : ' ') + amount + '%'); }
  };
  if (support) add('援攻', ally ? 15 + 3 * w.training : 12 + level * 4);
  if (cover) add('掩护', ally ? -10 - level * 3 : -12 - 3 * w.training);
  if (target.domain !== 2 && getTerrainInfo(stage.mapStyle, stage.grid[target.x][target.y]).hitModifier < 1) add('地形', -10);
  if (ally) {
    add('校准', 3 * w.weapons);
    if (op.pilots.includes(source.pilotId) && support) add('默契', 8);
    if (support && source.activeSpirits.length) add('共鸣', 5);
    if (isAce(op, source) && op.part === 'scope') { accuracy = 12; tags.push('瞄准 +12'); }
    if (isAce(op, source) && op.part === 'breaker' && cover) add('破阵', 30);
    if (target.id === op.commander && cover) add('护卫盾', -15);
  } else {
    add('装甲', -3 * w.armor);
    if (isAce(op, target) && op.part === 'shield') add('装甲板', -20);
    if (source.id === op.commander && source.hp * 2 <= getUnitDerivedStats(source).maxHp) add('过载', 25);
    if (level && !cover) add('孤立', 6 * level);
  }
  return { power: Math.max(25, power), accuracy, tags };
}

// Each chapter has a turn target and a secondary objective independent of its scripted victory.
const chapters = [
  [14,'link',3], [13,'pilots',4], [14,'counter',2], [16,'link',5], [15,'pilots',5],
  [17,'counter',3], [14,'link',4], [16,'pilots',3], [16,'counter',2], [18,'link',6],
  [18,'pilots',6], [15,'counter',3], [15,'link',6], [17,'pilots',6], [18,'counter',4],
  [15,'link',7], [19,'pilots',6], [16,'counter',4], [15,'link',5], [16,'pilots',6],
  [12,'evac',5], [20,'counter',4], [14,'link',7], [17,'pilots',7], [17,'counter',5], [13,'link',4],
] as const;
export function missionTargets(id: number, level: number, drill?: Drill) {
  const [turns, kind, count] = chapters[id - 1];
  const limit = drill ? drills[drill].limit : turns - Math.min(3, level);
  const label = { link: '援攻命中', pilots: '不同机师击坠敌机', counter: '反击击坠', evac: '独立撤离' }[kind];
  return { limit, kind, count, label };
}
export function objectives(state: BattleState) {
  const op = state.operation!;
  const { limit, kind, count, label } = missionTargets(state.stageId, pressure(state), op.drill);
  const current = { link: op.linked, pilots: op.pilots.length, counter: op.counters,
    evac: state.units.filter(u => u.side === 'ally' && isOnMap(u) && u.y >= 28).length }[kind];
  return [
    { text: '回合 ' + state.turn + '/' + limit, met: state.turn <= limit },
    { text: '零战损 · 损失 ' + state.destroyedAllies.length, met: !state.destroyedAllies.length },
    { text: label + ' ' + current + '/' + count, met: current >= count },
  ];
}
export function settle(state: BattleState): void {
  const op = state.operation!;
  const records = state.campaign.workshop!.records;
  const key = recordKey(state.stageId, op);
  op.grade = objectives(state).filter(item => item.met).length;
  op.bonus = Math.max(0, op.grade - (records[key] ?? -1));
  records[key] = Math.max(records[key] ?? -1, op.grade);
}
export function drillResult(state: BattleState, drill: Drill): BattleState['phase'] | undefined {
  const ship = state.units.find(u => u.side === 'ally' && u.pilotId === 54);
  if (drill !== 'hunt' && !ship) return 'defeat';
  if (drill === 'hold') {
    const start = getStage(state.stageId).allySpawns.find(u => u.pilotId === 54)!;
    if (ship!.x !== start.x || ship!.y !== start.y) return 'defeat';
    if (state.turn >= 6 && state.phase === 'ally') return 'victory';
  }
  if (drill === 'escort' && ship!.x >= 27 && state.turn <= 8) return 'victory';
  if (drill === 'hunt' && !state.units.some(u => u.id === state.operation!.commander) && state.turn <= 7) return 'victory';
  if (state.turn > drills[drill].limit) return 'defeat';
}
