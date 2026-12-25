import { drills, newCycle } from '../engine/operations';
import type { Difficulty, Drill, Sortie } from '../types/game';
import { missionName, modePanel, prepare, report } from './operationsView';
import { getDisplayName, getMech, getPilot, getSpirit, getStage, getWeapon } from '../data/catalog';
import {
  anchored, planEnemyAction, applyTransform, beginPassengerLaunch, boardCarrier, cancelMove, canCastSpirit,
  castSpirit, checkAndHandleVictory, computeReachableTiles, createBattleStateForStage, createCampaignState,
  createSaveStore, drainPresentationEvents, endAllyTurn, executePersuade, findMovePath, findNextActiveAlly,
  getAvailableTransforms, getLaunchablePassengers, getSelectableStageIds, getTerrainMovementCost,
  getUnitDerivedStats, getValidTargetsForWeapon, getWeaponRangeOverlay, isCarrierUnit, isOnMap, isPendingLaunch, isReservedMoveOrigin, moveUnit,
  resolveAttack, resolveMapWeapon, resolveRepair, runEnemyTurn, waitUnit,
} from '../engine';
import type { BattleState, CampaignState, GameSettings, GridPosition, SaveData, SpiritId, UnitState, WeaponDef } from '../types/game';
import { BattleDirector } from '../render/battleDirector';
import { MapRenderer, type MapHighlights } from '../render/mapRenderer';
import { SoundManager } from '../render/soundManager';
import { commandSheet } from './commandSheet';
import { DialogOverlay } from './dialogOverlay';
import { button, confirmAction, element, modal, notify } from './dom';
import { forecastModal, mapWeaponForecast } from './forecastModal';
import { bilingual, unitName, weaponRangeLabel } from './presentation';
import { saveSettingsModal } from './saveSettingsModal';
import { tacticalHud, terrainStrip, type InteractionMode } from './tacticalHud';
import { stageSelectView, titleView } from './titleView';
const cloneUnit = (unit: UnitState): UnitState => ({ ...unit, activeSpirits: [...unit.activeSpirits], originBeforeMove: unit.originBeforeMove ? { ...unit.originBeforeMove } : null, getterPilotSp: unit.getterPilotSp ? { ...unit.getterPilotSp } : undefined });
/** Sole owner of mutable engine state; views receive state and explicit action callbacks. */
export class AppController {
  private difficulty: Difficulty = 'normal';
  private store = createSaveStore();
  private settings: GameSettings = this.store.loadSettings();
  private campaign: CampaignState = createCampaignState();
  private battle: BattleState | null = null;
  private auto: SaveData | null = null;
  private sound = new SoundManager(this.settings);
  private director = new BattleDirector(() => this.settings, this.sound);
  private dialogue = new DialogOverlay(() => this.settings);
  private renderer: MapRenderer | null = null;
  private shell: HTMLElement | null = null;
  private hud: HTMLElement | null = null; private strip: HTMLElement | null = null; private sheet: HTMLElement | null = null;
  private mode: InteractionMode = 'idle'; private inspected: GridPosition | null = null;
  private weapon: WeaponDef | null = null; private spirit: SpiritId | null = null; private spiritTarget: UnitState | null = null;
  private busy = false; private skipPlayback = false; private skipCombat = false; private enemyPlayback = false;
  private screen: 'title' | 'stages' | 'battle' = 'title';
  constructor(private root: HTMLElement) {
    try { this.auto = this.store.loadAuto(); if (this.auto) { this.campaign = this.auto.campaign; this.difficulty = this.auto.battle?.operation?.difficulty ?? 'classic'; } } catch (error) { this.error(error); }
    document.documentElement.dataset.theme = this.settings.theme;
    this.root.addEventListener('click', event => { if ((event.target as HTMLElement).closest('button')) { this.sound.unlock(); this.sound.play('tap'); } });
    this.root.addEventListener('pointerdown', () => this.sound.unlock(), { passive: true });
    this.showTitle();
  }
  private error(error: unknown): void { notify(error instanceof Error ? error.message : '操作未能完成'); }
  private snapshot(): SaveData {
    // Changing settings on a fresh title screen must preserve the saved battle.
    if (!this.battle && this.auto) return { ...this.auto, settings: this.settings };
    return { version: 1, settings: this.settings, campaign: this.campaign, battle: this.battle };
  }
  private saveAuto(): void {
    try { this.store.saveAuto(this.snapshot()); this.auto = this.store.loadAuto(); } catch (error) { this.error(error); }
  }
  private settingsChanged = (): void => {
    document.documentElement.dataset.theme = this.settings.theme; this.sound.setEnabled(this.settings.soundEnabled);
    try { this.store.saveSettings(this.settings); if (this.battle || this.auto) this.saveAuto(); } catch (error) { this.error(error); }
    if (this.screen === 'battle') this.renderBattle(); else if (this.screen === 'stages') this.showStages(); else this.showTitle(); this.renderer?.requestRedraw();
  };
  private openSettings(tab: 'saves' | 'settings'): void {
    saveSettingsModal({ store: this.store, settings: this.settings, snapshot: () => this.snapshot(), load: data => { void this.load(data); }, changeSettings: this.settingsChanged, initialTab: tab });
  }
  private leaveMap(): void { this.renderer?.destroy(); this.renderer = null; this.shell = null; this.hud = null; this.strip = null; this.sheet = null; }
  private showTitle = (): void => {
    this.leaveMap(); this.screen = 'title';
    this.root.replaceChildren(titleView(this.auto, this.settings, { continue: () => { if (this.auto) void this.load(this.auto); }, stages: this.showStages, saves: () => this.openSettings('saves'), settings: () => this.openSettings('settings') }));
  };
  private showStages = (): void => {
    this.leaveMap(); this.screen = 'stages';
    const view = stageSelectView(this.campaign, this.settings, id => this.brief(id), value => {
      this.settings.unlockAllStages = value; this.settingsChanged();
    }, this.showTitle, this.difficulty);
    const panel = modePanel(this.campaign, this.difficulty, mode => { this.difficulty = mode; this.showStages(); },
      drill => this.brief(drills[drill].stage, drill), () => {
        void confirmAction('下一周目', '重置关卡与经验，继承研发成果及半数资金，敌军协同增强。将覆盖自动档，建议先保存手动档。').then(ok => {
          if (!ok) return;
          this.campaign = newCycle(this.campaign);
          this.battle = null; this.auto = null; this.saveAuto(); this.showStages();
        });
      });
    view.querySelector('.page-heading')!.after(panel);
    this.root.replaceChildren(view);
  };
  private brief(id: number, drill?: Drill): void {
    if (this.difficulty === 'classic') { void this.startStage(id); return; }
    prepare(id, this.campaign, this.settings, this.difficulty, drill, (sortie, draft) => {
      void this.startStage(id, sortie, { ...this.campaign, workshop: draft });
    });
  }
  private async startStage(id: number, sortie?: Sortie, campaign = this.campaign): Promise<void> {
    if (this.busy || (!sortie?.drill && !getSelectableStageIds(campaign, this.settings).includes(id) && this.battle?.stageId !== id)) return;
    try {
      this.battle = createBattleStateForStage(id, structuredClone(campaign), Math.random, sortie); this.campaign = this.battle.campaign; this.resetTargeting(); this.inspected = null; this.busy = true;
      this.mountBattle(); const visual = this.visualState([]); this.renderer!.setScene(getStage(id), visual);
      const first = this.battle.units.find(u => u.side === 'ally' && isOnMap(u)); if (first) this.renderer!.fitOrCenter(first.x, first.y);
      await this.playQueue(visual); this.saveAuto();
    } catch (error) { this.error(error); } finally { this.busy = false; this.renderBattle(); }
  }
  private async load(data: SaveData): Promise<void> {
    if (this.busy) return;
    try {
      // Detach imported/slot snapshots from the title's continue card.
      const loaded = this.store.importSaveFromJson(this.store.exportSaveToJson(data));
      this.auto = loaded;
      this.settings = loaded.settings; this.campaign = loaded.campaign; this.battle = loaded.battle;
      document.documentElement.dataset.theme = this.settings.theme; this.sound.setEnabled(this.settings.soundEnabled); this.store.saveSettings(this.settings); this.resetTargeting(); this.inspected = null;
      if (!this.battle) { this.difficulty = this.campaign.workshop ? 'normal' : 'classic'; this.showStages(); return; }
      this.difficulty = this.battle.operation?.difficulty ?? 'classic';
      this.busy = true; this.mountBattle();
      const visual = this.visualState();
      if (this.battle.phase === 'enemy') { this.enemyPlayback = true; this.mode = 'enemyTurn'; runEnemyTurn(this.battle); }
      this.renderBattle(); const first = this.battle.units.find(u => u.side === 'ally' && isOnMap(u)); if (first) this.renderer!.fitOrCenter(first.x, first.y);
      const hadResult = this.battle.presentationEvents.some(e => e.type === 'stageClear' || e.type === 'defeat');
      await this.playQueue(visual); this.saveAuto();
      if (!hadResult && (this.battle.phase === 'victory' || this.battle.phase === 'defeat')) this.resultModal(this.battle.phase === 'victory');
    } catch (error) { this.error(error); } finally { this.busy = false; this.enemyPlayback = false; this.mode = 'idle'; this.renderBattle(); }
  }
  private mountBattle(): void {
    this.leaveMap(); this.screen = 'battle'; this.shell = element('main', 'app-shell');
    const viewport = element('div', 'map-viewport'); const canvas = element('canvas'); viewport.append(canvas);
    const fast = button('跳过敌方回合演出', () => { this.skipPlayback = true; this.director.skip(); this.dialogue.skip(); this.renderer?.skipAnimations(); }, 'skip', false, 'enemy-skip'); fast.hidden = !this.enemyPlayback; viewport.append(fast);
    this.hud = element('header'); this.strip = element('div'); this.sheet = element('section'); this.shell.append(this.hud, viewport, this.strip, this.sheet); this.root.replaceChildren(this.shell);
    this.renderer = new MapRenderer(canvas, position => { void this.tapTile(position); }); this.renderBattle();
  }
  private selected(): UnitState | null { return this.battle?.units.find(u => u.id === this.battle!.selectedUnitId) ?? null; }
  private resetTargeting(): void { this.mode = 'idle'; this.weapon = null; this.spirit = null; this.spiritTarget = null; }
  private renderBattle(): void {
    if (!this.battle || this.screen !== 'battle' || !this.shell || !this.renderer) return;
    const state = this.battle; const unit = this.selected();
    const hud = tacticalHud(state, this.settings, { next: this.nextUnit, zoomIn: () => this.renderer?.zoomIn(), zoomOut: () => this.renderer?.zoomOut(), center: () => { const target = this.selected() ?? this.inspected ?? state.units.find(u => u.side === 'ally' && isOnMap(u)); if (target) this.renderer?.centerOnTile(target.x, target.y); }, menu: this.menu }, this.busy);
    const strip = terrainStrip(state, this.inspected, this.enemyPlayback ? 'enemyTurn' : this.mode);
    const sheet = commandSheet(state, unit, this.settings, {
      next: this.nextUnit, end: () => { void this.endTurn(); }, weapon: weapon => { void this.chooseWeapon(weapon); }, spirits: this.spiritPicker,
      undo: () => { if (unit) void this.action(() => cancelMove(state, unit.id)); }, wait: () => { if (unit) void this.action(() => waitUnit(state, unit.id)); },
      transform: this.transformPicker, launch: this.launchPicker, persuade: target => { if (unit) void this.action(() => { executePersuade(state, unit.id, target.id); }); }, cancelTarget: () => { this.resetTargeting(); if (unit) this.mode = 'unitSelected'; this.renderBattle(); },
    }, this.busy, ['weaponTargeting', 'spiritAllyTargeting', 'teleportTileTargeting'].includes(this.mode));
    this.hud?.replaceWith(hud); this.hud = hud; this.strip?.replaceWith(strip); this.strip = strip; this.sheet?.replaceWith(sheet); this.sheet = sheet;
    const skip = this.shell.querySelector<HTMLButtonElement>('.enemy-skip'); if (skip) skip.hidden = !this.enemyPlayback;
    if (!this.busy) { this.renderer.setScene(getStage(state.stageId), state); this.renderer.setHighlights(this.highlights()); }
    else this.renderer.setHighlights({});
  }
  private highlights(): MapHighlights {
    const state = this.battle!; const stage = getStage(state.stageId); const unit = this.selected(); const highlights: MapHighlights = { selected: this.inspected };
    if (state.operation && unit?.side === 'enemy' && state.phase === 'ally') {
      const plan = planEnemyAction({ ...state, turn: state.turn + 1 }, { ...unit, hasActed: false, hasMoved: false }, stage);
      highlights.blast = [plan.position];
      highlights.targets = state.units.filter(u => u.id === plan.targetId);
      return highlights;
    }
    if (!unit || unit.side !== 'ally' || unit.hasActed || state.phase !== 'ally') return highlights;
    highlights.selected = unit;
    if (this.mode === 'teleportTileTargeting' && this.spiritTarget) {
      highlights.teleport = [];
      for (let x = 1; x < stage.borderedWidth - 1; x++) for (let y = 1; y < stage.borderedHeight - 1; y++) {
        if (Number.isFinite(getTerrainMovementCost(stage, { x, y }, this.spiritTarget.domain)) && !isReservedMoveOrigin(state.units, this.spiritTarget.id, { x, y }) && !state.units.some(u => isOnMap(u) && u.x === x && u.y === y)) highlights.teleport.push({ x, y });
      }
      return highlights;
    }
    if (this.mode === 'spiritAllyTargeting') { highlights.repair = true; highlights.targets = this.spiritTargets(); return highlights; }
    if (this.weapon) {
      highlights.targets = getValidTargetsForWeapon(stage, state.units, unit, this.weapon); highlights.repair = this.weapon.kind === 'repair';
      if (this.weapon.id === 66) highlights.blast = getWeaponRangeOverlay(stage, unit, this.weapon); return highlights;
    }
    highlights.reachable = unit.hasMoved || (anchored(state, unit)) ? [] : computeReachableTiles(stage, state.units, unit);
    highlights.boardable = highlights.reachable.filter(p => state.units.some(other => other.id !== unit.id && isCarrierUnit(other) && isOnMap(other) && other.x === p.x && other.y === p.y));
    const mech = getMech(unit.mechId); highlights.targets = [mech.weapon1Id, mech.weapon2Id].flatMap(id => { const weapon = getWeapon(id); return weapon.kind === 'repair' ? [] : getValidTargetsForWeapon(stage, state.units, unit, weapon); });
    return highlights;
  }
  private nextUnit = (): void => { if (!this.battle || this.busy) return; const unit = findNextActiveAlly(this.battle); if (unit) this.select(unit); };
  private select(unit: UnitState): void {
    this.battle!.selectedUnitId = unit.id; this.inspected = { x: unit.x, y: unit.y }; this.resetTargeting(); this.mode = unit.side === 'ally' && !unit.hasActed ? 'unitSelected' : 'idle'; this.renderer?.centerOnTile(unit.x, unit.y); this.renderBattle();
  }
  private async tapTile(position: GridPosition): Promise<void> {
    if (!this.battle || this.busy || this.battle.phase !== 'ally') return;
    this.sound.unlock(); this.sound.play('tap'); const state = this.battle; this.inspected = position; const unit = this.selected();
    const target = state.units.find(u => isOnMap(u) && u.x === position.x && u.y === position.y);
    if (this.mode === 'teleportTileTargeting' && unit && this.spiritTarget) {
      if (this.highlights().teleport?.some(p => p.x === position.x && p.y === position.y)) await this.action(() => castSpirit(state, unit.id, 12, { unitId: this.spiritTarget!.id, position }));
      else notify('请选择高亮的可通行空格'); return;
    }
    if (this.mode === 'spiritAllyTargeting') { if (target && this.spiritTargets().some(u => u.id === target.id)) this.chooseSpiritTarget(target); else notify('请选择高亮的我军目标'); return; }
    if (this.mode === 'weaponTargeting' && unit && this.weapon) {
      if (target && getValidTargetsForWeapon(getStage(state.stageId), state.units, unit, this.weapon).some(u => u.id === target.id)) await this.targetWeapon(target);
      else notify('请选择高亮的有效目标'); return;
    }
    if (unit?.side === 'ally' && !unit.hasActed && !unit.hasMoved) {
      if (anchored(state, unit) && !target) { notify('守卫中的母舰必须留在原位'); return; }
      const path = findMovePath(getStage(state.stageId), state.units, unit, position);
      if (path && (unit.x !== position.x || unit.y !== position.y) && (!target || isCarrierUnit(target))) {
        this.renderer?.setHighlights({ ...this.highlights(), path });
        await this.action(() => { if (target && isCarrierUnit(target) && !unit.originBeforeMove?.launchedFromCarrierId) boardCarrier(state, unit.id, target.id); else moveUnit(state, unit.id, position); }); return;
      }
    }
    if (target?.side === 'enemy' && unit?.side === 'ally' && !unit.hasActed) {
      const mech = getMech(unit.mechId); const candidates = [mech.weapon1Id, mech.weapon2Id].map(getWeapon).filter(w => w.kind === 'attack' && getValidTargetsForWeapon(getStage(state.stageId), state.units, unit, w).some(u => u.id === target.id));
      if (candidates[0]) { this.weapon = candidates[0]; await this.targetWeapon(target); return; }
    }
    if (target) this.select(target); else { state.selectedUnitId = null; this.resetTargeting(); this.renderBattle(); }
  }
  private async chooseWeapon(weapon: WeaponDef): Promise<void> {
    const unit = this.selected(); if (!this.battle || !unit || this.busy) return;
    this.resetTargeting(); this.weapon = weapon; this.mode = 'weaponTargeting'; this.renderBattle();
    const targets = getValidTargetsForWeapon(getStage(this.battle.stageId), this.battle.units, unit, weapon);
    if (weapon.id === 66) {
      const confirmed = await mapWeaponForecast(getStage(this.battle.stageId), this.battle, unit, weapon, this.settings);
      if (confirmed) await this.action(() => resolveMapWeapon(this.battle!, unit.id, weapon)); else { this.resetTargeting(); this.mode = 'unitSelected'; this.renderBattle(); }
    } else if (targets.length === 1) await this.targetWeapon(targets[0]);
  }
  private async targetWeapon(target: UnitState): Promise<void> {
    const state = this.battle!; const unit = this.selected(); const weapon = this.weapon; if (!unit || !weapon || this.busy) return;
    if (weapon.kind === 'repair') { this.sound.play('heal'); await this.action(() => resolveRepair(state, unit.id, target.id)); return; }
    const chosen = await forecastModal(getStage(state.stageId), state, unit, target, weapon, this.settings);
    if (chosen) await this.action(() => resolveAttack(state, unit.id, chosen, target.id));
    else { this.resetTargeting(); this.mode = 'unitSelected'; this.renderBattle(); }
  }
  private spiritPicker = (): void => {
    const unit = this.selected(); if (!unit || this.busy) return; const view = modal('精神指令');
    view.body.append(element('small', 'muted num', `当前剩余 SP ${unit.sp} / ${getUnitDerivedStats(unit).maxSp}`));
    for (const id of getPilot(unit.pilotId).spiritIds) {
      const spirit = getSpirit(id); const card = element('article', 'spirit-card');
      const head = element('div', 'ops-row-between');
      head.append(element('strong', '', bilingual(spirit, this.settings.localeMode)), element('span', 'badge spirit-chip num', `SP ${spirit.spCost}`));
      card.append(head, element('p', 'muted', spirit.description));
      card.append(button('施放', () => { view.close(); this.resetTargeting(); this.spirit = id; if ([5, 11, 12].includes(id)) { this.mode = 'spiritAllyTargeting'; this.renderBattle(); this.allyPicker(); } else void this.action(() => castSpirit(this.battle!, unit.id, id)); }, 'spirit', !canCastSpirit(unit, id)));
      view.body.append(card);
    }
  };
  private spiritTargets(): UnitState[] {
    return this.battle!.units.filter(u => u.side === 'ally' && u.hp > 0 && (this.spirit === 12 ? !anchored(this.battle!, u) && isOnMap(u) && !isPendingLaunch(u) : u.hp < getUnitDerivedStats(u).maxHp));
  }
  private allyPicker(): void {
    const view = modal('选择精神目标'); const targets = this.spiritTargets();
    if (!targets.length) view.body.append(element('p', 'muted', '没有符合条件的目标'));
    for (const target of targets) view.body.append(button(`${unitName(target, this.settings.localeMode)} · HP ${target.hp}/${getUnitDerivedStats(target).maxHp}`, () => { view.close(); this.chooseSpiritTarget(target); }, 'center'));
    view.body.append(button('在地图上选择', view.close, 'map'));
  }
  private chooseSpiritTarget(target: UnitState): void {
    const unit = this.selected(); if (!unit || this.spirit === null) return;
    if (this.spirit === 12) { this.spiritTarget = target; this.mode = 'teleportTileTargeting'; this.renderer?.centerOnTile(target.x, target.y); this.renderBattle(); }
    else { const id = this.spirit; void this.action(() => castSpirit(this.battle!, unit.id, id, { unitId: target.id })); }
  }
  private transformPicker = (): void => {
    const unit = this.selected(); if (!unit || this.busy) return; const view = modal('选择变形');
    for (const mech of getAvailableTransforms(unit)) {
      const form = cloneUnit(unit); applyTransform(form, mech.id); const stats = getUnitDerivedStats(form);
      const label = `${bilingual(mech, this.settings.localeMode)} · ${getDisplayName(getPilot(form.pilotId), this.settings.localeMode)} · ${['空', '陆', '海'][mech.domain]} · 机动 ${stats.effectiveMovement}`;
      const pick = button(label, () => { view.close(); void this.action(() => { applyTransform(unit, mech.id); this.battle!.presentationEvents.push({ type: 'transform', unitId: unit.id, mechId: unit.mechId, pilotId: unit.pilotId }); }); }, 'transform');
      pick.append(element('small', 'muted', [mech.weapon1Id, mech.weapon2Id].map(id => { const weapon = getWeapon(id); return `${getDisplayName(weapon, this.settings.localeMode)} ${weaponRangeLabel(weapon)}`; }).join(' / '))); view.body.append(pick);
    }
  };
  private launchPicker = (): void => {
    const carrier = this.selected(); if (!carrier || this.busy) return; const view = modal('选择出击机体');
    for (const passenger of getLaunchablePassengers(this.battle!, carrier.id)) view.body.append(button(`${unitName(passenger, this.settings.localeMode)} · Lv.${passenger.level} · HP ${passenger.hp}`, () => { view.close(); void this.action(() => { beginPassengerLaunch(this.battle!, passenger.id); }); }, 'launch'));
  };
  private async endTurn(): Promise<void> {
    if (!this.battle || this.busy) return; const count = this.battle.units.filter(u => u.side === 'ally' && isOnMap(u) && !u.hasActed).length;
    if (count && !await confirmAction('结束我方回合', `还有 ${count} 台我军未行动，确认结束回合？`)) return;
    this.enemyPlayback = true; this.mode = 'enemyTurn'; await this.action(() => endAllyTurn(this.battle!));
  }
  private visualState(units = this.battle!.units): BattleState { return { ...this.battle!, units: units.map(cloneUnit), presentationEvents: [] }; }
  private async action(change: () => void): Promise<void> {
    if (this.busy || !this.battle || this.battle.phase !== 'ally') return;
    this.busy = true; this.skipCombat = false; this.skipPlayback = false; const visual = this.visualState();
    try {
      change(); checkAndHandleVictory(this.battle); this.renderBattle(); await this.playQueue(visual); this.saveAuto();
    } catch (error) { this.error(error); }
    finally {
      this.busy = false; this.enemyPlayback = false; this.resetTargeting(); const unit = this.selected(); if (unit?.side === 'ally' && !unit.hasActed && isOnMap(unit)) this.mode = 'unitSelected'; this.renderBattle();
    }
  }
  private async playQueue(visual: BattleState): Promise<void> {
    if (!this.battle || !this.renderer) return; const state = this.battle; const renderer = this.renderer; const stage = getStage(state.stageId);
    const events = drainPresentationEvents(state); this.skipCombat = false; this.skipPlayback = false;
    renderer.setScene(stage, visual);
    for (const event of events) {
      const unit = 'unitId' in event ? visual.units.find(u => u.id === event.unitId) : undefined;
      switch (event.type) {
        case 'dialogue': if (!this.skipPlayback) await this.dialogue.play(event.lines); break;
        case 'unitSpawn': if (!visual.units.some(u => u.id === event.unit.id)) visual.units.push(cloneUnit(event.unit)); break;
        case 'unitMove':
          if (unit) { if (!this.skipPlayback) await renderer.animateMove(unit.id, event.path, event.teleport); Object.assign(unit, event.path.at(-1));
            for (const passenger of visual.units.filter(u => u.carrierUnitId === unit.id)) { passenger.x = unit.x; passenger.y = unit.y; }
          } break;
        case 'combatStrike':
          if (!this.skipPlayback && !this.skipCombat) { if (await this.director.play(event, visual)) this.skipCombat = true; }
          if (!event.hit) { const target = visual.units.find(u => u.id === event.defenderId); if (target && !this.skipPlayback) renderer.floatText(target, 'MISS'); }
          // hpChange follows the strike; keep the map unit alive through the impact.
          break;
        case 'hpChange': if (unit) { unit.hp = event.remainingHp; if (!this.skipPlayback) { renderer.floatText(unit, `${event.amount > 0 ? '+' : ''}${event.amount}`, event.amount > 0); if (event.amount > 0) this.sound.play('heal'); if (!this.skipCombat) await renderer.hold(220); } } break;
        case 'destruction': if (!this.skipPlayback) { renderer.burst(event.position, 'destruction'); this.sound.play('explosion'); if (!this.skipCombat) await renderer.hold(320); } visual.units = visual.units.filter(u => u.id !== event.unitId); break;
        case 'unitRemove': visual.units = visual.units.filter(u => u.id !== event.unitId); break;
        case 'mapWeapon': if (unit && !this.skipPlayback) { renderer.burst(unit, 'mapWeapon'); this.sound.play('mapWeapon'); await renderer.hold(350); } break;
        case 'board': if (unit) unit.carrierUnitId = event.carrierId; break;
        case 'launch': if (unit) unit.carrierUnitId = null; break;
        case 'transform': if (unit) { unit.mechId = event.mechId; unit.pilotId = event.pilotId; unit.domain = getMech(event.mechId).domain; } break;
        case 'spirit': if (unit && !this.skipPlayback) { renderer.floatText(unit, getDisplayName(getSpirit(event.spiritId), this.settings.localeMode), true); this.sound.play('spirit'); } break;
        case 'reward': if (!this.skipPlayback) { notify(`EXP +${event.exp} · 资金 +¥${event.money}`); if (!this.skipCombat) await renderer.hold(450); } break;
        case 'levelUp': if (unit) { unit.level = event.toLevel; if (!this.skipPlayback) { renderer.floatText(unit, `LV UP! ${event.toLevel}`, true); notify(`等级提升 Lv.${event.fromLevel} → ${event.toLevel} · HP ${event.maxHp} · SP ${event.maxSp}`); if (!this.skipCombat) await renderer.hold(450); } } break;
        case 'stageClear': this.saveAuto(); this.resultModal(true); break;
        case 'defeat': this.resultModal(false); break;
        case 'music': break;
      }
      renderer.setScene(stage, visual);
    }
    renderer.setScene(stage, state);
  }
  private resultModal(victory: boolean): void {
    const state = this.battle!; const view = modal(victory ? '作战胜利' : '作战失败');
    view.body.append(
      element('h3', '', missionName(state, this.settings)),
      element('p', 'objective-banner num', state.operation?.drill ? (victory ? '演习完成' : '演习目标未完成') : victory ? `关卡完成 · 获得资金 ¥${state.money}${state.stageId === 26 ? ' · 全战役通关' : ''}` : '我军作战部队已失去战斗能力'),
    );
    if (state.operation) view.body.append(report(state));
    const actions = element('div', 'action-grid');
    actions.append(button('战役选关', () => { view.close(); this.showStages(); }, 'map'));
    if (state.operation?.drill) actions.append(button('再次演习', () => { view.close(); this.brief(state.stageId, state.operation?.drill); }, 'play', false, 'primary'));
    else if (victory && state.stageId < 26) actions.append(button('下一话', () => { view.close(); this.brief(state.stageId + 1); }, 'next', false, 'primary'));
    else if (!victory) actions.append(button('重新挑战', () => { view.close(); this.brief(state.stageId); }, 'play', false, 'primary'));
    view.footer.append(actions);
  }
  private menu = (): void => {
    if (this.busy || !this.battle) return; const view = modal('战场菜单');
    if (this.battle.operation) view.body.append(report(this.battle));
    view.body.append(button('存档 / 读取 / 备份', () => { view.close(); this.openSettings('saves'); }, 'save'), button('游戏设置', () => { view.close(); this.openSettings('settings'); }, 'settings'), button('重新开始本话', () => { view.close(); void confirmAction('重新开始本话', '将从本话初始部署重新开始，确认继续？').then(confirmed => { if (confirmed) this.brief(this.battle!.stageId, this.battle!.operation?.drill); }); }, 'undo'), button('返回标题', () => { view.close(); this.saveAuto(); this.showTitle(); }, 'back'));
  };
}
