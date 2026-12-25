import { getDisplayName, getMech, getPilot, getSpirit, getWeapon } from '../data/catalog';
import { buildBattleForecast, calculateDamage, getValidTargetsForWeapon } from '../engine';
import type { BattleState, GameSettings, StageDef, UnitState, WeaponDef } from '../types/game';
import { button, element, modal } from './dom';
import { bilingual, unitName, weaponRangeLabel } from './presentation';

function tagChips(tags: string[], className: string): HTMLElement {
  const row = element('div', 'chip-row');
  for (const tag of tags) row.append(element('span', `badge num ${className}`, tag));
  return row;
}

export function forecastModal(stage: StageDef, battle: BattleState, attacker: UnitState, defender: UnitState, initialWeapon: WeaponDef, settings: GameSettings): Promise<WeaponDef | null> {
  return new Promise(resolve => {
    const view = modal('交战预测', () => resolve(null)); let weapon = initialWeapon;
    const draw = () => {
      view.body.replaceChildren(); view.footer.replaceChildren();
      const forecast = buildBattleForecast(stage, battle.units, attacker, weapon, defender, battle);
      const selector = element('div', 'action-grid'); const mech = getMech(attacker.mechId);
      for (const id of [...new Set([mech.weapon1Id, mech.weapon2Id])]) {
        const candidate = getWeapon(id);
        if (candidate.kind !== 'attack' || !getValidTargetsForWeapon(stage, battle.units, attacker, candidate).some(u => u.id === defender.id)) continue;
        const pick = button(`${getDisplayName(candidate, settings.localeMode)} · ${weaponRangeLabel(candidate)}`, () => { weapon = candidate; draw(); }, 'weapon', false, candidate.id === weapon.id ? 'selected' : '');
        pick.setAttribute('aria-pressed', String(candidate.id === weapon.id));
        selector.append(pick);
      }

      const sides = element('div', 'forecast-sides');
      const ally = element('article', 'forecast-card ally');
      const enemy = element('article', 'forecast-card enemy');

      ally.append(
        element('span', 'eyebrow', '攻击侧'),
        element('h3', '', bilingual(getMech(attacker.mechId), settings.localeMode)),
        element('p', 'muted', bilingual(getPilot(attacker.pilotId), settings.localeMode)),
        element('strong', 'forecast-weapon', bilingual(weapon, settings.localeMode)),
      );
      const allyNums = element('div', 'forecast-metrics num');
      allyNums.append(
        element('span', 'accent-text', `命中 ${forecast.hitRate}%`),
        element('strong', 'accent-text', `伤害 ${forecast.damage}${forecast.doubleAttack ? ' ×2' : ''}`),
      );
      ally.append(allyNums);
      if (attacker.activeSpirits.length) {
        const spiritTags = element('div', 'chip-row');
        for (const id of attacker.activeSpirits) spiritTags.append(element('span', 'badge spirit-chip', getDisplayName(getSpirit(id), settings.localeMode)));
        ally.append(spiritTags);
      }
      if (forecast.tags.length) ally.append(tagChips(forecast.tags, 'spirit-chip'));

      const projected = Math.max(0, defender.hp - forecast.damage * (forecast.doubleAttack ? 2 : 1));
      enemy.append(
        element('span', 'eyebrow danger-text', '目标侧'),
        element('h3', '', bilingual(getMech(defender.mechId), settings.localeMode)),
        element('p', 'muted', bilingual(getPilot(defender.pilotId), settings.localeMode)),
      );
      const hpLine = element('div', 'ops-row-between');
      hpLine.append(element('strong', 'num', `HP ${defender.hp} → ${projected}`));
      if (projected === 0) hpLine.append(element('span', 'badge danger-text', '击坠可能'));
      enemy.append(hpLine);
      enemy.append(
        element('p', 'muted', forecast.counterWeapon ? `反击：${bilingual(forecast.counterWeapon, settings.localeMode)}` : '无法反击 / 射程外'),
      );
      if (forecast.counterWeapon) {
        enemy.append(element('p', 'num', `反击命中 ${forecast.counterHitRate}% · 伤害 ${forecast.counterDamage}${forecast.counterDoubleAttack ? ' ×2' : ''}`));
      }
      if (forecast.counterTags.length) enemy.append(tagChips(forecast.counterTags, 'danger-text'));

      sides.append(ally, enemy);
      view.body.append(selector, sides, element('small', 'muted', '伤害按命中估算；反击与二回攻击以实际存活情况为准。'));
      const actions = element('div', 'action-grid');
      actions.append(button('取消', view.close, 'back'), button('确认开火', () => { resolve(weapon); view.close(); }, 'weapon', false, 'primary'));
      view.footer.append(actions);
    };
    draw();
  });
}

export function mapWeaponForecast(stage: StageDef, battle: BattleState, attacker: UnitState, weapon: WeaponDef, settings: GameSettings): Promise<boolean> {
  return new Promise(resolve => {
    const view = modal('地图炮确认', () => resolve(false));
    const targets = getValidTargetsForWeapon(stage, battle.units, attacker, weapon);
    const total = targets.reduce((sum, target) => sum + Math.min(target.hp, calculateDamage(attacker, weapon, target)), 0);
    view.body.append(
      element('h3', '', bilingual(weapon, settings.localeMode)),
      element('p', 'objective-banner num', `范围内 ${targets.length} 台敌军 · 总预计伤害 ${total}`),
    );
    const list = element('div', 'picker-list');
    for (const target of targets) {
      const dmg = calculateDamage(attacker, weapon, target);
      const nextHp = Math.max(0, target.hp - dmg);
      const row = element('div', 'forecast-card map-target-row');
      row.append(
        element('span', '', unitName(target, settings.localeMode)),
        element('strong', nextHp === 0 ? 'danger-text num' : 'num', `HP ${target.hp} → ${nextHp}`),
      );
      list.append(row);
    }
    view.body.append(list);
    const actions = element('div', 'action-grid');
    actions.append(button('取消', view.close, 'back'), button('确认开火', () => { resolve(true); view.close(); }, 'weapon', !targets.length, 'primary'));
    view.footer.append(actions);
  });
}
