import { getDisplayName, getMech, getMechAssetPaths, getPilot, getPilotAvatarPath, getStage, getWeapon } from '../data/catalog';
import { calculateHitRate, getUnitDerivedStats } from '../engine';
import type { BattleState, EnginePresentationEvent, GameSettings, UnitState } from '../types/game';
import { button, element, modal, portrait, reducedMotion } from '../ui/dom';
import { bilingual } from '../ui/presentation';
import type { SoundManager } from './soundManager';
type Strike = Extract<EnginePresentationEvent, { type: 'combatStrike' }>;
export class BattleDirector {
  private finish: (() => void) | null = null;
  constructor(private settings: () => GameSettings, private sound: SoundManager) {}
  play(event: Strike, battle: BattleState): Promise<boolean> {
    const attacker = battle.units.find(u => u.id === event.attackerId); const defender = battle.units.find(u => u.id === event.defenderId);
    if (!attacker || !defender) return Promise.resolve(false);
    this.skip();
    return new Promise(resolve => {
      let skipped = false; let frame = 0; let timer = 0;
      const view = modal(event.counter ? '敌我交锋 · 反击' : '敌我交锋 · 攻击', () => { cancelAnimationFrame(frame); clearTimeout(timer); this.finish = null; resolve(skipped); }, false);
      const overlay = view.body.closest<HTMLElement>('.modal-scrim')!; overlay.classList.add('battle-overlay');
      const skip = () => { skipped = true; view.close(); }; this.finish = skip;
      const cards = element('div', 'combat-cards');
      const weapon = getWeapon(event.weaponId); const locale = this.settings().localeMode;
      const ally = attacker.side === 'ally' ? attacker : defender; const enemy = attacker.side === 'enemy' ? attacker : defender;
      const bars = new Map<string, { bar: HTMLProgressElement; label: HTMLElement }>();
      const card = (unit: UnitState) => {
        const node = element('article', `combat-card ${unit.side}`); const maxHp = getUnitDerivedStats(unit).maxHp;
        node.append(element('span', 'eyebrow', unit.side === 'ally' ? 'ALLY / 我军' : 'ENEMY / 敌军'), portrait(getMechAssetPaths(unit.mechId).portrait, getDisplayName(getMech(unit.mechId), locale), 'battle-mech'));
        const pilot = element('div', 'dialog-speaker'); pilot.append(portrait(getPilotAvatarPath(unit.pilotId), getDisplayName(getPilot(unit.pilotId), locale), 'pilot-avatar'), element('strong', '', bilingual(getPilot(unit.pilotId), locale)));
        node.append(element('h3', '', bilingual(getMech(unit.mechId), locale)), pilot);
        const bar = element('progress', 'hp-bar'); bar.max = maxHp; bar.value = unit.hp; bar.setAttribute('aria-label', '机体耐久');
        const label = element('small', '', `${unit.hp} / ${maxHp}`); bars.set(unit.id, { bar, label }); node.append(bar, label);
        if (unit.id === attacker.id) {
          const double = getUnitDerivedStats(attacker).speed - getUnitDerivedStats(defender).speed >= 50;
          node.append(element('p', 'weapon-caption', bilingual(weapon, locale)), element('strong', 'accent-text', `命中 ${calculateHitRate(getStage(battle.stageId), battle.units, attacker, weapon, defender)}%${double ? ' · ×2 二回攻击' : ''}`));
        } else node.append(element('p', 'muted', '防御侧'));
        return node;
      };
      cards.append(card(ally), card(enemy));
      const arena = element('div', `strike-arena ${attacker.side === 'enemy' ? 'reverse' : ''}`);
      const projectile = element('div', /导弹|火箭/.test(weapon.officialName) ? 'projectile missile' : /剑|刀|斧|拳|爪/.test(weapon.officialName) ? 'projectile slash' : 'projectile beam'); projectile.setAttribute('aria-hidden', 'true');
      const damage = element('strong', 'strike-damage', event.hit ? `-${event.damage}` : 'MISS');
      arena.append(projectile, damage); view.body.append(cards, arena, button('快进跳过', skip, 'next', false, 'primary full-width'));
      overlay.addEventListener('click', skip); overlay.addEventListener('keydown', key => { if (key.key === 'Enter' || key.key === ' ' || key.key === 'Escape') { key.preventDefault(); skip(); } });
      const duration = reducedMotion() ? 100 : this.settings().battleSpeed === 1 ? 1600 : 750;
      arena.style.setProperty('--strike-duration', `${duration}ms`); this.sound.play('attack');
      const start = performance.now(); let sounded = false; const targetBar = bars.get(defender.id)!;
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / duration); const impact = Math.max(0, Math.min(1, (progress - 0.4) / 0.35));
        targetBar.bar.value = Math.round(defender.hp + (event.remainingHp - defender.hp) * impact); targetBar.label.textContent = `${targetBar.bar.value} / ${targetBar.bar.max}`;
        if (progress > 0.4 && !sounded) { sounded = true; arena.classList.add(event.hit ? 'hit' : 'dodge'); if (event.hit) this.sound.play('explosion'); }
        if (progress < 1) frame = requestAnimationFrame(tick);
      }; frame = requestAnimationFrame(tick); timer = window.setTimeout(view.close, duration);
    });
  }
  skip(): void { this.finish?.(); }
}
