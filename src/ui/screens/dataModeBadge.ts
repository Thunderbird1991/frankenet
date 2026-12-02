import { badgeDescription, badgeText, type BadgeState } from '../dataMode';

/** Anything with a current state and a way to listen. The DataModeMonitor fits. */
export interface BadgeSource {
  readonly state: BadgeState;
  subscribe(fn: (s: BadgeState) => void): () => void;
}

/** Small inline icons, so the mode is never shown by colour alone. */
const ICONS: Readonly<Record<string, string>> = {
  live: '<circle cx="8" cy="8" r="5" fill="currentColor"/>',
  cached: '<rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor"/>',
  ghost:
    '<path d="M3 14V7a5 5 0 0 1 10 0v7l-2-1.5L9.5 14 8 12.5 6.5 14 5 12.5z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="6.2" cy="7.2" r="0.9" fill="currentColor"/><circle cx="9.8" cy="7.2" r="0.9" fill="currentColor"/>',
  checking: '<circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 2.5"/>',
  'no-data': '<circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 12.5l9-9" stroke="currentColor" stroke-width="1.8"/>',
};

function iconKey(s: BadgeState): string {
  if (s.kind === 'mode') return s.mode.toLowerCase();
  return s.kind;
}

/**
 * The data-mode badge: icon plus text, with the source and capture time in its tooltip and
 * accessible name. Reusable: later specs mount it in the in-game HUD with their own source.
 * It uses the body font, never the display font.
 */
export interface DataModeBadgeOptions {
  /** Replaces the label for a state. Return null to keep the default text. The tooltip is unchanged. */
  label?: (s: BadgeState) => string | null;
}

export class DataModeBadge {
  readonly element: HTMLDivElement;
  private readonly icon: HTMLSpanElement;
  private readonly label: HTMLSpanElement;
  private readonly unsubscribe: () => void;
  private readonly labelFor: (s: BadgeState) => string | null;

  constructor(source: BadgeSource, doc: Document = document, options: DataModeBadgeOptions = {}) {
    this.labelFor = options.label ?? (() => null);
    const el = doc.createElement('div');
    el.className = 'fn-badge';
    el.setAttribute('role', 'status');
    this.icon = doc.createElement('span');
    this.icon.className = 'fn-badge-icon';
    this.icon.setAttribute('aria-hidden', 'true');
    this.label = doc.createElement('span');
    this.label.className = 'fn-badge-text';
    el.append(this.icon, this.label);
    this.element = el;
    this.render(source.state);
    this.unsubscribe = source.subscribe((s) => this.render(s));
  }

  dispose(): void {
    this.unsubscribe();
    this.element.remove();
  }

  private render(s: BadgeState): void {
    const el = this.element;
    el.dataset['kind'] = s.kind === 'mode' ? s.mode.toLowerCase() : s.kind;
    this.label.textContent = this.labelFor(s) ?? badgeText(s);
    this.icon.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" focusable="false">${ICONS[iconKey(s)] ?? ''}</svg>`;
    const description = badgeDescription(s);
    el.title = description;
    el.setAttribute('aria-label', description);
  }
}
