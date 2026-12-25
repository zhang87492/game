import { describe, expect, it } from 'vitest';
import { getMech, getStage, getWeapon } from '../src/data/catalog';
import { buildBattleForecast, checkAndHandleVictory, createBattleStateForStage, createCampaignState, endAllyTurn,
  castSpirit, moveUnit, getEffectiveWeaponRange, importSaveFromJson, resolveAttack, type BattleState } from '../src/engine';
import { drills, newCycle, objectives, points, settle, upgrade, workshop } from '../src/engine/operations';
import { DEFAULT_GAME_SETTINGS, type Drill, type Sortie } from '../src/types/game';

function start(id: number, drill?: Drill) {
  const config: Sortie = { difficulty: 'hard', part: 'scope', ace: getStage(id).allySpawns[0].pilotId, drill };
  return createBattleStateForStage(id, createCampaignState(), () => 0.4, config);
}
function reload(battle: BattleState) {
  return importSaveFromJson(JSON.stringify({ version: 1, settings: DEFAULT_GAME_SETTINGS, campaign: battle.campaign, battle })).battle!;
}
describe('增强战役', () => {
  it.each(Array.from({length:26}, (_,i) => i+1))('第 %i 话开局及存档', id => {
    const battle = start(id);
    expect(battle.operation!.commander).toBeTruthy();
    expect(objectives(battle)).toHaveLength(3);
    expect(reload(battle).operation).toEqual(battle.operation);
  });
  it('预览与实际援攻一致', () => {
    const b = start(1);
    b.presentationEvents = [];
    const [a, partner] = b.units;
    const t = b.units.find(u => u.side === 'enemy')!;
    const mech = getMech(a.mechId);
    const w = [mech.weapon1Id,mech.weapon2Id].map(getWeapon).find(w => w.kind === 'attack' && w.power[t.domain] > 0)!;
    Object.assign(a, {x:3,y:3});
    Object.assign(partner, {x:3,y:4});
    Object.assign(t,{x:getEffectiveWeaponRange(w) > 1 ? 5 : 4,y:3});
    const prediction = buildBattleForecast(getStage(1), b.units, a,w,t,b);
    expect(prediction.tags.join()).toContain('援攻');
    resolveAttack(b,a.id,w,t.id,()=>0);
    expect(b.presentationEvents[0]).toMatchObject({type:'combatStrike', damage:prediction.damage,hit:true});
    expect(b.operation!.linked).toBeGreaterThan(0);
  });
  it('评级补差及研发预算', () => {
    const b = start(1);
    const w = b.campaign.workshop!;
    expect(upgrade(w,'armor')).toBe(true);
    expect(upgrade(w,'armor')).toBe(false);
    settle(b);
    expect(points(w)).toBe(4);
    b.operation!.linked = 3;
    settle(b);
    expect(b.operation!.bonus).toBe(1);
    settle(b);
    expect(b.operation!.bonus).toBe(0);
    w.weapons = 5;
    expect(()=>reload(b)).toThrow();
  });
  it('下一周目保留工坊并重置经验', () => {
    const c = createCampaignState(); c.workshop = workshop();
    expect(()=>newCycle(c)).toThrow();
    c.clearedStageIds = Array.from({length:26},(_,i)=>i+1);
    c.money = 101;
    expect(newCycle(c)).toMatchObject({ money:50, pilotExp:{}, workshop:{cycle:2}, unlockedStageIds:[1] });
  });
  it.each(Object.keys(drills) as Drill[])('演习 %s 不改写主线', drill => {
    const b = start(drills[drill].stage, drill);
    const before = structuredClone(b.campaign);
    b.presentationEvents = [];
    endAllyTurn(b,()=>0.6);
    expect(reload(b).campaign).toEqual(before);
    expect(b.phase).toBe('ally');
    if (drill === 'hunt') b.units = b.units.filter(u=>u.id !== b.operation!.commander);
    if (drill === 'hold') b.turn = 6;
    if (drill === 'escort') b.units.find(u=>u.pilotId===54)!.x=27;
    expect(checkAndHandleVictory(b)).toBe(true);
    expect(reload(b).campaign.clearedStageIds).toEqual([]);
    expect(b.campaign.money).toBe(0);
  });
  it('驻守母舰不能移动或传真，失败不消耗 SP', () => {
    const b = start(1, 'hold');
    const ship = b.units.find(u=>u.pilotId===54)!;
    const caster = b.units[0]; caster.sp = 200;
    expect(()=>moveUnit(b,ship.id,{x:15,y:20})).toThrow('守卫');
    expect(()=>castSpirit(b,caster.id,12,{unitId:ship.id, position:{x:15,y:20}})).toThrow('Teleport');
    expect(caster.sp).toBe(200);
  });
  it('隐藏零件需演习 S 级解锁', () => {
    const b = start(1, 'hold');
    const config: Sortie = {difficulty:'normal',part:'breaker',ace:6};
    expect(()=>createBattleStateForStage(1,createCampaignState(),()=>0,config)).toThrow('演习');
    b.operation!.linked=3;
    b.turn=6;
    checkAndHandleVictory(b);
    expect(reload(createBattleStateForStage(1,b.campaign,()=>0,config)).operation?.part).toBe('breaker');
  });
  it('护送超时失败', () => {
    const b = start(2,'escort');
    b.turn=9;
    expect(checkAndHandleVictory(b)).toBe(false);
    expect(b.phase).toBe('defeat');
  });
});
