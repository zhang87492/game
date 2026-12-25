export type IconName = 'crest' | 'play' | 'map' | 'save' | 'settings' | 'next' | 'skip' | 'plus' | 'minus' | 'center' | 'menu' | 'weapon' | 'spirit' | 'undo' | 'wait' | 'transform' | 'launch' | 'talk' | 'close' | 'back' | 'download' | 'upload' | 'check' | 'chevron';
const paths: Record<IconName, string> = {
  crest: '<path d="M12 2 21 6v7l-9 9-9-9V6Z"/><path d="m7 8 5 3 5-3M7 8v6l5 4 5-4V8M12 11v7"/>',
  play: '<path d="m9 5 11 7-11 7Z"/>', map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16M15 5v16"/>',
  save: '<path d="M4 3h13l3 3v15H4ZM8 3v6h8V3M8 21v-8h8v8"/>',
  settings: '<path d="m9 3-1 3-3 1-2 4 2 3 1 4 4 1 3 2 4-2 1-4 3-3-2-4-3-1-2-4Z"/><circle cx="12" cy="12" r="3"/>',
  next: '<path d="m4 5 9 7-9 7ZM17 5v14"/>', skip: '<path d="m4 6 7 6-7 6ZM13 6l7 6-7 6Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  center: '<circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', weapon: '<path d="m4 20 4-4M6 14 16 4h5v5L11 19ZM4 12l8 8"/>',
  spirit: '<path d="m13 2-9 12h7l-1 8 10-13h-7Z"/>', undo: '<path d="m9 4-6 6 6 6M3 10h11a6 6 0 0 1 0 12"/>',
  wait: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 3"/>', transform: '<path d="M4 8h15l-4-4M20 16H5l4 4M4 8v5M20 16v-5"/>',
  launch: '<path d="m6 14 6-12 6 12-6-3ZM6 17v4M12 15v7M18 17v4"/>', talk: '<path d="M3 3h18v13H9l-6 5ZM7 8h10M7 12h6"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>', back: '<path d="m14 4-8 8 8 8"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>', upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  check: '<path d="M5 12.5 9.5 17 19 7.5"/>', chevron: '<path d="m9 6 6 6-6 6"/>',
};
export function icon(name: IconName): string {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
