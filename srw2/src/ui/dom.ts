import { icon, type IconName } from './icons';
export const escapeHtml = (value: unknown): string => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function button(label: string, action: () => void, glyph?: IconName, disabled = false, className = ''): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button'; node.className = `tactical-btn ${className}`; node.disabled = disabled;
  node.innerHTML = `${glyph ? icon(glyph) : ''}<span>${escapeHtml(label)}</span>`;
  node.addEventListener('click', action); return node;
}
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag); node.className = className;
  if (text !== undefined) node.textContent = text; return node;
}
export function portrait(src: string, alt: string, className = ''): HTMLImageElement {
  const node = element('img', className); node.src = src; node.alt = alt; node.loading = 'lazy';
  node.onerror = () => { node.onerror = null; node.src = `${import.meta.env.BASE_URL}assets/img/undefined.png`; }; return node;
}
export interface ModalHandle { body: HTMLDivElement; footer: HTMLElement; close: () => void }
export function modal(title: string, onClose?: () => void, dismissible = true): ModalHandle {
  const previous = document.activeElement;
  const scrim = element('div', 'modal-scrim'); const panel = element('section', 'modal-panel');
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', title); panel.tabIndex = -1;
  const heading = element('header', 'modal-heading'); heading.append(element('h2', '', title));
  const body = element('div', 'modal-body');
  const footer = element('footer', 'modal-footer');
  let closed = false;
  const close = () => {
    if (closed) return; closed = true; scrim.remove(); document.removeEventListener('keydown', keydown);
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); onClose?.();
  };
  const keydown = (event: KeyboardEvent) => {
    if (scrim !== [...document.querySelectorAll('.modal-scrim')].at(-1)) return;
    if (event.key === 'Escape' && dismissible) { event.preventDefault(); close(); }
    if (event.key === 'Tab') {
      const items = [...panel.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([hidden]):not(:disabled),select:not(:disabled),summary,[tabindex="0"]')];
      const first = items[0]; const last = items.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (!panel.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  if (dismissible) {
    const exit = button('', close, 'close', false, 'icon-button modal-close');
    exit.setAttribute('aria-label', '关闭弹窗'); exit.title = '关闭';
    heading.append(exit);
    scrim.addEventListener('click', event => { if (event.target === scrim) close(); });
  }
  panel.append(heading, body, footer); scrim.append(panel); document.body.append(scrim);
  document.addEventListener('keydown', keydown); panel.focus(); return { body, footer, close };
}
export function confirmAction(title: string, message: string): Promise<boolean> {
  return new Promise(resolve => {
    const view = modal(title, () => resolve(false)); view.body.append(element('p', 'confirm-copy', message));
    const actions = element('div', 'action-grid');
    actions.append(button('取消', view.close, 'back'), button('确认', () => { resolve(true); view.close(); }, 'check', false, 'primary'));
    view.footer.append(actions);
  });
}
export function notify(message: string): void {
  document.querySelector('.toast')?.remove(); const node = element('div', 'toast', message);
  node.setAttribute('role', 'status'); document.body.append(node); window.setTimeout(() => node.remove(), 3500);
}
export const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
