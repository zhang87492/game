import { getMech, getPilot } from '../data/catalog';
import type { MechDef, UnitState } from '../types/game';
import { getUnitDerivedStats, syncGetterSp } from './stats';

export function getAvailableTransforms(unit: UnitState): MechDef[] {
  const mech = getMech(unit.mechId);
  const group = mech.typeFlags & 0x0c;
  if (group === 0) return [];
  const result: MechDef[] = [];
  for (const direction of [-1, 1]) {
    let index = mech.typeFlags & 0x30;
    for (let id = mech.id + direction; id >= 0; id += direction) {
      let candidate: MechDef;
      try { candidate = getMech(id); } catch { break; }
      const nextIndex = candidate.typeFlags & 0x30;
      if ((candidate.typeFlags & 0x0c) !== group || candidate.movement <= 0 || (direction < 0 ? nextIndex >= index : nextIndex <= index)) break;
      result.push(candidate);
      index = nextIndex;
    }
  }
  return result;
}

export function applyTransform(unit: UnitState, targetMechId: number): UnitState {
  if (unit.hp <= 0 || unit.hasActed || unit.carrierUnitId !== null || !getAvailableTransforms(unit).some(m => m.id === targetMechId)) throw new Error('Unavailable transformation');
  const target = getMech(targetMechId);
  syncGetterSp(unit);
  unit.mechId = target.id;
  unit.domain = target.domain;
  if ((target.typeFlags & 0x0c) === 0x08) {
    const pilotId = [0, 8, 9, 10][target.typeFlags >> 4];
    if (!pilotId) throw new Error('Invalid Getter form');
    unit.getterPilotSp ??= {};
    for (const id of [8, 9, 10]) unit.getterPilotSp[id] ??= getPilot(id).initialSp + 5 * Math.max(0, unit.level - 1);
    unit.pilotId = pilotId;
    unit.sp = unit.getterPilotSp[pilotId];
  }
  // Reference transforms retain current HP, clamped to the new form's capacity.
  const stats = getUnitDerivedStats(unit);
  unit.hp = Math.min(unit.hp, stats.maxHp);
  unit.sp = Math.min(unit.sp, stats.maxSp);
  syncGetterSp(unit);
  return unit;
}
