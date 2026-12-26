import type { BattleState, StageDef, UnitState } from '../types/game';
import { isOnMap, manhattanDistance } from './pathfinding';

/** A zero radius keeps scripted actors on their original activation schedule. */
export function enemyAlertRadius(state: BattleState, enemy: UnitState, stage: StageDef): number {
  if (enemy.mechId === 171) return 0; // Stationary gun emplacements.
  if (stage.id === 5 && enemy.pilotId === 40) return 0; // Scripted withdrawal.
  if (enemy.pilotId === 33) {
    if (stage.id === 8 && !state.completedImmediateEvents.includes(0)) return 0; // Hostage scene.
    if (stage.id === 9 && state.turn < 4) return 0; // Opening missile sequence.
  }
  // Classic battles have no operation record. Use initial levels so a fallen
  // leader does not promote a different group to boss status mid-battle.
  const commander = state.operation ? state.operation.commander === enemy.id
    : stage.enemySpawns.some(s => s.pilotId === enemy.pilotId && s.mechId === enemy.mechId)
      && stage.enemySpawns.every(s => s.level <= enemy.level);
  return commander ? 4 : 6;
}

function inRange(state: BattleState, enemy: UnitState, radius: number): boolean {
  return radius > 0 && state.units.some(u =>
    u.side === 'ally' && isOnMap(u) && manhattanDistance(u, enemy) <= radius);
}

/** No active opposition left: advance only the earliest remaining reserve wave. */
function nextWave(state: BattleState, stage: StageDef): number | null {
  // Stage 9 starts with just its commander. Its first front arrives on turn 2.
  if (!stage.enemySpawns.some(s => s.aiActivationTurn === 0) && !(stage.id === 9 && state.turn >= 4)) return null;
  let earliest = Infinity;
  for (const u of state.units) {
    // Fixed guns and generators cannot advance and must not pin mobile reserves.
    if (u.side !== 'enemy' || !isOnMap(u) || u.mechId === 171 || u.mechId === 172) continue;
    if (u.aiActivationTurn < state.turn) return null;
    const radius = enemyAlertRadius(state, u, stage);
    if (!radius) continue;
    if (inRange(state, u, radius)) return null;
    earliest = Math.min(earliest, u.aiActivationTurn);
  }
  return Number.isFinite(earliest) ? earliest : null;
}

function alerted(state: BattleState, enemy: UnitState, stage: StageDef, wave: number | null): boolean {
  const radius = enemyAlertRadius(state, enemy, stage);
  return radius > 0 && (enemy.aiActivationTurn === wave || inRange(state, enemy, radius));
}

/** Safe for previews, including a cloned enemy and a projected turn number. */
export function isEnemyActive(state: BattleState, enemy: UnitState, stage: StageDef): boolean {
  if (enemy.side !== 'enemy' || !isOnMap(enemy)) return false;
  return enemy.aiActivationTurn < state.turn || alerted(state, enemy, stage, nextWave(state, stage));
}

export function refreshEnemyAlerts(state: BattleState, stage: StageDef): void {
  // Evaluate the wave before waking anyone so the entire group advances together.
  const wave = nextWave(state, stage);
  for (const u of state.units) {
    if (u.side !== 'enemy' || !isOnMap(u) || u.aiActivationTurn < state.turn) continue;
    if (alerted(state, u, stage, wave)) u.aiActivationTurn = 0;
  }
}

/** Use the impact position even for a lethal hit. Alerts never propagate recursively. */
export function notifyEnemyHit(state: BattleState, target: UnitState, stage: StageDef): void {
  if (target.side !== 'enemy') return;
  for (const u of state.units) {
    if (u.side === 'enemy' && isOnMap(u) && manhattanDistance(u, target) <= 3
      && enemyAlertRadius(state, u, stage)) u.aiActivationTurn = 0;
  }
}
