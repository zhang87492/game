import { drillResult, settle } from './operations';
import { getMech, getStage, getWeapon } from '../data/catalog';
import type { BattleState, ConditionCheck, StageDef, StageEvent, TalkLine, UnitState } from '../types/game';
import { getUnitDerivedStats, isGetterPilot, setPilotExp } from './stats';
import { spawnUnit } from './spawn';
import { canTargetUnitWithWeapon, findMovePath, isOnMap, isPendingLaunch, manhattanDistance } from './pathfinding';
import { isCarrierUnit, requireUnit, syncCarrierPassengers } from './carrier';
import { resolveAttack, resolveMapWeapon } from './combat';

function matchesPilot(unit: UnitState, pilotId: number): boolean {
  return unit.pilotId === pilotId || (unit.side === 'ally' && isGetterPilot(unit.pilotId) && isGetterPilot(pilotId));
}

export function evaluateCondition(state: BattleState, check: ConditionCheck): boolean {
  if (check.type === 'AllRobotsPositionYMore') return state.units.filter(u => u.side === 'ally' && isOnMap(u)).every(u => u.y >= check.value);
  const matching = state.units.filter(u => matchesPilot(u, check.peopleId));
  switch (check.type) {
    case 'HasPeople': return matching.some(isOnMap);
    case 'hpLessThan': return matching.some(u => u.hp < check.hpTarget);
    case 'hpLessThanMax': return matching.some(u => u.hp < getUnitDerivedStats(u).maxHp);
    case 'RobotBoom': return !matching.some(u => u.hp > 0);
  }
}

function dialogue(state: BattleState, lines: TalkLine[]): void {
  if (lines.length) state.presentationEvents.push({ type: 'dialogue', lines: lines.map(line => ({ ...line })) });
}

function findPilot(state: BattleState, id: number): UnitState | undefined {
  return state.units.find(u => u.hp > 0 && matchesPilot(u, id));
}

function removeUnit(state: BattleState, unit: UnitState, destroyed: boolean): void {
  if (!state.units.includes(unit)) return;
  state.units.splice(state.units.indexOf(unit), 1);
  if (destroyed && unit.side === 'ally') state.destroyedAllies.push(unit);
  if (state.selectedUnitId === unit.id) state.selectedUnitId = null;
  state.presentationEvents.push(destroyed
    ? { type: 'destruction', unitId: unit.id, position: { x: unit.x, y: unit.y } }
    : { type: 'unitRemove', unitId: unit.id });
  for (const passenger of state.units.filter(u => u.carrierUnitId === unit.id)) {
    passenger.carrierUnitId = null;
    if (destroyed) passenger.hp = 0;
    else removeUnit(state, passenger, false);
  }
}

/** Script movement may exceed a unit's ordinary movement allowance. */
function scriptedPath(from: UnitState, to: { x: number; y: number }) {
  const path = [{ x: from.x, y: from.y }];
  let { x, y } = from;
  while (x !== to.x) { x += Math.sign(to.x - x); path.push({ x, y }); }
  while (y !== to.y) { y += Math.sign(to.y - y); path.push({ x, y }); }
  return path;
}

export function runStageEvents(state: BattleState, events: readonly StageEvent[], rng: () => number = Math.random, stage: StageDef = getStage(state.stageId)): void {
  state.eventDepth += 1;
  try {
    for (const event of events) {
      switch (event.type) {
        case 'talks': dialogue(state, event.lines); break;
        case 'checkAndTalk': dialogue(state, evaluateCondition(state, event.check) ? event.talksTrue : event.talksFalse); break;
        case 'addRobots': for (const spawn of event.spawns) spawnUnit(state, spawn, 'ally'); break;
        case 'addEnemys':
          if (event.music !== 'NoMusic') state.presentationEvents.push({ type: 'music', musicId: event.music ?? 'main_add_enemy' });
          for (const spawn of event.spawns) spawnUnit(state, spawn, 'enemy');
          break;
        case 'playMusic': state.presentationEvents.push({ type: 'music', musicId: event.musicId }); break;
        case 'removeRobot': {
          const unit = findPilot(state, event.peopleId);
          if (unit) removeUnit(state, unit, false);
          break;
        }
        case 'moveRobot': {
          const unit = findPilot(state, event.peopleId);
          const target = event.targetPeopleId === undefined ? undefined : findPilot(state, event.targetPeopleId);
          const x = event.x ?? (target ? target.x + (event.offsetX ?? 0) : undefined);
          const y = event.y ?? (target ? target.y + (event.offsetY ?? 0) : undefined);
          if (!unit || x === undefined || y === undefined) break;
          if (x <= 0 || y <= 0 || x >= stage.borderedWidth - 1 || y >= stage.borderedHeight - 1) throw new Error('Scripted move leaves stage interior');
          const path = findMovePath(stage, state.units, unit, { x, y }) ?? scriptedPath(unit, { x, y });
          unit.x = x; unit.y = y;
          unit.hasMoved = false; unit.hasActed = false; unit.originBeforeMove = null;
          syncCarrierPassengers(state, unit);
          state.presentationEvents.push({ type: 'unitMove', unitId: unit.id, path });
          break;
        }
        case 'attackRobot': {
          const attacker = findPilot(state, event.peopleId);
          if (!attacker) break;
          const mech = getMech(attacker.mechId);
          const weapon = getWeapon(event.weaponSlot === 1 ? mech.weapon1Id : mech.weapon2Id);
          if (weapon.id === 66 && event.targetPeopleId === null) resolveMapWeapon(state, attacker.id, weapon, rng, { stage, scripted: true });
          else if (event.targetPeopleId !== null) {
            const target = findPilot(state, event.targetPeopleId);
            if (target && canTargetUnitWithWeapon(stage, attacker, target, weapon, true)) resolveAttack(state, attacker.id, weapon, target.id, rng, { stage, scripted: true });
          }
          break;
        }
      }
    }
  } finally { state.eventDepth -= 1; }
}

/** Immediate rules are marked BEFORE running, so scripted nested damage cannot replay them. */
export function processDamageConsequences(state: BattleState, stage: StageDef = getStage(state.stageId), rng: () => number = Math.random): void {
  state.eventDepth += 1;
  try {
    for (let index = 0; !state.operation?.drill && index < stage.immediateEvents.length; index += 1) {
      const rule = stage.immediateEvents[index];
      if (!state.completedImmediateEvents.includes(index) && evaluateCondition(state, rule.check)) {
        state.completedImmediateEvents.push(index);
        runStageEvents(state, rule.events, rng, stage);
      }
    }
    // Revisit after each removal: an exploding carrier can destroy its passengers.
    let dead = state.units.find(u => u.hp <= 0);
    while (dead) {
      const pilotId = dead.pilotId;
      removeUnit(state, dead, true);
      if (!state.operation?.drill && stage.afterBoomEvents[pilotId] && !state.completedAfterBoomEvents.includes(pilotId)) {
        state.completedAfterBoomEvents.push(pilotId);
        runStageEvents(state, stage.afterBoomEvents[pilotId], rng, stage);
      }
      dead = state.units.find(u => u.hp <= 0);
    }
  } finally { state.eventDepth -= 1; }
  if (state.eventDepth === 0) checkAndHandleVictory(state, stage, rng);
}

export function checkAndHandleVictory(state: BattleState, stage: StageDef = getStage(state.stageId), rng: () => number = Math.random): boolean {
  if (state.phase === 'victory') return true;
  if (state.phase === 'defeat' || state.eventDepth > 0) return false;
  if (!state.units.some(u => u.side === 'ally' && u.hp > 0)) {
    state.phase = 'defeat';
    state.presentationEvents.push({ type: 'defeat', stageId: state.stageId });
    return false;
  }
  if (state.operation?.drill) {
    const result = drillResult(state, state.operation.drill);
    if (!result) return false;
    state.phase = result;
    state.money = 0;
    if (result === 'victory') {
      settle(state);
      state.presentationEvents.push({ type: 'stageClear', stageId: state.stageId, money: 0 });
      return true;
    }
    state.presentationEvents.push({ type: 'defeat', stageId: state.stageId });
    return false;
  }
  const won = stage.victoryCondition ? evaluateCondition(state, stage.victoryCondition) : !state.units.some(u => u.side === 'enemy' && u.hp > 0);
  if (!won) return false;
  // Set the terminal phase first; recursive victory scripts must never award twice.
  state.phase = 'victory';
  if (state.operation) settle(state);
  runStageEvents(state, stage.victoryEvents, rng, stage);
  for (const unit of [...state.destroyedAllies, ...state.units.filter(u => u.side === 'ally')]) setPilotExp(state.campaign, unit.pilotId, unit.exp);
  state.campaign.money += state.money;
  state.campaign.clearedStageIds = [...new Set([...state.campaign.clearedStageIds, state.stageId])].sort((a, b) => a - b);
  state.campaign.unlockedStageIds = [...new Set([1, ...state.campaign.unlockedStageIds, Math.min(26, state.stageId + 1)])].sort((a, b) => a - b);
  state.campaign.currentStageId = Math.min(26, state.stageId + 1);
  state.presentationEvents.push({ type: 'stageClear', stageId: state.stageId, money: state.money });
  return true;
}

export function canPersuade(state: BattleState, recruiterId: string, enemyId: string, stage: StageDef = getStage(state.stageId)): boolean {
  const recruiter = state.units.find(u => u.id === recruiterId);
  const enemy = state.units.find(u => u.id === enemyId);
  return !!(!state.operation?.drill && stage.persuadeRule && !state.recruitmentCompleted && recruiter && enemy &&
    recruiter.side === 'ally' && !recruiter.hasActed && isOnMap(recruiter) && !isPendingLaunch(recruiter) && enemy.side === 'enemy' && isOnMap(enemy) &&
    stage.persuadeRule.recruiterToTarget[recruiter.pilotId] === enemy.pilotId && manhattanDistance(recruiter, enemy) === 1);
}

/** Returns false for an HP-gated refusal; the recruit remains available on later turns. */
export function executePersuade(state: BattleState, recruiterId: string, enemyId: string, rng: () => number = Math.random, stage: StageDef = getStage(state.stageId)): boolean {
  if (!canPersuade(state, recruiterId, enemyId, stage)) throw new Error('Persuasion is unavailable');
  const recruiter = requireUnit(state, recruiterId);
  const enemy = requireUnit(state, enemyId);
  const rule = stage.persuadeRule!;
  recruiter.hasActed = true; recruiter.originBeforeMove = null;
  if (rule.check && !evaluateCondition(state, rule.check)) { dialogue(state, rule.talksFail ?? []); return false; }
  dialogue(state, rule.talksSuccess);
  removeUnit(state, enemy, false);
  spawnUnit(state, { x: enemy.x, y: enemy.y, pilotId: enemy.pilotId, mechId: rule.joinedMechId, initialExp: rule.joinedExp }, 'ally');
  state.recruitmentCompleted = true;
  checkAndHandleVictory(state, stage, rng);
  return true;
}
