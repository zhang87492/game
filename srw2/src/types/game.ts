export type LocaleMode = 'official' | 'classic';
export type ThemeMode = 'dark' | 'light';
export type MapStyle = 'A' | 'B' | 'C' | 'D';
/** Tuple indices throughout the catalog: air, land, sea. */
export type UnitDomain = 0 | 1 | 2;
export type DomainValues = [air: number, land: number, sea: number];
export type SpiritId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18;

export interface NamedDef { id: number; classicName: string; officialName: string }
export interface SpiritDef extends NamedDef { id: SpiritId; spCost: number; description: string }
export interface TerrainTileInfo {
  style: MapStyle;
  kind: number;
  name: string;
  movementCosts: DomainValues;
  hitModifier: number;
  isSupply: boolean;
  isImpassableWall: boolean;
}
export interface WeaponDef extends NamedDef {
  /** Original byte, including special range codes 230, 231 and 241. */
  range: number;
  accuracy: number;
  isRanged: boolean;
  power: DomainValues;
  kind: 'attack' | 'map' | 'repair';
}
/** Original growth codes, preserved verbatim rather than converted to increments. */
export interface StatGrowth { speed: number; attack: number; defense: number; hp: number }
export interface MechDef extends NamedDef {
  typeFlags: number;
  skillFlags: number;
  domain: UnitDomain;
  iconId: number;
  portraitImgId: number;
  /** Existing paths relative to public/assets/img; null selects undefined.png. */
  assets: { allySprite: string | null; enemySprite: string | null; portrait: string | null };
  movement: number;
  speed: number;
  attack: number;
  defense: number;
  rewardMoney: number;
  rewardExp: number;
  maxHp: number;
  growth: StatGrowth;
  weapon1Id: number;
  weapon2Id: number;
}
export interface PilotDef extends NamedDef {
  initialSp: number;
  spGrowth: number;
  spiritIds: SpiritId[];
  bonuses: { movement: number; attack: number; defense: number; speed: number; hp: number };
  musicId: number;
}
/** Spawn coordinates are bordered, one-based interior coordinates. */
export interface AllySpawn { x: number; y: number; pilotId: number; mechId: number; initialExp?: number }
export interface EnemySpawn { x: number; y: number; pilotId: number; mechId: number; level: number; aiActivationTurn: number }
export interface TalkLine { pilotId: number; classicText: string }
export type ConditionCheck =
  | { type: 'HasPeople'; peopleId: number }
  | { type: 'hpLessThan'; peopleId: number; hpTarget: number }
  | { type: 'hpLessThanMax'; peopleId: number }
  | { type: 'AllRobotsPositionYMore'; value: number }
  | { type: 'RobotBoom'; peopleId: number };
export type StageEvent =
  | { type: 'talks'; lines: TalkLine[] }
  | { type: 'addEnemys'; spawns: EnemySpawn[]; music?: string | number }
  | { type: 'addRobots'; spawns: AllySpawn[] }
  | { type: 'checkAndTalk'; check: ConditionCheck; talksTrue: TalkLine[]; talksFalse: TalkLine[] }
  | { type: 'moveRobot'; peopleId: number; x?: number; y?: number; targetPeopleId?: number; offsetX?: number; offsetY?: number }
  | { type: 'attackRobot'; peopleId: number; weaponSlot: 1 | 2; targetPeopleId: number | null }
  | { type: 'removeRobot'; peopleId: number }
  | { type: 'playMusic'; musicId: string | number };
export interface ImmediateEventRule { check: ConditionCheck; events: StageEvent[] }
export interface PersuadeRule {
  recruiterToTarget: Record<number, number>;
  check?: ConditionCheck;
  talksSuccess: TalkLine[];
  talksFail?: TalkLine[];
  joinedMechId: number;
  joinedExp: number;
}
export interface StageDef {
  id: number;
  classicTitle: string;
  officialTitle: string;
  mapStyle: MapStyle;
  interiorWidth: number;
  interiorHeight: number;
  borderedWidth: number;
  borderedHeight: number;
  /** Column-major grid[x][y], including an impassable zero-kind border. */
  grid: number[][];
  allySpawns: AllySpawn[];
  enemySpawns: EnemySpawn[];
  preBattleTalks: TalkLine[];
  roundEvents: Record<number, StageEvent[]>;
  victoryEvents: StageEvent[];
  immediateEvents: ImmediateEventRule[];
  afterBoomEvents: Record<number, StageEvent[]>;
  persuadeRule: PersuadeRule | null;
  /** null means defeat every enemy. */
  victoryCondition: ConditionCheck | null;
}
export interface GameSettings {
  localeMode: LocaleMode;
  unlockAllStages: boolean;
  battleSpeed: 1 | 2;
  soundEnabled: boolean;
  theme: ThemeMode;
}
export const DEFAULT_GAME_SETTINGS: Readonly<GameSettings> = Object.freeze({
  localeMode: 'official', unlockAllStages: false, battleSpeed: 1, soundEnabled: true, theme: 'dark',
});
export interface GridPosition { x: number; y: number }
export type UnitSide = 'ally' | 'enemy';
export interface UnitState extends GridPosition {
  booster?: boolean;
  id: string;
  pilotId: number;
  mechId: number;
  side: UnitSide;
  level: number;
  exp: number;
  hp: number;
  sp: number;
  domain: UnitDomain;
  hasMoved: boolean;
  hasActed: boolean;
  activeSpirits: SpiritId[];
  aiActivationTurn: number;
  carrierUnitId: string | null;
  originBeforeMove: (GridPosition & { launchedFromCarrierId?: string | null }) | null;
  getterPilotSp?: Record<number, number>;
}
export type BattlePhase = 'preBattle' | 'ally' | 'enemy' | 'event' | 'victory' | 'defeat';
export type Difficulty = 'classic' | 'normal' | 'hard' | 'expert';
export type Drill = 'hold' | 'escort' | 'hunt';
export type Part = 'booster' | 'scope' | 'shield' | 'reactor' | 'breaker';
export interface Workshop {
  weapons: number;
  armor: number;
  training: number;
  records: Record<string, number>;
  cycle: number;
}
export interface Sortie {
  difficulty: Difficulty;
  drill?: Drill;
  part: Part;
  ace: number;
}
export interface Operation extends Sortie {
  commander: string;
  linked: number;
  kills: number;
  counters: number;
  pilots: number[];
  bonus?: number;
  grade?: number;
}
export interface BattleState {
  operation?: Operation;
  stageId: number;
  turn: number;
  phase: BattlePhase;
  units: UnitState[];
  selectedUnitId: string | null;
  completedImmediateEvents: number[];
  completedAfterBoomEvents: number[];
  recruitmentCompleted: boolean;
  campaign: CampaignState;
  money: number;
  destroyedAllies: UnitState[];
  presentationEvents: EnginePresentationEvent[];
  nextUnitSequence: number;
  /** Nested scripted batches defer victory until reinforcements have spawned. */
  eventDepth: number;
}
export interface CampaignState {
  workshop?: Workshop;
  unlockedStageIds: number[]; clearedStageIds: number[]; currentStageId: number; money: number;
  pilotExp: Record<number, number>;
}
export interface SaveData { version: 1; settings: GameSettings; campaign: CampaignState; battle: BattleState | null }

/** Values are snapshots, never live references to mutable battle units. */
export type EnginePresentationEvent =
  | { type: 'dialogue'; lines: TalkLine[] }
  | { type: 'unitSpawn'; unit: UnitState }
  | { type: 'unitMove'; unitId: string; path: GridPosition[]; teleport?: boolean }
  | { type: 'combatStrike'; attackerId: string; defenderId: string; weaponId: number; hit: boolean; damage: number; remainingHp: number; counter: boolean }
  | { type: 'mapWeapon'; unitId: string; weaponId: number; targetIds: string[] }
  | { type: 'hpChange'; unitId: string; amount: number; remainingHp: number }
  | { type: 'destruction'; unitId: string; position: GridPosition }
  | { type: 'unitRemove'; unitId: string }
  | { type: 'music'; musicId: string | number }
  | { type: 'levelUp'; unitId: string; fromLevel: number; toLevel: number; maxHp: number; maxSp: number; attack: number; defense: number; speed: number }
  | { type: 'reward'; unitId: string; exp: number; money: number }
  | { type: 'spirit'; unitId: string; spiritId: SpiritId; spCost: number }
  | { type: 'transform'; unitId: string; mechId: number; pilotId: number }
  | { type: 'board'; unitId: string; carrierId: string }
  | { type: 'launch'; unitId: string; carrierId: string }
  | { type: 'stageClear'; stageId: number; money: number }
  | { type: 'defeat'; stageId: number };

/** Generated source contracts keep all raw columns out of the engine. */
export type MechTableDef = Omit<MechDef, 'officialName'>;
export type PilotTableDef = Omit<PilotDef, 'officialName'>;
export type WeaponTableDef = Omit<WeaponDef, 'officialName'>;
export type StageTableDef = Omit<StageDef, 'officialTitle'>;
export interface TerrainTableDef { names: string[]; movementCosts: [number[], number[], number[]] }
