import { getDisplayName, getMech, getPilot, getSpirit, getStage, getWeapon } from '../src/data/catalog';
import {
  buildBattleForecast, calculateDamage, castSpirit, computeReachableTiles, computeTerrainDistanceMap,
  getEffectiveWeaponRange, getTerrainMovementCost, getUnitDerivedStats, getValidTargetsForWeapon,
  importSaveFromJson, isOnMap, manhattanDistance, positionKey,
} from '../src/engine';
import type { BattleState, GridPosition, SpiritId, UnitState } from '../src/types/game';

// External calculator for real browser play. It only reads a user-exported snapshot;
// every recommended action still has to be performed through the game's normal UI.
function attackPlan(state: BattleState, unit: UnitState) {
  const stage = getStage(state.stageId); const mech = getMech(unit.mechId);
  const positions = unit.hasMoved ? [{ x: unit.x, y: unit.y, cost: 0 }] : computeReachableTiles(stage, state.units, unit)
    .filter(p => !state.units.some(other => other.id !== unit.id && isOnMap(other) && other.x === p.x && other.y === p.y));
  let best: { score: number; position: GridPosition; slot: number; target: GridPosition; targetId: string; kind: string } | null = null;
  for (const position of positions) {
    const preview = { ...unit, x: position.x, y: position.y, hasMoved: unit.hasMoved || position.x !== unit.x || position.y !== unit.y };
    for (const [index, id] of [mech.weapon1Id, mech.weapon2Id].entries()) {
      const weapon = getWeapon(id); const targets = getValidTargetsForWeapon(stage, state.units, preview, weapon);
      for (const target of targets) {
        let score: number;
        if (weapon.kind === 'repair') score = Math.min(getUnitDerivedStats(target).maxHp - target.hp, getUnitDerivedStats(unit).maxHp / 2) * 1.1;
        else if (weapon.kind === 'map') score = targets.reduce((sum, enemy) => {
          const damage = calculateDamage(preview, weapon, enemy);
          return sum + Math.min(enemy.hp, damage) + (damage >= enemy.hp ? 120 : 0);
        }, 0);
        else {
          const f = buildBattleForecast(stage, state.units, preview, weapon, target);
          const damage = f.damage * (f.doubleAttack ? 2 : 1);
          const counter = f.counterDamage * f.counterHitRate / 100 * (f.counterDoubleAttack ? 2 : 1);
          score = Math.min(target.hp, damage) * f.hitRate / 100 + (damage >= target.hp ? 120 * f.hitRate / 100 : 0)
            - counter * 0.45 - (counter >= unit.hp ? 150 : 0);
          if (f.hitRate === 0) continue;
        }
        score -= position.cost * 0.05;
        if (!best || score > best.score) best = { score, position: { x: position.x, y: position.y }, slot: index + 1, target: { x: target.x, y: target.y }, targetId: target.id, kind: weapon.kind };
        if (weapon.kind === 'map') break;
      }
    }
  }
  return best;
}

function approach(state: BattleState, unit: UnitState): GridPosition | null {
  const stage = getStage(state.stageId);
  const reachable = computeReachableTiles(stage, state.units, unit).filter(p =>
    !state.units.some(other => other.id !== unit.id && isOnMap(other) && other.x === p.x && other.y === p.y));
  if (stage.victoryCondition?.type === 'AllRobotsPositionYMore') {
    if (unit.y >= stage.victoryCondition.value) return null;
    const routes = Array.from({ length: stage.interiorWidth }, (_, i) => ({ x: i + 1, y: 28 }))
      .filter(p => Number.isFinite(getTerrainMovementCost(stage, p, unit.domain)))
      .map(p => computeTerrainDistanceMap(stage, p, unit.domain));
    const remaining = (p: GridPosition) => Math.min(...routes.map(route => route.get(positionKey(p)) ?? Infinity));
    let distance = remaining(unit); let best: GridPosition | null = null;
    for (const p of reachable) if (remaining(p) < distance) { best = p; distance = remaining(p); }
    return best;
  }
  const mech = getMech(unit.mechId); const weapons = [getWeapon(mech.weapon1Id), getWeapon(mech.weapon2Id)].filter(w => w.kind !== 'repair');
  const range = Math.max(1, ...weapons.map(getEffectiveWeaponRange));
  let best: GridPosition | null = null; let bestScore = Infinity;
  for (const target of state.units.filter(other => other.side === 'enemy' && isOnMap(other))) {
    const distances = computeTerrainDistanceMap(stage, target, unit.domain);
    for (const p of reachable) {
      const distance = distances.get(positionKey(p)) ?? Infinity;
      const d = manhattanDistance(p, target);
      const rangedOnly = weapons.every(w => getEffectiveWeaponRange(w) > 1);
      const score = Math.max(0, distance - range) * 10 + Math.abs(d - (rangedOnly ? 2 : 1)) * 0.1 + p.cost * 0.001 + (rangedOnly && d === 1 ? 20 : 0);
      if (score < bestScore) { best = p; bestScore = score; }
    }
  }
  return best && (best.x !== unit.x || best.y !== unit.y) ? best : null;
}

function recommend(raw: string) {
  const data = importSaveFromJson(raw); const state = data.battle;
  if (!state) throw new Error('No active battle');
  const unit = state.units.find(u => u.id === state.selectedUnitId && u.side === 'ally' && isOnMap(u) && !u.hasActed);
  const summary = { stage: state.stageId, turn: state.turn, phase: state.phase, cleared: data.campaign.clearedStageIds,
    enemyCount: state.units.filter(u => u.side === 'enemy').length, allyCount: state.units.filter(u => u.side === 'ally').length,
    width: getStage(state.stageId).borderedWidth, height: getStage(state.stageId).borderedHeight };
  if (!unit) return { ...summary, action: 'selectNext' };
  const origin = { x: unit.x, y: unit.y }; const spirits: { id: number; label: string }[] = [];
  const pilot = getPilot(unit.pilotId); const stats = getUnitDerivedStats(unit);
  const apply = (id: SpiritId) => {
    if (!pilot.spiritIds.includes(id) || unit.sp < getSpirit(id).spCost || unit.activeSpirits.includes(id)) return false;
    castSpirit(state, unit.id, id); spirits.push({ id, label: getDisplayName(getSpirit(id), data.settings.localeMode) }); return true;
  };
  if (unit.hp < stats.maxHp * 0.45) { if (!apply(9)) apply(0); }
  const hurt = state.units.filter(u => u.side === 'ally' && u.hp < getUnitDerivedStats(u).maxHp * 0.55).length;
  if (hurt >= 3 && !apply(18) && !apply(15)) apply(13);
  let attack = attackPlan(state, unit);
  if (attack && attack.kind !== 'repair') {
    if (unit.sp >= getSpirit(10).spCost) apply(10); else apply(4);
    apply(6);
    if (unit.hp < stats.maxHp * 0.7) apply(3);
    attack = attackPlan(state, unit);
  }
  const escaping = getStage(state.stageId).victoryCondition?.type === 'AllRobotsPositionYMore';
  const position = escaping && !unit.hasMoved ? approach(state, unit) : attack?.position ?? (!unit.hasMoved ? approach(state, unit) : null);
  return { ...summary, action: 'unit', id: unit.id, pilot: getDisplayName(pilot, data.settings.localeMode), mech: getDisplayName(getMech(unit.mechId), data.settings.localeMode),
    hp: unit.hp, sp: unit.sp, origin, spirits, move: position && (position.x !== unit.x || position.y !== unit.y) ? position : null,
    attack: !escaping && attack ? { slot: attack.slot, target: attack.target, targetId: attack.targetId, kind: attack.kind } : null };
}

const input = document.querySelector<HTMLInputElement>('#save')!;
const output = document.querySelector<HTMLElement>('#plan')!;
input.addEventListener('change', () => {
  const file = input.files?.[0]; if (!file) return;
  void file.text().then(raw => { output.textContent = JSON.stringify(recommend(raw)); })
    .catch(error => { output.textContent = JSON.stringify({ error: String(error) }); });
});
