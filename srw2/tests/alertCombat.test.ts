import { describe, expect, it } from 'vitest';
import { getWeapon } from '../src/data/catalog';
import { resolveAttack, resolveMapWeapon } from '../src/engine/combat';
import { initializeOperation } from '../src/engine/operations';
import { arena, battle, unit } from './engineFixtures';

function guard(id: string, x: number, y = 2) {
  return unit(id, { x, y, side: 'enemy', pilotId: 3, mechId: 54, aiActivationTurn: 12 });
}

describe('Combat alerts', () => {
  it('alerts the victim and guards within three steps without relaying the alert again', () => {
    const ally = unit('a', { activeSpirits: [6] });
    const target = guard('target', 3);
    const near = guard('near', 5, 3);
    const far = guard('far', 5, 4);
    const state = battle([ally, target, near, far]);
    resolveAttack(state, ally.id, getWeapon(1), target.id, () => 0, { stage: arena() });
    expect([target.aiActivationTurn, near.aiActivationTurn, far.aiActivationTurn]).toEqual([0, 0, 12]);
  });

  it('alerts nearby guards on a lethal supported attack before removing the victim', () => {
    const ally = unit('a', { activeSpirits: [6] });
    const target = guard('target', 3);
    target.hp = 1;
    const near = guard('near', 6);
    const state = battle([ally, unit('support', { y: 3 }), target, near]);
    initializeOperation(state, { difficulty: 'normal', part: 'scope', ace: ally.pilotId });
    resolveAttack(state, ally.id, getWeapon(1), target.id, () => 0, { stage: arena() });
    expect(state.operation?.linked).toBe(1);
    expect(state.units).not.toContain(target);
    expect(near.aiActivationTurn).toBe(0);
  });

  it('alerts guards when an active attacker is hit by counterfire', () => {
    const ally = unit('a', { activeSpirits: [6] });
    const enemy = guard('attacker', 3);
    enemy.aiActivationTurn = 0;
    const near = guard('near', 6);
    const state = battle([ally, enemy, near]);
    resolveAttack(state, enemy.id, getWeapon(1), ally.id, () => 0, { stage: arena() });
    expect(near.aiActivationTurn).toBe(0);
  });

  it.each([true, false])('handles every map weapon impact (scripted: %s)', scripted => {
    const ally = unit('a', { mechId: 23 });
    const targets = [guard('east', 8), guard('south', 2, 8)];
    const outside = [guard('guard1', 11), guard('guard2', 2, 11)];
    const state = battle([ally, ...targets, ...outside]);
    resolveMapWeapon(state, ally.id, getWeapon(66), () => 0.99, { stage: arena(), scripted });
    for (const u of targets) expect(u.hp).toBeLessThan(320);
    for (const u of outside) expect(u.hp).toBe(320);
    for (const u of [...targets, ...outside]) expect(u.aiActivationTurn).toBe(scripted ? 12 : 0);
  });

  it.each(['miss', 'scripted'])('does not alert on a %s attack', kind => {
    const ally = unit('a', { activeSpirits: [6] });
    const target = guard('target', 3);
    if (kind === 'miss') target.activeSpirits = [8];
    const near = guard('near', 6);
    const state = battle([ally, target, near]);
    resolveAttack(state, ally.id, getWeapon(1), target.id, () => 0, { stage: arena(), scripted: kind === 'scripted' });
    expect(target.hp === 320).toBe(kind === 'miss');
    expect([target.aiActivationTurn, near.aiActivationTurn]).toEqual([12, 12]);
  });
});
