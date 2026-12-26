import { drills, initializeOperation, recoverAce } from './operations';
import type { Sortie } from '../types/game';
import { getStage, getExpThresholdForNextLevel } from '../data/catalog';
import type { BattleState, CampaignState, EnginePresentationEvent } from '../types/game';
import { createCampaignState, setPilotExp } from './stats';
import { spawnUnit } from './spawn';
import { applyTurnStartRecovery, cancelMove } from './carrier';
import { isOnMap } from './pathfinding';
import { checkAndHandleVictory, processDamageConsequences, runStageEvents } from './events';
import { runEnemyAction } from './ai';
import { refreshEnemyAlerts } from './alert';

export { canPersuade, executePersuade, checkAndHandleVictory } from './events';
export { moveUnit, cancelMove, boardCarrier, beginPassengerLaunch, getLaunchablePassengers } from './carrier';

export function createBattleStateForStage(stageId: number, campaign: CampaignState = createCampaignState(), rng: () => number = Math.random, sortie?: Sortie): BattleState {
  if (sortie?.drill && (sortie.difficulty === 'classic' || drills[sortie.drill].stage !== stageId)) throw new Error('无效演习');
  const stage = getStage(stageId);
  const original = campaign;
  if (sortie?.drill) campaign = { ...campaign, pilotExp: {} };
  const getterExp = campaign.pilotExp[8] ?? campaign.pilotExp[9] ?? campaign.pilotExp[10];
  if (getterExp !== undefined) setPilotExp(campaign, 8, getterExp);
  campaign.currentStageId = stageId;
  const state: BattleState = {
    stageId, turn: 1, phase: 'preBattle', units: [], selectedUnitId: null,
    completedImmediateEvents: [], completedAfterBoomEvents: [], recruitmentCompleted: false,
    campaign, money: 0, destroyedAllies: [], presentationEvents: [], nextUnitSequence: 1, eventDepth: 0,
  };
  for (const spawn of stage.allySpawns) spawnUnit(state, sortie?.drill ? { ...spawn, initialExp: getExpThresholdForNextLevel(stageId * 2) } : spawn, 'ally');
  for (const spawn of stage.enemySpawns) spawnUnit(state, spawn, 'enemy');
  if (sortie?.drill) state.campaign = original;
  else runStageEvents(state, [{ type: 'talks', lines: stage.preBattleTalks }, ...(stage.roundEvents[1] ?? [])], rng, stage);
  if (sortie) initializeOperation(state, sortie);
  state.phase = 'ally';
  return state;
}

function terminal(state: BattleState): boolean { return state.phase === 'victory' || state.phase === 'defeat'; }

/** Completes a pending enemy phase; a resumed save never increments its turn twice. */
export function runEnemyTurn(state: BattleState, rng: () => number = Math.random): void {
  if (state.phase !== 'enemy') throw new Error('Battle is not in the enemy phase');
  const stage = getStage(state.stageId);
  // Only units present at phase start can act. Revisit sleeping units if a
  // later counterattack sounded the alarm, without giving anyone two actions.
  const pending = state.units.filter(u => u.side === 'enemy' && !u.hasActed && isOnMap(u));
  while (!terminal(state)) {
    refreshEnemyAlerts(state, stage);
    const enemy = pending.find(u => !u.hasActed && u.aiActivationTurn < state.turn
      && u.side === 'enemy' && isOnMap(u) && state.units.includes(u));
    if (!enemy) break;
    runEnemyAction(state, enemy.id, rng, stage);
    processDamageConsequences(state, stage, rng);
  }
  if (terminal(state)) return;
  state.presentationEvents.push(...applyTurnStartRecovery(stage, state.units));
  state.phase = 'ally';
  recoverAce(state);
  if (state.operation?.drill) checkAndHandleVictory(state, stage, rng);
  state.selectedUnitId = null;
  state.presentationEvents.push({ type: 'music', musicId: 'main_robot' });
}

export function endAllyTurn(state: BattleState, rng: () => number = Math.random): void {
  if (state.phase !== 'ally') throw new Error('Battle is not in the ally phase');
  const stage = getStage(state.stageId);
  for (const unit of state.units) {
    if (!unit.hasActed && unit.originBeforeMove?.launchedFromCarrierId) cancelMove(state, unit.id);
  }
  processDamageConsequences(state, stage, rng);
  if (checkAndHandleVictory(state, stage, rng) || terminal(state)) return;
  state.turn += 1;
  for (const unit of state.units) {
    unit.hasMoved = false; unit.hasActed = false; unit.originBeforeMove = null;
  }
  state.phase = 'enemy';
  state.presentationEvents.push({ type: 'music', musicId: 'main_enemy' });
  if (!state.operation?.drill) runStageEvents(state, stage.roundEvents[state.turn] ?? [], rng, stage);
  processDamageConsequences(state, stage, rng);
  if (!terminal(state)) runEnemyTurn(state, rng);
}

export function findNextActiveAlly(state: BattleState) {
  const selected = state.units.findIndex(u => u.id === state.selectedUnitId);
  for (let offset = 1; offset <= state.units.length; offset += 1) {
    const unit = state.units[(selected + offset) % state.units.length];
    if (unit.side === 'ally' && isOnMap(unit) && !unit.hasActed) return unit;
  }
  return null;
}

/** UI consumes immutable snapshots in order, or discards them to fast-forward. */
export function drainPresentationEvents(state: BattleState): EnginePresentationEvent[] {
  return state.presentationEvents.splice(0);
}
