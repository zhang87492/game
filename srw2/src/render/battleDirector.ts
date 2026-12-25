import { getDisplayName, getMech, getMechAssetPaths, getPilot, getPilotAvatarPath, getStage, getWeapon } from '../data/catalog';
import { getUnitDerivedStats, strikeEstimate } from '../engine';
import type { BattleState, EnginePresentationEvent, GameSettings, UnitState } from '../types/game';
import { button, element, modal, portrait, reducedMotion } from '../ui/dom';
import { bilingual } from '../ui/presentation';
import type { SoundManager } from './soundManager';

type Strike = Extract<EnginePresentationEvent, { type: 'combatStrike' }>;

export class BattleDirector {
  private finish: (() => void) | null = null;
  constructor(private settings: () => GameSettings, private sound: SoundManager) {}
  play(event: Strike, battle: BattleState): Promise<boolean> {
    const attacker = battle.units.find(u => u.id === event.attackerId);
    const defender = battle.units.find(u => u.id === event.defenderId);
    if (!attacker || !defender) return Promise.resolve(false);
    this.skip();
    return new Promise(resolve => {
      let skipped = false; let frame = 0; let timer = 0;
      const sideText = attacker.side === 'ally' ? '我方' : '敌方';
      const actionText = event.counter ? '反击' : '攻击';
      const view = modal(`敌我交锋 · ${sideText}${actionText}`, () => { cancelAnimationFrame(frame); clearTimeout(timer); this.finish = null; resolve(skipped); }, false);
      const overlay = view.body.closest<HTMLElement>('.modal-scrim')!;
      overlay.classList.add('battle-overlay');
      const skip = () => { skipped = true; view.close(); };
      this.finish = skip;

      const stage = getStage(battle.stageId);
      const weapon = getWeapon(event.weaponId);
      const locale = this.settings().localeMode;
      const ally = attacker.side === 'ally' ? attacker : defender;
      const enemy = attacker.side === 'enemy' ? attacker : defender;
      const estimate = strikeEstimate(battle, stage, battle.units, attacker, weapon, defender);
      const double = getUnitDerivedStats(attacker).speed - getUnitDerivedStats(defender).speed >= 50;

      const banner = element('div', 'battle-banner');
      const bannerHead = element('div', 'battle-banner-head');
      bannerHead.append(
        element('span', attacker.side === 'ally' ? 'badge spirit-chip' : 'badge danger-text', `${sideText}${actionText}`),
        element('strong', 'battle-weapon-name', bilingual(weapon, locale)),
      );
      const bannerMeta = element('div', 'chip-row');
      bannerMeta.append(element('span', 'badge num', `命中 ${estimate.hitRate}%`));
      if (double) bannerMeta.append(element('span', 'badge spirit-chip num', '×2 二回'));
      bannerHead.append(bannerMeta);
      banner.append(bannerHead);
      if (estimate.tags.length) {
        const tagRow = element('div', 'chip-row battle-tags');
        const cls = attacker.side === 'ally' ? 'badge spirit-chip num' : 'badge danger-text num';
        for (const tag of estimate.tags) tagRow.append(element('span', cls, tag));
        banner.append(tagRow);
      }

      const duel = element('div', `battle-stage${attacker.side === 'enemy' ? ' reverse' : ''}`);
      const slotMap = new Map<string, HTMLElement>();
      const makeSlot = (unit: UnitState) => {
        const isAttacker = unit.id === attacker.id;
        const slot = element('div', `battle-unit-slot ${unit.side}${isAttacker ? ' is-attacker' : ' is-defender'}`);
        slot.append(
          element('span', 'battle-role', isAttacker ? '攻击' : '防御'),
          portrait(getMechAssetPaths(unit.mechId).portrait, getDisplayName(getMech(unit.mechId), locale), 'battle-mech'),
        );
        slotMap.set(unit.id, slot);
        return slot;
      };

      const lane = element('div', 'battle-lane');
      const projectile = element('div', /导弹|火箭/.test(weapon.officialName) ? 'projectile missile' : /剑|刀|斧|拳|爪/.test(weapon.officialName) ? 'projectile slash' : 'projectile beam');
      projectile.setAttribute('aria-hidden', 'true');
      const readout = element('div', 'strike-readout');
      readout.append(element('strong', 'strike-damage num', event.hit ? `-${event.damage}` : 'MISS'));
      if (event.hit && event.remainingHp === 0) readout.append(element('span', 'badge danger-text strike-ko', '击坠'));
      lane.append(projectile, readout);
      duel.append(makeSlot(ally), lane, makeSlot(enemy));

      const cards = element('div', 'combat-cards');
      const bars = new Map<string, { bar: HTMLProgressElement; label: HTMLElement; ko: HTMLElement }>();
      const makeCard = (unit: UnitState) => {
        const node = element('article', `combat-card ${unit.side}`);
        const maxHp = getUnitDerivedStats(unit).maxHp;
        const head = element('div', 'combat-card-head');
        head.append(portrait(getPilotAvatarPath(unit.pilotId), getDisplayName(getPilot(unit.pilotId), locale), 'pilot-avatar compact'));
        const names = element('div', 'unit-names');
        names.append(
          element('strong', '', bilingual(getMech(unit.mechId), locale)),
          element('small', 'muted', bilingual(getPilot(unit.pilotId), locale)),
        );
        head.append(names);

        const meter = element('div', 'meter-row');
        const meterHead = element('div', 'meter-head');
        const hpSide = element('div', 'chip-row');
        hpSide.append(element('small', 'muted', 'HP'));
        const ko = element('span', 'badge danger-text', '击坠');
        ko.hidden = true;
        hpSide.append(ko);
        const label = element('small', 'num', `${unit.hp} / ${maxHp}`);
        meterHead.append(hpSide, label);
        const bar = element('progress', 'hp-bar');
        bar.max = maxHp; bar.value = unit.hp; bar.setAttribute('aria-label', '机体耐久');
        meter.append(meterHead, bar);

        bars.set(unit.id, { bar, label, ko });
        node.append(head, meter);
        return node;
      };
      cards.append(makeCard(ally), makeCard(enemy));

      view.body.append(banner, duel, cards);
      view.footer.append(button('快进跳过', skip, 'skip', false, 'primary full-width'));
      overlay.addEventListener('click', skip);
      overlay.addEventListener('keydown', key => {
        if (key.key === 'Enter' || key.key === ' ' || key.key === 'Escape') { key.preventDefault(); skip(); }
      });

      const duration = reducedMotion() ? 100 : this.settings().battleSpeed === 1 ? 1600 : 750;
      duel.style.setProperty('--strike-duration', `${duration}ms`);
      this.sound.play('attack');
      const start = performance.now();
      let sounded = false;
      const targetBar = bars.get(defender.id)!;
      const targetSlot = slotMap.get(defender.id)!;
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        const impact = Math.max(0, Math.min(1, (progress - 0.4) / 0.35));
        targetBar.bar.value = Math.round(defender.hp + (event.remainingHp - defender.hp) * impact);
        targetBar.label.textContent = `${targetBar.bar.value} / ${targetBar.bar.max}`;
        if (progress > 0.4 && !sounded) {
          sounded = true;
          duel.classList.add(event.hit ? 'hit' : 'dodge');
          targetSlot.classList.add(event.hit ? 'is-hit' : 'is-dodge');
          if (event.hit) {
            this.sound.play('explosion');
            if (event.remainingHp === 0) targetBar.ko.hidden = false;
          }
        }
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      timer = window.setTimeout(view.close, duration);
    });
  }
  skip(): void { this.finish?.(); }
}
