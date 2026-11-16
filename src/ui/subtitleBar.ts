import type { SettingsStore } from './settings';
import { SubtitleController, type SubtitleLine, type SubtitleSink } from './subtitles';

/** The Doctor's subtitle bar: bottom centre, at most 2 lines, aria-live, never blocks the pointer. */
export class SubtitleBar {
  readonly element: HTMLDivElement;
  private readonly speaker: HTMLSpanElement;
  private readonly text: HTMLSpanElement;
  private readonly controller: SubtitleController;
  private readonly unsubscribe: () => void;

  constructor(settings: SettingsStore, doc: Document = document) {
    const el = doc.createElement('div');
    el.className = 'fn-subtitles';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    this.speaker = doc.createElement('span');
    this.speaker.className = 'fn-subtitles-speaker';
    this.text = doc.createElement('span');
    this.text.className = 'fn-subtitles-text';
    el.append(this.speaker, this.text);
    this.element = el;

    const sink: SubtitleSink = {
      setPage: (speaker, lines) => {
        this.speaker.textContent = `${speaker}: `;
        this.text.textContent = lines.join('\n');
        el.hidden = false;
      },
      clear: () => {
        el.hidden = true;
        this.speaker.textContent = '';
        this.text.textContent = '';
      },
    };
    this.controller = new SubtitleController({
      settings,
      sink,
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
    this.unsubscribe = settings.subscribe(() => this.controller.settingsChanged());
  }

  /** Resolves after the last page, or at once when nothing is shown. */
  show(line: SubtitleLine): Promise<void> {
    return this.controller.show(line);
  }

  clear(): void {
    this.controller.clear();
  }

  dispose(): void {
    this.unsubscribe();
    this.controller.clear();
    this.element.remove();
  }
}
