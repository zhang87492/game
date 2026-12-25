/** Public deterministic engine seams; no rendering or browser initialization. */
export * from './stats';
export * from './pathfinding';
export * from './combat';
export * from './spirit';
export * from './transform';
export { anchored, isCarrierUnit, boardCarrier, getLaunchablePassengers, beginPassengerLaunch, moveUnit, cancelMove, waitUnit, applyTurnStartRecovery } from './carrier';
export * from './ai';
export * from './events';
export { createBattleStateForStage, endAllyTurn, runEnemyTurn, findNextActiveAlly, drainPresentationEvents } from './battleEngine';
export * from './saveStore';
export { spawnUnit } from './spawn';
export type { BattleState, CampaignState, UnitState, EnginePresentationEvent, GridPosition, SaveData, GameSettings } from '../types/game';
