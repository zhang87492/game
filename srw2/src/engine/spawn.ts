import { getMech, getPilot } from '../data/catalog';
import type { AllySpawn, BattleState, EnemySpawn, UnitState } from '../types/game';
import { getLevelForExp, getUnitDerivedStats, isGetterPilot, setPilotExp } from './stats';

export function spawnUnit(state: BattleState, spawn: AllySpawn | EnemySpawn, side: 'ally' | 'enemy'): UnitState {
  const exp = 'level' in spawn ? 0 : spawn.initialExp ?? state.campaign.pilotExp[spawn.pilotId] ?? 0;
  const level = 'level' in spawn ? spawn.level : getLevelForExp(exp);
  const unit: UnitState = {
    id: `${side}-${state.nextUnitSequence++}`, x: spawn.x, y: spawn.y, pilotId: spawn.pilotId,
    mechId: spawn.mechId, side, level, exp, hp: 0, sp: 0, domain: getMech(spawn.mechId).domain,
    hasMoved: false, hasActed: false, activeSpirits: [],
    aiActivationTurn: 'aiActivationTurn' in spawn ? spawn.aiActivationTurn : 0,
    carrierUnitId: null, originBeforeMove: null,
  };
  const stats = getUnitDerivedStats(unit);
  unit.hp = stats.maxHp;
  unit.sp = stats.maxSp;
  if (isGetterPilot(unit.pilotId)) {
    unit.getterPilotSp = {};
    for (const id of [8, 9, 10]) unit.getterPilotSp[id] = getPilot(id).initialSp + 5 * (level - 1);
  }
  if (side === 'ally' && !state.operation?.drill) setPilotExp(state.campaign, unit.pilotId, exp);
  state.units.push(unit);
  state.presentationEvents.push({ type: 'unitSpawn', unit: { ...unit, activeSpirits: [], getterPilotSp: unit.getterPilotSp ? { ...unit.getterPilotSp } : undefined } });
  return unit;
}
