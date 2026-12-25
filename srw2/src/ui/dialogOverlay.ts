import { getPilotAvatarPath } from '../data/catalog';
import type { GameSettings, TalkLine } from '../types/game';
import { button, element, modal, portrait } from './dom';
import { dialoguePresentation } from './presentation';

export class DialogOverlay {
  private finish: (() => void) | null = null;
  constructor(private settings: () => GameSettings) {}
  play(lines: TalkLine[]): Promise<void> {
    if (!lines.length) return Promise.resolve(); this.skip();
    return new Promise(resolve => {
      let index = 0; const view = modal('作战通讯', () => { this.finish = null; resolve(); });
      view.body.closest('.modal-scrim')?.classList.add('dialog-overlay');
      const draw = () => {
        const line = lines[index]; const presentation = dialoguePresentation(line, this.settings().localeMode);
        view.body.replaceChildren(); view.footer.replaceChildren();
        const heading = element('div', 'dialog-speaker');
        heading.append(
          portrait(getPilotAvatarPath(line.pilotId), presentation.speaker, 'pilot-avatar'),
          element('strong', '', presentation.speaker),
          element('span', 'badge num', `${index + 1} / ${lines.length}`),
        );
        const card = button(presentation.text, advance, undefined, false, 'dialog-line');
        card.setAttribute('aria-label', `${presentation.text}，点按下一句`);
        const actions = element('div', 'action-grid');
        actions.append(button('跳过对话', view.close, 'skip'), button(index + 1 === lines.length ? '继续' : '下一句', advance, 'chevron', false, 'primary'));
        view.body.append(heading, card);
        view.footer.append(actions);
      };
      const advance = () => { index++; if (index === lines.length) view.close(); else draw(); };
      this.finish = view.close; draw();
    });
  }
  skip(): void { this.finish?.(); }
}
