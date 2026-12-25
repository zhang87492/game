import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  getAllStages, getAllSpirits, getDisplayName, getExpThresholdForNextLevel,
  getMech, getMechAssetPaths, getPilot, getPilotAvatarPath, getSpirit,
  getStage, getTerrainInfo, getWeapon,
} from '../src/data/catalog';
import {
  officialMechNames, officialPilotNames, officialStageTitles, officialWeaponNames, translateDialogue,
} from '../src/data/names';
import { DEFAULT_GAME_SETTINGS } from '../src/types/game';
import type { ConditionCheck, StageDef, StageEvent, TalkLine } from '../src/types/game';

type SpawnTuple = [number, number, number, number, number?, (string | number)?];
interface SourceStage {
  title: string;
  map: number[][];
  robot_init?: SpawnTuple[];
  enemy_init?: SpawnTuple[];
  round_event?: Record<string, SourceEvent[]>;
  immediateEvent?: { events: SourceEvent[] }[];
  afterboom_event?: Record<string, SourceEvent[]>;
}
interface SourceEvent { type: string; data: unknown }

// Independent source oracle catches whole-map transposition and level-table regressions.
const reference = { g_stages: {} as Record<number, SourceStage>, g_robot_exp_table: [] as number[] };
const context = vm.createContext(reference);
function evaluateReference(relativePath: string): void {
  const url = new URL(`../raw_ref/srw2js_data/${relativePath}`, import.meta.url);
  vm.runInContext(readFileSync(url, 'utf8'), context, { filename: fileURLToPath(url), timeout: 1000 });
}
evaluateReference('robots.js');
for (let id = 1; id <= 26; id += 1) evaluateReference(`stage/${id}.js`);

function allEvents(stage: StageDef): StageEvent[] {
  return [
    ...Object.values(stage.roundEvents).flat(), ...stage.victoryEvents,
    ...stage.immediateEvents.flatMap(rule => rule.events), ...Object.values(stage.afterBoomEvents).flat(),
  ];
}

function sourceEvents(stage: SourceStage): SourceEvent[] {
  return [
    ...Object.values(stage.round_event ?? {}).flat(),
    ...(stage.immediateEvent ?? []).flatMap(rule => rule.events),
    ...Object.values(stage.afterboom_event ?? {}).flat(),
  ];
}

function isSpawnRows(value: unknown): value is SpawnTuple[] {
  return Array.isArray(value) && value.every(row => Array.isArray(row) && row.length >= 4);
}

function assertInterior(stage: StageDef, position: { x: number; y: number }): void {
  const label = `Stage ${stage.id} position (${position.x}, ${position.y})`;
  expect(Number.isInteger(position.x), label).toBe(true);
  expect(Number.isInteger(position.y), label).toBe(true);
  expect(position.x, label).toBeGreaterThanOrEqual(1);
  expect(position.x, label).toBeLessThanOrEqual(stage.interiorWidth);
  expect(position.y, label).toBeGreaterThanOrEqual(1);
  expect(position.y, label).toBeLessThanOrEqual(stage.interiorHeight);
  expect(stage.grid[position.x][position.y], label).not.toBe(0);
}

function assertTalks(lines: TalkLine[]): void {
  for (const line of lines) {
    expect(getPilot(line.pilotId).id).toBe(line.pilotId);
    expect(typeof line.classicText).toBe('string');
  }
}

function assertCondition(check: ConditionCheck): void {
  if (check.type === 'AllRobotsPositionYMore') expect(Number.isInteger(check.value)).toBe(true);
  else expect(getPilot(check.peopleId).id).toBe(check.peopleId);
}

describe('Seam 1: bordered column-major stage data', () => {
  it('loads exactly the 26 campaign stages in order', () => {
    expect(getAllStages().map(stage => stage.id)).toEqual(Array.from({ length: 26 }, (_, i) => i + 1));
    for (const stage of getAllStages()) expect(getStage(stage.id)).toBe(stage);
  });

  it('preserves the Stage 1 dimensions and the supply station at (11, 13)', () => {
    const stage = getStage(1);
    expect(stage).toMatchObject({ interiorWidth: 16, interiorHeight: 20, borderedWidth: 18, borderedHeight: 22 });
    expect(reference.g_stages[1].map[12][10]).toBe(10);
    expect(stage.grid[11][13]).toBe(10);
    expect(getTerrainInfo(stage.mapStyle, stage.grid[11][13])).toMatchObject({ kind: 10, isSupply: true });
  });

  for (let id = 1; id <= 26; id += 1) {
    it(`matches every source tile and spawn in stage ${id}`, () => {
      const stage = getStage(id);
      const raw = reference.g_stages[id];
      expect(stage.classicTitle).toBe(raw.title);
      expect(stage.interiorWidth).toBe(raw.map[0].length);
      expect(stage.interiorHeight).toBe(raw.map.length);
      expect(stage.borderedWidth).toBe(stage.interiorWidth + 2);
      expect(stage.borderedHeight).toBe(stage.interiorHeight + 2);
      expect(stage.grid).toHaveLength(stage.borderedWidth);
      for (let x = 0; x < stage.borderedWidth; x += 1) {
        expect(stage.grid[x]).toHaveLength(stage.borderedHeight);
        for (let y = 0; y < stage.borderedHeight; y += 1) {
          if (x === 0 || y === 0 || x === stage.borderedWidth - 1 || y === stage.borderedHeight - 1) {
            expect(stage.grid[x][y]).toBe(0);
            expect(getTerrainInfo(stage.mapStyle, stage.grid[x][y])).toMatchObject({
              movementCosts: [9999, 9999, 9999], isImpassableWall: true,
            });
          } else expect(stage.grid[x][y]).toBe(raw.map[y - 1][x - 1]);
        }
      }
      expect(stage.allySpawns).toEqual((raw.robot_init ?? []).map(row => ({
        x: row[0] + 1, y: row[1] + 1, pilotId: row[2], mechId: row[3],
        ...(row[4] === undefined ? {} : { initialExp: row[4] }),
      })));
      expect(stage.enemySpawns).toEqual((raw.enemy_init ?? []).map(row => ({
        x: row[0] + 1, y: row[1] + 1, pilotId: row[2], mechId: row[3],
        level: Number(row[4]) + 1, aiActivationTurn: Number(row[5]),
      })));
      for (const spawn of [...stage.allySpawns, ...stage.enemySpawns]) assertInterior(stage, spawn);
      for (const event of allEvents(stage)) {
        if (event.type === 'addRobots' || event.type === 'addEnemys') {
          for (const spawn of event.spawns) assertInterior(stage, spawn);
        } else if (event.type === 'moveRobot' && event.x !== undefined && event.y !== undefined) {
          assertInterior(stage, { x: event.x, y: event.y });
        }
      }
      const reinforcements = allEvents(stage).filter(event => event.type === 'addRobots' || event.type === 'addEnemys');
      const rawReinforcements = sourceEvents(raw).filter(event => event.type === 'addRobots' || event.type === 'addEnemys');
      expect(reinforcements).toHaveLength(rawReinforcements.length);
      rawReinforcements.forEach((event, index) => {
        if (!isSpawnRows(event.data)) throw new Error(`Malformed source reinforcement in stage ${id}`);
        const normalized = reinforcements[index];
        expect(normalized.type).toBe(event.type);
        expect(normalized.spawns).toEqual(event.data.map(row => event.type === 'addRobots' ? {
          x: row[0] + 1, y: row[1] + 1, pilotId: row[2], mechId: row[3],
          ...(row[4] === undefined ? {} : { initialExp: row[4] }),
        } : {
          x: row[0] + 1, y: row[1] + 1, pilotId: row[2], mechId: row[3],
          level: Number(row[4]) + 1, aiActivationTurn: Number(row[5]),
        }));
      });
    });
  }

  it('keeps movement destinations and Stage 21 escape coordinates already bordered', () => {
    expect(getStage(21)).toMatchObject({
      interiorWidth: 32, interiorHeight: 32,
      victoryCondition: { type: 'AllRobotsPositionYMore', value: 28 },
    });
    expect(allEvents(getStage(6))).toContainEqual({ type: 'moveRobot', peopleId: 20, x: 6, y: 4 });
    expect(allEvents(getStage(8))).toContainEqual({
      type: 'moveRobot', peopleId: 18, targetPeopleId: 33, offsetX: 0, offsetY: -1,
    });
    expect(allEvents(getStage(6))).toContainEqual({ type: 'attackRobot', peopleId: 20, weaponSlot: 2, targetPeopleId: null });
  });

  it('preserves persuasion, immediate, after-boom, and victory branches', () => {
    expect(getStage(3).persuadeRule).toMatchObject({ recruiterToTarget: { 6: 43 }, joinedMechId: 60, joinedExp: 1800 });
    expect(getStage(6).persuadeRule).toMatchObject({
      recruiterToTarget: { 8: 44, 9: 44, 10: 44 }, check: { type: 'hpLessThan', peopleId: 44, hpTarget: 200 },
    });
    expect(getStage(6).persuadeRule?.talksFail?.length).toBeGreaterThan(0);
    expect(getStage(17).persuadeRule).toMatchObject({ recruiterToTarget: { 12: 27 }, joinedMechId: 65 });
    expect(getStage(8).immediateEvents[0].check).toEqual({ type: 'hpLessThanMax', peopleId: 33 });
    expect(getStage(24).immediateEvents[0].check).toEqual({ type: 'RobotBoom', peopleId: 88 });
    expect(allEvents(getStage(24))).toContainEqual(expect.objectContaining({ type: 'addEnemys', music: 'NoMusic' }));
    expect(getStage(4).afterBoomEvents[48].length).toBeGreaterThan(0);
    expect(getStage(1).victoryCondition).toBeNull();
    expect(getStage(1).preBattleTalks[1]).toEqual({
      pilotId: 54, classicText: '要解救基地里的卡姆和刚达z，有什么问题吗？',
    });
    expect(new Set(getAllStages().flatMap(allEvents).map(event => event.type))).toEqual(new Set([
      'talks', 'addEnemys', 'addRobots', 'checkAndTalk', 'moveRobot', 'attackRobot', 'removeRobot', 'playMusic',
    ]));
  });
});

describe('Seam 1: references and experience thresholds', () => {
  it('resolves every stage reference, including event targets, speakers and recruitment', () => {
    for (const stage of getAllStages()) {
      assertTalks(stage.preBattleTalks);
      for (const spawn of [...stage.allySpawns, ...stage.enemySpawns]) {
        expect(getMech(spawn.mechId).id).toBe(spawn.mechId);
        expect(getPilot(spawn.pilotId).id).toBe(spawn.pilotId);
      }
      for (const event of allEvents(stage)) {
        switch (event.type) {
          case 'addRobots': case 'addEnemys':
            for (const spawn of event.spawns) {
              expect(getMech(spawn.mechId).id).toBe(spawn.mechId);
              expect(getPilot(spawn.pilotId).id).toBe(spawn.pilotId);
            }
            break;
          case 'talks': assertTalks(event.lines); break;
          case 'checkAndTalk': assertCondition(event.check); assertTalks(event.talksTrue); assertTalks(event.talksFalse); break;
          case 'moveRobot':
            getPilot(event.peopleId);
            if (event.targetPeopleId !== undefined) getPilot(event.targetPeopleId);
            break;
          case 'attackRobot':
            getPilot(event.peopleId);
            if (event.targetPeopleId !== null) getPilot(event.targetPeopleId);
            expect([1, 2]).toContain(event.weaponSlot);
            break;
          case 'removeRobot': getPilot(event.peopleId); break;
          case 'playMusic': expect(['string', 'number']).toContain(typeof event.musicId); break;
        }
      }
      if (stage.victoryCondition) assertCondition(stage.victoryCondition);
      for (const rule of stage.immediateEvents) assertCondition(rule.check);
      for (const pilotId of Object.keys(stage.afterBoomEvents)) getPilot(Number(pilotId));
      const rule = stage.persuadeRule;
      if (rule) {
        getMech(rule.joinedMechId);
        expect(rule.joinedExp).toBeGreaterThanOrEqual(0);
        for (const [recruiter, target] of Object.entries(rule.recruiterToTarget)) {
          getPilot(Number(recruiter)); getPilot(target);
        }
        if (rule.check) assertCondition(rule.check);
        assertTalks(rule.talksSuccess); assertTalks(rule.talksFail ?? []);
      }
    }
  });

  it('resolves all 181 mech rows, 89 pilots, 189 weapons, and 19 spirits', () => {
    expect(officialMechNames).toHaveLength(181);
    expect(officialPilotNames).toHaveLength(89);
    expect(officialWeaponNames).toHaveLength(189);
    expect(officialStageTitles).toHaveLength(27);
    for (let id = 0; id <= 180; id += 1) {
      const mech = getMech(id);
      expect(getWeapon(mech.weapon1Id).id).toBe(mech.weapon1Id);
      expect(getWeapon(mech.weapon2Id).id).toBe(mech.weapon2Id);
      expect(mech.officialName.trim()).not.toBe('');
    }
    for (let id = 0; id <= 88; id += 1) {
      const pilot = getPilot(id);
      expect(pilot.officialName.trim()).not.toBe('');
      for (const spiritId of pilot.spiritIds) expect(getSpirit(spiritId).id).toBe(spiritId);
    }
    for (let id = 0; id <= 188; id += 1) expect(getWeapon(id).officialName.trim()).not.toBe('');
    expect(getAllSpirits()).toHaveLength(19);
    for (const spirit of getAllSpirits()) expect(getSpirit(spirit.id)).toBe(spirit);
  });

  it('uses cumulative total EXP once and advances exactly at each threshold', () => {
    expect([1, 2, 3, 4].map(getExpThresholdForNextLevel)).toEqual([30, 80, 170, 310]);
    for (let level = 1; level < reference.g_robot_exp_table.length; level += 1) {
      const threshold = getExpThresholdForNextLevel(level);
      expect(threshold).toBe(reference.g_robot_exp_table[level]);
      let belowLevel = 1;
      let atLevel = 1;
      while (threshold - 1 >= reference.g_robot_exp_table[belowLevel]) belowLevel += 1;
      while (threshold >= reference.g_robot_exp_table[atLevel]) atLevel += 1;
      expect(belowLevel).toBe(level);
      expect(atLevel).toBe(level + 1);
    }
    expect(getExpThresholdForNextLevel(reference.g_robot_exp_table.length)).toBe(Infinity);
  });

  it('rejects unknown IDs and invalid levels rather than returning unrelated data', () => {
    for (const lookup of [getStage, getMech, getPilot, getWeapon]) {
      for (const id of [-1, 9999, 1.5, NaN]) expect(() => lookup(id)).toThrow(RangeError);
    }
    for (const level of [0, -1, 1.5, NaN, Infinity]) expect(() => getExpThresholdForNextLevel(level)).toThrow(RangeError);
  });

  it('preserves style-specific walls, air/land/sea costs, and hit multipliers', () => {
    expect(getTerrainInfo('A', 5)).toMatchObject({ movementCosts: [1, 4, 1], hitModifier: 0.9 });
    expect(getTerrainInfo('C', 8)).toMatchObject({ movementCosts: [999, 999, 999], isImpassableWall: true });
    expect(getTerrainInfo('D', 11).isImpassableWall).toBe(true);
    expect(getTerrainInfo('A', 11).isImpassableWall).toBe(false);
    expect(() => getTerrainInfo('A', 16)).toThrow(RangeError);
  });
});

describe('Seam 1: bilingual catalog', () => {
  it('defaults to official names without confusing classic homonyms', () => {
    expect(DEFAULT_GAME_SETTINGS).toMatchObject({ localeMode: 'official', unlockAllStages: false, theme: 'dark' });
    expect(getMech(126).officialName).toBe('高达');
    expect(getMech(129)).toMatchObject({ classicName: '阿马G', officialName: 'G装甲' });
    expect(getMech(140)).toMatchObject({ classicName: '刚达R', officialName: 'ν高达' });
    expect(getMech(9).officialName).toBe('精神力高达');
    expect(getMech(29).officialName).toBe('魔神Z');
    expect(getPilot(6).officialName).toBe('阿姆罗');
    expect(getPilot(20).officialName).toBe('安藤正树');
    expect(getStage(1).officialTitle).toBe('救出Z高达');
    expect(getStage(26).officialTitle).toBe('拂晓的决战');
    expect(getDisplayName(getMech(9))).toBe('精神力高达');
    expect(getDisplayName(getMech(9), 'classic')).toBe('刚达');
  });

  it('translates longest phrases in one pass and preserves classic dialogue verbatim', () => {
    const classic = '要解救基地里的卡姆和刚达z，有什么问题吗？';
    expect(translateDialogue(classic, 'official')).toBe('要解救基地里的卡缪和Z高达，有什么问题吗？');
    expect(translateDialogue(classic, 'classic')).toBe(classic);
    expect(translateDialogue('刚达zz、刚达ZZ、刚达Z、怀特、阿格马', 'official')).toBe('ZZ高达、ZZ高达、Z高达、白色基地、阿伽马');
    const ordinaryText = '龙卷风正在发展，金色的海面传来休息的消息。大介没有问题。';
    expect(translateDialogue(ordinaryText, 'official')).toBe(ordinaryText);
    expect(translateDialogue('', 'official')).toBe('');
  });
});

describe('Seam 1: supplied image assets', () => {
  function assetExists(relativePath: string): boolean {
    return existsSync(new URL(`../public/assets/${relativePath}`, import.meta.url));
  }

  it('returns existing assets for all mechs, including valid sprite ID zero and missing legacy IDs', () => {
    for (let id = 0; id <= 180; id += 1) {
      const mech = getMech(id);
      const allySource = `img/robots/1/${mech.iconId}.png`;
      const enemySource = `img/robots/1enemy/${mech.iconId}.png`;
      const expectedAlly = assetExists(allySource) ? allySource : assetExists(enemySource) ? enemySource : 'img/undefined.png';
      const expectedEnemy = assetExists(enemySource) ? enemySource : assetExists(allySource) ? allySource : 'img/undefined.png';
      const portraitSource = `img/robotImg/${mech.portraitImgId}.png`;
      const paths = getMechAssetPaths(id);
      expect(paths.allySprite.endsWith(`assets/${expectedAlly}`)).toBe(true);
      expect(paths.enemySprite.endsWith(`assets/${expectedEnemy}`)).toBe(true);
      expect(paths.portrait.endsWith(`assets/${assetExists(portraitSource) ? portraitSource : 'img/undefined.png'}`)).toBe(true);
      for (const url of Object.values(getMechAssetPaths(id))) {
        const assetRelativePath = url.slice(url.indexOf('assets/') + 'assets/'.length);
        expect(assetExists(assetRelativePath), `mech ${id}: ${url}`).toBe(true);
      }
    }
    expect(getMechAssetPaths(126).allySprite.endsWith('assets/img/robots/1/0.png')).toBe(true);
  });

  it('checks every pilot 0–88 and uses the explicit fallback for absent source avatars', () => {
    for (let id = 0; id <= 88; id += 1) {
      const avatarUrl = getPilotAvatarPath(id);
      const source = `img/people/${id}.png`;
      expect(avatarUrl.endsWith(`assets/${assetExists(source) ? source : 'img/undefined.png'}`)).toBe(true);
      const assetRelativePath = avatarUrl.slice(avatarUrl.indexOf('assets/') + 'assets/'.length);
      expect(assetExists(assetRelativePath), `pilot ${id}: ${avatarUrl}`).toBe(true);
    }
    expect(getPilotAvatarPath(19).endsWith('assets/img/undefined.png')).toBe(true);
  });
});
