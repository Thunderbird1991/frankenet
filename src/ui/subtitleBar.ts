import type { SettingsStore } from './settings';
import { SubtitleController, type SubtitleLine, type SubtitleSink } from './subtitles';

/** Bottom cards and panels the bar must not cover: Floor 1 Hop card, Finale hold bar and ticker, and every dialog panel. */
const CARD_SELECTOR = '.fn-floor1-card, .fn-finale-hold, .fn-finale-ticker, .fn-finale-result, .fn-panel, .fn-finale-autopsy, .fn-finale-alert';

/** The Doctor's subtitle bar: bottom centre, at most 2 lines, aria-live, never blocks the pointer. */
export class SubtitleBar {
  readonly element: HTMLDivElement;
  private readonly speaker: HTMLSpanElement;
  private readonly text: HTMLSpanElement;
  private readonly controller: SubtitleController;
  private readonly unsubscribe: () => void;
  private watch: ReturnType<typeof setInterval> | null = null;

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
        this.avoidCards();
        // Cards open and close while a page is up, so look again a few times a second (not per frame).
        this.watch ??= setInterval(() => this.avoidCards(), 250);
      },
      clear: () => {
        if (this.watch !== null) clearInterval(this.watch);
        this.watch = null;
        el.hidden = true;
        el.style.removeProperty('bottom');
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

  /**
   * Lifts the bar above any visible card or panel it would cover (Hop card, Finale hold bar and ticker, dialogs).
   * When there is no room above the card, the bar stays at its normal place.
   */
  private avoidCards(): void {
    const el = this.element;
    const doc = el.ownerDocument;
    const view = doc.defaultView;
    if (!view || el.hidden) return;
    el.style.removeProperty('bottom');
    const bar = el.getBoundingClientRect();
    if (bar.height === 0) return;
    const gap = 12;
    let lift = 0;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const card of doc.querySelectorAll<HTMLElement>(CARD_SELECTOR)) {
        if (card.hidden || el.contains(card)) continue;
        const r = card.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const top = bar.top - lift;
        const bottom = bar.bottom - lift;
        const overlaps = r.left < bar.right && r.right > bar.left && r.top < bottom + gap && r.bottom > top - gap;
        if (!overlaps) continue;
        const needed = bar.bottom - (r.top - gap);
        if (needed > lift) {
          lift = needed;
          moved = true;
        }
      }
      if (!moved) break;
    }
    if (lift <= 0) return;
    if (bar.top - lift < gap) return; // no room above the card: keep the normal place
    el.style.bottom = `calc(6% + ${Math.ceil(lift)}px)`;
  }

  dispose(): void {
    if (this.watch !== null) clearInterval(this.watch);
    this.watch = null;
    this.unsubscribe();
    this.controller.clear();
    this.element.remove();
  }
}
