import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourceDir = path.join(root, 'raw_ref', 'srw2js_data');
const outputDir = path.join(root, 'src', 'data', 'generated');
const context = vm.createContext(Object.create(null), {
  codeGeneration: { strings: false, wasm: false },
});

async function evaluate(relativePath) {
  const filename = path.join(sourceDir, relativePath);
  const source = await readFile(filename, 'utf8');
  // Run as a classic script: the reference uses legacy numeric literals and var globals.
  vm.runInContext(source, context, { filename, timeout: 1000 });
}

function integer(value, label) {
  const result = Number(value);
  if (value === null || value === undefined || !Number.isSafeInteger(result)) {
    throw new Error(`Expected integer ${label}; received ${String(value)}`);
  }
  return result;
}

function talks(rows = []) {
  return rows.map(([pilotId, classicText]) => ({
    pilotId: integer(pilotId, 'talk pilot'), classicText: String(classicText),
  }));
}

function allySpawn(row) {
  return {
    x: integer(row[0], 'ally x') + 1,
    y: integer(row[1], 'ally y') + 1,
    pilotId: integer(row[2], 'ally pilot'),
    mechId: integer(row[3], 'ally mech'),
    ...(row[4] === undefined ? {} : { initialExp: integer(row[4], 'ally exp') }),
  };
}

function enemySpawn(row) {
  return {
    x: integer(row[0], 'enemy x') + 1,
    y: integer(row[1], 'enemy y') + 1,
    pilotId: integer(row[2], 'enemy pilot'),
    mechId: integer(row[3], 'enemy mech'),
    level: integer(row[4], 'enemy level') + 1,
    aiActivationTurn: integer(row[5], 'enemy activation turn'),
  };
}

function condition(raw) {
  switch (raw.type) {
    case 'HasPeople': return { type: raw.type, peopleId: integer(raw.people, 'condition pilot') };
    case 'hpLessThan': return {
      type: raw.type, peopleId: integer(raw.peopleId, 'condition pilot'),
      hpTarget: integer(raw.hpTarget, 'condition HP'),
    };
    case 'hpLessThanMax':
    case 'RobotBoom': return { type: raw.type, peopleId: integer(raw.peopleId, 'condition pilot') };
    // This is already a bordered coordinate in the source, unlike spawn tuples.
    case 'AllRobotsPositionYMore': return { type: raw.type, value: integer(raw.value, 'condition y') };
    default: throw new Error(`Unsupported condition: ${raw.type}`);
  }
}

function events(rows = []) {
  return rows.map(({ type, data, music }) => {
    switch (type) {
      case 'talks': return { type, lines: talks(data) };
      case 'addEnemys': return {
        type, spawns: data.map(enemySpawn), ...(music === undefined ? {} : { music }),
      };
      case 'addRobots': return { type, spawns: data.map(allySpawn) };
      case 'checkAndTalk': return {
        type, check: condition(data), talksTrue: talks(data.talks1), talksFalse: talks(data.talks2),
      };
      case 'moveRobot': return {
        type, peopleId: integer(data.people, 'moving pilot'),
        // Explicit movement destinations are already bordered coordinates: DO NOT add 1.
        ...(data.x === undefined ? {} : { x: integer(data.x, 'move x') }),
        ...(data.y === undefined ? {} : { y: integer(data.y, 'move y') }),
        ...(data.targetPeople === undefined ? {} : { targetPeopleId: integer(data.targetPeople, 'move target') }),
        ...(data.targetPeopleX === undefined ? {} : { offsetX: integer(data.targetPeopleX, 'move offset x') }),
        ...(data.targetPeopleY === undefined ? {} : { offsetY: integer(data.targetPeopleY, 'move offset y') }),
      };
      case 'attackRobot': {
        const weaponSlot = integer(data.weapon, 'weapon slot');
        if (weaponSlot !== 1 && weaponSlot !== 2) throw new Error(`Invalid weapon slot ${weaponSlot}`);
        return {
          type, peopleId: integer(data.people, 'attacking pilot'), weaponSlot,
          targetPeopleId: data.targetPeople === null ? null : integer(data.targetPeople, 'attack target'),
        };
      }
      case 'removeRobot': return { type, peopleId: integer(data.people, 'removed pilot') };
      case 'playMusic': return { type, musicId: data.musicid };
      default: throw new Error(`Unsupported event: ${type}`);
    }
  });
}

function numericEntries(record = {}) {
  return Object.entries(record).filter(([key]) => /^\d+$/.test(key));
}

function persuade(raw) {
  if (!raw) return null;
  return {
    recruiterToTarget: Object.fromEntries(numericEntries(raw).map(([id, target]) => [
      integer(id, 'recruiter'), integer(target, 'recruitment target'),
    ])),
    ...(raw.check ? { check: condition(raw.check) } : {}),
    talksSuccess: talks(raw.talks),
    ...(raw.talks2 === undefined ? {} : { talksFail: talks(raw.talks2) }),
    joinedMechId: integer(raw.robot.id, 'joined mech'),
    joinedExp: integer(raw.robot.exp, 'joined exp'),
  };
}

function stage(raw, id) {
  const interiorHeight = raw.map.length;
  const interiorWidth = raw.map[0]?.length;
  if (!interiorHeight || !interiorWidth || raw.map.some(row => row.length !== interiorWidth)) {
    throw new Error(`Stage ${id} must have a nonempty rectangular map`);
  }
  const borderedWidth = interiorWidth + 2;
  const borderedHeight = interiorHeight + 2;
  const grid = Array.from({ length: borderedWidth }, () => Array(borderedHeight).fill(0));
  raw.map.forEach((row, y0) => row.forEach((kind, x0) => {
    grid[x0 + 1][y0 + 1] = integer(kind, `stage ${id} terrain`);
  }));
  const mapStyle = raw.mapStyle ?? 'A';
  if (!['A', 'B', 'C', 'D'].includes(mapStyle)) throw new Error(`Invalid map style ${mapStyle}`);
  return {
    id, classicTitle: raw.title, mapStyle,
    interiorWidth, interiorHeight, borderedWidth, borderedHeight, grid,
    allySpawns: (raw.robot_init ?? []).map(allySpawn),
    enemySpawns: (raw.enemy_init ?? []).map(enemySpawn),
    preBattleTalks: talks(raw.talk_map),
    roundEvents: Object.fromEntries(numericEntries(raw.round_event).map(([turn, list]) => [turn, events(list)])),
    victoryEvents: events(raw.round_event?.success),
    immediateEvents: (raw.immediateEvent ?? []).map(rule => ({ check: condition(rule.check), events: events(rule.events) })),
    afterBoomEvents: Object.fromEntries(numericEntries(raw.afterboom_event).map(([pilot, list]) => [pilot, events(list)])),
    persuadeRule: persuade(raw.quanxiang),
    victoryCondition: raw.successCondition?.check ? condition(raw.successCondition.check) : null,
  };
}

async function emit(filename, imports, declarations) {
  const header = '// Generated by scripts/generateRawData.mjs. Do not edit by hand.\n';
  const body = declarations.map(([name, type, value]) =>
    `export const ${name}: ${type} = ${JSON.stringify(value, null, 2)};\n`).join('\n');
  await writeFile(path.join(outputDir, filename), `${header}${imports}\n\n${body}`, 'utf8');
}

for (const filename of ['map.js', 'people.js', 'robots.js', 'weapon.js']) await evaluate(filename);
// robots.js itself cumulatively sums this table exactly once during evaluation.
const experienceThresholds = Array.from(context.g_robot_exp_table);
for (let id = 1; id <= 26; id += 1) await evaluate(`stage/${id}.js`);
const stages = Array.from({ length: 26 }, (_, index) => stage(context.g_stages[index + 1], index + 1));

const imageRoot = path.join(root, 'public', 'assets', 'img');
if (!existsSync(path.join(imageRoot, 'undefined.png'))) throw new Error('Missing fallback img/undefined.png');
function existingImage(...candidates) {
  return candidates.find(candidate => existsSync(path.join(imageRoot, candidate))) ?? null;
}
const mechs = Array.from(context.g_robot_data, row => {
  const id = integer(row[0], 'mech ID');
  const iconId = integer(row[20], 'icon ID');
  const portraitImgId = integer(context.g_robot_img_map_data[id], 'portrait ID');
  const ally = `robots/1/${iconId}.png`;
  const enemy = `robots/1enemy/${iconId}.png`;
  const domain = row[3] & 3;
  if (domain > 2) throw new Error(`Invalid domain on mech ${id}`);
  return {
    id, classicName: row[1], typeFlags: row[3], skillFlags: row[4], domain,
    iconId, portraitImgId,
    assets: {
      allySprite: existingImage(ally, enemy), enemySprite: existingImage(enemy, ally),
      portrait: existingImage(`robotImg/${portraitImgId}.png`),
    },
    movement: row[6], speed: row[7], attack: row[8], defense: row[9],
    rewardMoney: row[10], rewardExp: row[13], maxHp: row[19],
    // Preserve source growth codes; the engine can interpret these without loss.
    growth: { speed: row[15], attack: row[16], defense: row[17], hp: row[18] },
    weapon1Id: row[24], weapon2Id: row[25],
  };
});
const pilots = Array.from(context.g_people_data, row => ({
  id: row[0], classicName: row[1], initialSp: row[2], spGrowth: row[3],
  spiritIds: Array.from({ length: 19 }, (_, id) => id).filter(id => row[id + 4] !== 0),
  bonuses: { movement: row[23], attack: row[24], defense: row[25], speed: row[26], hp: row[27] },
  musicId: row[28],
}));
const weapons = Array.from(context.g_weapon_data, row => ({
  id: row[0], classicName: row[1], range: row[3], accuracy: row[4], isRanged: row[5] !== 0,
  power: [row[6], row[7], row[8]], kind: row[3] === 241 ? 'repair' : [230, 231].includes(row[3]) || row[0] === 66 ? 'map' : 'attack',
}));
const spirits = Array.from(context.g_spirit_name, (name, id) => ({
  id, classicName: name, officialName: name, spCost: context.g_spirit_consume_table[id],
  description: `${name}（消耗 ${context.g_spirit_consume_table[id]} SP）`,
}));
const terrain = Object.fromEntries(['A', 'B', 'C', 'D'].map(style => [style, {
  names: context.g_map_data_typename[style], movementCosts: context.g_map_data_moveConsumeTable[style],
}]));
const pilotAvatarIds = Object.fromEntries(pilots.map(({ id }) => [id,
  existingImage(`people/${id}.png`) === null ? null : id,
]));
if (mechs.length !== 181 || pilots.length !== 89 || weapons.length !== 189) throw new Error('Unexpected source table sizes');
await mkdir(outputDir, { recursive: true });
await emit('rawTables.ts',
  "import type { MechTableDef, PilotTableDef, WeaponTableDef, SpiritDef, MapStyle, TerrainTableDef } from '../../types/game';", [
    ['rawMechs', 'MechTableDef[]', mechs], ['rawPilots', 'PilotTableDef[]', pilots],
    ['rawWeapons', 'WeaponTableDef[]', weapons], ['rawSpirits', 'SpiritDef[]', spirits],
    ['rawTerrain', 'Record<MapStyle, TerrainTableDef>', terrain],
    ['experienceThresholds', 'number[]', experienceThresholds],
    ['terrainHitModifiers', 'number[]', context.g_typeRadioTable],
    ['pilotAvatarIds', 'Record<number, number | null>', pilotAvatarIds],
  ]);
await emit('rawStages.ts', "import type { StageTableDef } from '../../types/game';", [
  ['rawStages', 'StageTableDef[]', stages],
]);
