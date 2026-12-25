import { getDisplayName, getMech, getPilot, getSpirit, getWeapon } from '../data/catalog';
import { buildBattleForecast, calculateDamage, getValidTargetsForWeapon } from '../engine';
import type { BattleState, GameSettings, StageDef, UnitState, WeaponDef } from '../types/game';
import { button, element, modal } from './dom';
import { bilingual, unitName, weaponRangeLabel } from './presentation';
export function forecastModal(stage: StageDef, battle: BattleState, attacker: UnitState, defender: UnitState, initialWeapon: WeaponDef, settings: GameSettings): Promise<WeaponDef | null> {
  return new Promise(resolve => {
    const view = modal('交战预测', () => resolve(null)); let weapon = initialWeapon;
    const draw = () => {
      view.body.replaceChildren(); const forecast = buildBattleForecast(stage, battle.units, attacker, weapon, defender, battle);
      const selector = element('div', 'action-grid'); const mech = getMech(attacker.mechId);
      for (const id of [...new Set([mech.weapon1Id, mech.weapon2Id])]) {
        const candidate = getWeapon(id);
        if (candidate.kind !== 'attack' || !getValidTargetsForWeapon(stage, battle.units, attacker, candidate).some(u => u.id === defender.id)) continue;
        const pick = button(`${getDisplayName(candidate, settings.localeMode)} · ${weaponRangeLabel(candidate)}`, () => { weapon = candidate; draw(); }, 'weapon', false, candidate.id === weapon.id ? 'selected' : ''); pick.setAttribute('aria-pressed', String(candidate.id === weapon.id)); selector.append(pick);
      }
      const sides = element('div', 'forecast-sides'); const ally = element('article', 'forecast-card ally'); const enemy = element('article', 'forecast-card enemy');
      ally.append(element('h3', '', bilingual(getMech(attacker.mechId), settings.localeMode)), element('p', 'muted', bilingual(getPilot(attacker.pilotId), settings.localeMode)), element('strong', '', bilingual(weapon, settings.localeMode)), element('p', 'accent-text', `命中 ${forecast.hitRate}% · 预计伤害 ${forecast.damage}${forecast.doubleAttack ? ' ×2 二回攻击' : ''}`));
      const spiritTags = element('div', 'chip-row'); for (const id of attacker.activeSpirits) spiritTags.append(element('span', 'badge', getDisplayName(getSpirit(id), settings.localeMode))); ally.append(spiritTags);
      const projected = Math.max(0, defender.hp - forecast.damage * (forecast.doubleAttack ? 2 : 1));
      enemy.append(element('h3', '', bilingual(getMech(defender.mechId), settings.localeMode)), element('p', 'muted', bilingual(getPilot(defender.pilotId), settings.localeMode)), element('strong', '', `HP ${defender.hp} → ${projected}`));
      if (projected === 0) enemy.append(element('span', 'badge danger-text', '击坠可能'));
      enemy.append(element('p', '', forecast.counterWeapon ? `反击：${bilingual(forecast.counterWeapon, settings.localeMode)}` : '无法反击 / 射程外'), element('p', '', `反击命中 ${forecast.counterHitRate}% · 伤害 ${forecast.counterDamage}${forecast.counterDoubleAttack ? ' ×2 二回攻击' : ''}`));
      if (forecast.tags.length) ally.append(element('small', 'accent-text', forecast.tags.join(' · ')));
      if (forecast.counterTags.length) enemy.append(element('small', 'danger-text', forecast.counterTags.join(' · ')));
      sides.append(ally, enemy); const actions = element('div', 'action-grid'); actions.append(button('确认开火', () => { resolve(weapon); view.close(); }, 'weapon', false, 'primary'), button('取消', view.close, 'back'));
      view.body.append(selector, sides, element('small', 'muted', '伤害按命中估算；反击与二回攻击以实际存活情况为准。'), actions);
    }; draw();
  });
}
export function mapWeaponForecast(stage: StageDef, battle: BattleState, attacker: UnitState, weapon: WeaponDef, settings: GameSettings): Promise<boolean> {
  return new Promise(resolve => {
    const view = modal('地图炮确认', () => resolve(false)); const targets = getValidTargetsForWeapon(stage, battle.units, attacker, weapon);
    const total = targets.reduce((sum, target) => sum + Math.min(target.hp, calculateDamage(attacker, weapon, target)), 0);
    view.body.append(element('h3', '', bilingual(weapon, settings.localeMode)), element('p', 'objective-banner', `范围内 ${targets.length} 台敌军 · 总预计伤害 ${total}`));
    const list = element('div', 'picker-list'); for (const target of targets) list.append(element('p', 'forecast-card', `${unitName(target, settings.localeMode)} · HP ${target.hp} → ${Math.max(0, target.hp - calculateDamage(attacker, weapon, target))}`));
    const actions = element('div', 'action-grid'); actions.append(button('确认开火', () => { resolve(true); view.close(); }, 'weapon', !targets.length, 'primary'), button('取消', view.close, 'back')); view.body.append(list, actions);
  });
}
