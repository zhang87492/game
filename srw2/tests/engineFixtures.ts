import { getStage } from '../src/data/catalog';
import type { BattleState, MapStyle, StageDef, UnitState } from '../src/types/game';

/** Explicit fixtures keep expectations independent from engine constructors. */
export function unit(id: string, overrides: Partial<UnitState> = {}): UnitState {
  return {
    id, x: 2, y: 2, pilotId: 6, mechId: 126, side: 'ally', level: 1, exp: 0,
    hp: 320, sp: 40, domain: 1, hasMoved: false, hasActed: false,
    activeSpirits: [], aiActivationTurn: 0, carrierUnitId: null, originBeforeMove: null,
    ...overrides,
  };
}
export function battle(units: UnitState[] = [], stageId = 1): BattleState {
  return {
    stageId, turn: 1, phase: 'ally', units, selectedUnitId: null,
    completedImmediateEvents: [], completedAfterBoomEvents: [], recruitmentCompleted: false,
    campaign: { unlockedStageIds: [1], clearedStageIds: [], currentStageId: stageId, money: 0, pilotExp: {} },
    money: 0, destroyedAllies: [], presentationEvents: [], nextUnitSequence: 1000, eventDepth: 0,
  };
}
export function arena(style: MapStyle = 'A', width = 18, height = 12): StageDef {
  return {
    ...getStage(1), mapStyle: style, interiorWidth: width, interiorHeight: height,
    borderedWidth: width + 2, borderedHeight: height + 2,
    grid: Array.from({ length: width + 2 }, (_, x) => Array.from({ length: height + 2 }, (_, y) => x === 0 || y === 0 || x === width + 1 || y === height + 1 ? 0 : 1)),
    allySpawns: [], enemySpawns: [], preBattleTalks: [], roundEvents: {}, victoryEvents: [],
    immediateEvents: [], afterBoomEvents: {}, persuadeRule: null, victoryCondition: null,
  };
}
