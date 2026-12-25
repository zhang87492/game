import { getExpThresholdForNextLevel, getMech, getPilot } from '../data/catalog';
import type { BattleState, CampaignState, SpiritId, UnitState } from '../types/game';

export function getLevelGrowthBonus(growthCode: number, level: number): number {
  const l = Math.max(0, level - 1);
  switch (growthCode) {
    case 0: return Math.ceil(l * 1.5);
    case 1: return l * 2;
    case 2: return l * 5;
    case 3: return l * 10;
    case 7: return l === 0 ? 0 : Math.floor(l * 2.5) - 1;
    case 8: return l * 3;
    default: return Math.floor(l * 1.5);
  }
}

export function hasSpirit(unit: UnitState, id: SpiritId): boolean { return unit.activeSpirits.includes(id); }
export function isGetterPilot(id: number): boolean { return id >= 8 && id <= 10; }

export function getUnitDerivedStats(unit: UnitState) {
  const mech = getMech(unit.mechId);
  const pilot = getPilot(unit.pilotId);
  const baseMovement = mech.movement + pilot.bonuses.movement + (unit.booster ? 1 : 0);
  return {
    maxHp: mech.maxHp + pilot.bonuses.hp + getLevelGrowthBonus(mech.growth.hp, unit.level),
    baseMovement,
    effectiveMovement: baseMovement + (hasSpirit(unit, 7) ? 5 : hasSpirit(unit, 1) ? 3 : 0),
    speed: mech.speed + pilot.bonuses.speed + getLevelGrowthBonus(mech.growth.speed, unit.level),
    attack: mech.attack + pilot.bonuses.attack + getLevelGrowthBonus(mech.growth.attack, unit.level),
    defense: mech.defense + pilot.bonuses.defense + getLevelGrowthBonus(mech.growth.defense, unit.level),
    maxSp: pilot.initialSp + 5 * Math.max(0, unit.level - 1),
  };
}

export function getLevelForExp(exp: number): number {
  if (!Number.isFinite(exp) || exp < 0) throw new RangeError('EXP must be finite and nonnegative');
  let level = 1;
  while (exp >= getExpThresholdForNextLevel(level)) level += 1;
  return level;
}

export function createCampaignState(): CampaignState {
  return { unlockedStageIds: [1], clearedStageIds: [], currentStageId: 1, money: 0, pilotExp: {} };
}

export function setPilotExp(campaign: CampaignState, pilotId: number, exp: number): void {
  for (const id of isGetterPilot(pilotId) ? [8, 9, 10] : [pilotId]) campaign.pilotExp[id] = exp;
}

export function syncGetterSp(unit: UnitState): void {
  if (isGetterPilot(unit.pilotId)) {
    unit.getterPilotSp ??= {};
    unit.getterPilotSp[unit.pilotId] = unit.sp;
  }
}

export function healUnit(unit: UnitState, amount: number): number {
  if (unit.hp <= 0) return 0;
  const oldHp = unit.hp;
  unit.hp = Math.min(getUnitDerivedStats(unit).maxHp, unit.hp + Math.max(0, Math.floor(amount)));
  return unit.hp - oldHp;
}

export function awardExperience(state: BattleState, unit: UnitState, exp: number): void {
  const oldLevel = unit.level;
  const before = getUnitDerivedStats(unit);
  unit.exp += Math.floor(exp);
  unit.level = getLevelForExp(unit.exp);
  const after = getUnitDerivedStats(unit);
  // Level growth preserves damage and spent SP, including inactive Getter pilots.
  unit.hp = Math.min(after.maxHp, unit.hp + after.maxHp - before.maxHp);
  unit.sp = Math.min(after.maxSp, unit.sp + after.maxSp - before.maxSp);
  if (unit.getterPilotSp) {
    for (const id of [8, 9, 10]) {
      const maxSp = getPilot(id).initialSp + 5 * (unit.level - 1);
      unit.getterPilotSp[id] = Math.min(maxSp, (unit.getterPilotSp[id] ?? getPilot(id).initialSp + 5 * (oldLevel - 1)) + 5 * (unit.level - oldLevel));
    }
    syncGetterSp(unit);
  }
  if (!state.operation?.drill) setPilotExp(state.campaign, unit.pilotId, unit.exp);
  if (unit.level > oldLevel) state.presentationEvents.push({
    type: 'levelUp', unitId: unit.id, fromLevel: oldLevel, toLevel: unit.level,
    maxHp: after.maxHp, maxSp: after.maxSp, attack: after.attack, defense: after.defense, speed: after.speed,
  });
}
