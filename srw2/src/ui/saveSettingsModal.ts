import { createSaveStore } from '../engine/saveStore';
import type { GameSettings, SaveData } from '../types/game';
import { button, element, modal, notify } from './dom';
import { difficulties } from '../engine/operations';
import { missionName } from './operationsView';
import { stageTitle } from './presentation';
type Store = ReturnType<typeof createSaveStore>;
interface SaveSettingsOptions {
  store: Store; settings: GameSettings; snapshot: () => SaveData; load: (data: SaveData) => void;
  changeSettings: () => void; initialTab?: 'saves' | 'settings';
}
export function saveSettingsModal(options: SaveSettingsOptions): void {
  const { store, settings } = options; const view = modal('存档与设置'); let tab = options.initialTab ?? 'saves';
  const saveLabel = (data: SaveData) => data.battle
    ? difficulties[data.battle.operation?.difficulty ?? 'classic'] + ' · ' + missionName(data.battle, settings)
    : '战役选关 · ' + stageTitle(data.campaign.currentStageId, settings.localeMode);
  const banner = element('p', 'feedback-banner'); banner.setAttribute('role', 'status'); banner.hidden = true;
  const feedback = (text: string, error = false) => { banner.hidden = false; banner.textContent = text; banner.classList.toggle('danger-text', error); };
  const attempt = (action: () => void) => { try { action(); } catch (error) { feedback(error instanceof Error ? error.message : '操作失败', true); } };
  const changed = () => { options.changeSettings(); draw(); };
  const choice = <K extends keyof GameSettings>(label: string, key: K, values: readonly { value: GameSettings[K]; label: string }[]) => {
    const field = element('fieldset', 'setting-field'); field.append(element('legend', '', label)); const row = element('div', 'action-grid');
    for (const item of values) { const control = button(item.label, () => { settings[key] = item.value; changed(); }, undefined, false, settings[key] === item.value ? 'selected' : ''); control.setAttribute('aria-pressed', String(settings[key] === item.value)); row.append(control); }
    field.append(row); return field;
  };
  const draw = () => {
    view.body.replaceChildren(); const tabs = element('nav', 'action-grid');
    for (const [value, label] of [['saves', '存档与备份'], ['settings', '游戏设置']] as const) {
      const control = button(label, () => { tab = value; draw(); }, value === 'saves' ? 'save' : 'settings', false, tab === value ? 'selected' : ''); control.setAttribute('aria-pressed', String(tab === value)); tabs.append(control);
    }
    view.body.append(tabs, banner);
    if (tab === 'settings') {
      view.body.append(choice('译名模式', 'localeMode', [{ value: 'official', label: '官方标准译名' }, { value: 'classic', label: '童年FC经典译名' }]));
      const unlock = element('label', 'switch-row'); const checkbox = element('input'); checkbox.type = 'checkbox'; checkbox.role = 'switch'; checkbox.checked = settings.unlockAllStages;
      checkbox.addEventListener('change', () => { settings.unlockAllStages = checkbox.checked; changed(); }); unlock.append(element('span', '', '解锁全 26 话自由选关'), checkbox); view.body.append(unlock);
      view.body.append(choice('战斗动画速度', 'battleSpeed', [{ value: 1, label: '标准 (1x)' }, { value: 2, label: '快速 (2x)' }]), choice('音效', 'soundEnabled', [{ value: true, label: '开启' }, { value: false, label: '静音' }]), choice('界面主题', 'theme', [{ value: 'dark', label: '深空暗色 (Dark)' }, { value: 'light', label: '清爽浅色 (Light)' }]));
      return;
    }
    attempt(() => {
      const auto = store.loadAuto(); const autoCard = element('article', 'save-card');
      autoCard.append(element('h3', '', '自动存档'), element('p', 'muted', auto ? `${saveLabel(auto)} · 第 ${auto.battle?.turn ?? 1} 回合` : '暂无自动存档'));
      autoCard.append(button('读取自动存档', () => attempt(() => { const data = store.loadAuto(); if (data) { view.close(); options.load(data); } }), 'play', !auto)); view.body.append(autoCard);
    });
    // Read slots independently: a corrupt slot must not hide the remaining slots.
    for (let slot = 1; slot <= 6; slot++) {
      const card = element('article', 'save-card');
      const head = element('div', 'ops-row-between');
      head.append(element('h3', '', `手动存档 ${slot}`));
      card.append(head);
      let data: SaveData | null = null;
      try {
        data = store.loadFromSlot(slot);
        if (data) {
          const units = data.battle?.units.filter(u => u.side === 'ally') ?? [];
          try {
            const summary = store.listSlots().find(item => item.slot === slot);
            if (summary?.savedAt) head.append(element('small', 'muted num', new Date(summary.savedAt).toLocaleString('zh-CN')));
          } catch { /* A different damaged slot does not prevent loading this one. */ }
          card.append(
            element('strong', '', saveLabel(data)),
            element('p', 'muted num', `第 ${data.battle?.turn ?? 1} 回合 · ¥${data.campaign.money + (data.battle && data.battle.phase !== 'victory' ? data.battle.money : 0)} · 平均 Lv.${units.length ? (units.reduce((sum, u) => sum + u.level, 0) / units.length).toFixed(1) : '—'}`),
          );
        } else card.append(element('p', 'muted', '空存档位'));
      } catch { card.append(element('p', 'danger-text', '存档损坏，可覆盖或删除')); }
      const actions = element('div', 'slot-actions');
      actions.append(button('保存', () => attempt(() => { store.saveToSlot(slot, options.snapshot()); draw(); feedback(`已保存至存档 ${slot}`); }), 'save'), button('读取', () => attempt(() => { const loaded = store.loadFromSlot(slot); if (loaded) { view.close(); options.load(loaded); } }), 'play', !data), button('删除', () => attempt(() => { store.deleteSlot(slot); draw(); feedback(`已删除存档 ${slot}`); }), 'close'));
      card.append(actions); view.body.append(card);
    }
    const transfers = element('div', 'action-grid');
    transfers.append(button('导出存档 (.json)', () => attempt(() => {
      const blob = new Blob([store.exportSaveToJson(options.snapshot())], { type: 'application/json' }); const url = URL.createObjectURL(blob);
      const anchor = element('a'); anchor.href = url; anchor.download = 'srw2-save.json'; document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); feedback('已导出 JSON 存档');
    }), 'download'));
    const upload = element('input'); upload.type = 'file'; upload.accept = '.json,application/json'; upload.hidden = true;
    upload.addEventListener('change', () => {
      const file = upload.files?.[0]; if (!file) return;
      if (file.size > 5 * 1024 * 1024) { feedback('存档文件超过 5 MB', true); return; }
      void file.text().then(text => {
        const imported = store.importSaveFromJson(text); store.saveAuto(imported); view.close(); options.load(imported); notify('存档已导入并读取');
      }).catch(error => feedback(error instanceof Error ? error.message : '无法读取文件', true));
    });
    transfers.append(button('导入存档 (.json)', () => upload.click(), 'upload'), upload); view.body.append(transfers);
  }; draw();
}
