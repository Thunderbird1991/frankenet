import { ClayButton } from '../clayButton';
import type { SettingsStore } from '../settings';
import { SubtitleBar } from '../subtitleBar';
import { BUTTONS } from '../strings';

/**
 * The layer over the game. It is transparent and lets clicks through to the canvas, so pointer
 * lock still starts on a click. It holds the subtitle bar and a SETTINGS button that shows only
 * while pointer lock is off.
 */
export class GameOverlay {
  readonly element: HTMLElement;
  readonly subtitles: SubtitleBar;
  private readonly settings: ClayButton;
  private readonly holder: HTMLDivElement;

  constructor(
    settingsStore: SettingsStore,
    onSettings: () => void,
    doc: Document = document,
  ) {
    const el = doc.createElement('div');
    el.className = 'fn-game-overlay';

    this.subtitles = new SubtitleBar(settingsStore, doc);

    this.holder = doc.createElement('div');
    this.holder.className = 'fn-game-settings';
    this.settings = new ClayButton({ label: BUTTONS.settings, onActivate: onSettings }, doc);
    this.holder.appendChild(this.settings.element);

    el.append(this.subtitles.element, this.holder);
    this.element = el;
    this.setLocked(false);
  }

  /** The SETTINGS button is hidden while pointer lock is active. */
  setLocked(locked: boolean): void {
    this.holder.hidden = locked;
  }

  focusSettings(): void {
    this.settings.focus();
  }

  dispose(): void {
    this.subtitles.dispose();
    this.settings.destroy();
    this.element.remove();
  }
}
