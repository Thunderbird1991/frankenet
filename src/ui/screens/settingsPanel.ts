import type { AudioSettings, AudioSettingsStore } from '../../audio';
import { CONFIG } from '../../engine/config';
import type { BrightnessStore } from '../../engine/brightness';
import type { SensitivityStore } from '../../engine/sensitivity';
import { ClayButton } from '../clayButton';
import type { SettingsStore } from '../settings';
import { BUTTONS, SETTINGS } from '../strings';
import { ClaySwitch } from './switch';

const FOCUSABLE = 'button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])';

type VolumeKey = 'master' | 'ambience' | 'effects';

export interface SettingsPanelDeps {
  settings: SettingsStore;
  sensitivity: SensitivityStore;
  /** The Brightness slider shows only when given. */
  brightness?: BrightnessStore;
  /** The master, ambience and effects volume sliders and the mute switch show only when given. */
  audio?: AudioSettingsStore;
  onClose(): void;
}

/**
 * The accessibility settings dialog: subtitles, reduce flashing, mouse sensitivity.
 * Focus moves in on open, stays inside, Escape closes, and focus returns to the opener.
 * The sensitivity slider writes the engine's own SensitivityStore, so the value applies on
 * the next mouse movement, also in the game.
 */
export class SettingsPanel {
  readonly element: HTMLElement;
  private readonly subtitles: ClaySwitch;
  private readonly flashing: ClaySwitch;
  private readonly close: ClayButton;
  private readonly range: HTMLInputElement;
  private readonly value: HTMLOutputElement;
  private brightRange: HTMLInputElement | null = null;
  private brightValue: HTMLOutputElement | null = null;
  private opener: HTMLElement | null = null;
  private muteSwitch: ClaySwitch | null = null;
  private readonly volumes: Array<{ key: VolumeKey; range: HTMLInputElement; value: HTMLOutputElement }> = [];
  private unsubscribeAudio: (() => void) | null = null;
  private readonly unsubscribe: () => void;
  private readonly onKey: (e: KeyboardEvent) => void;

  constructor(
    private readonly deps: SettingsPanelDeps,
    private readonly doc: Document = document,
  ) {
    const wrap = doc.createElement('div');
    wrap.className = 'fn-modal-backdrop';

    const dialog = doc.createElement('div');
    dialog.className = 'fn-panel fn-settings';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const titleId = 'fn-settings-title';
    dialog.setAttribute('aria-labelledby', titleId);

    const h = doc.createElement('h2');
    h.id = titleId;
    h.className = 'fn-panel-title';
    h.textContent = SETTINGS.title;

    const s = deps.settings.get();
    this.subtitles = new ClaySwitch(doc, SETTINGS.subtitles, s.subtitles, (next) => deps.settings.set({ subtitles: next }));
    this.flashing = new ClaySwitch(doc, SETTINGS.reduceFlashing, s.reduceFlashing, (next) => deps.settings.set({ reduceFlashing: next }));

    const row = doc.createElement('div');
    row.className = 'fn-row';
    const label = doc.createElement('label');
    label.textContent = SETTINGS.sensitivity;
    label.htmlFor = 'fn-sensitivity';
    this.range = doc.createElement('input');
    this.range.id = 'fn-sensitivity';
    this.range.type = 'range';
    this.range.min = String(CONFIG.sensitivity.min);
    this.range.max = String(CONFIG.sensitivity.max);
    this.range.step = '0.1';
    this.value = doc.createElement('output');
    this.value.htmlFor.add('fn-sensitivity');
    this.value.className = 'fn-range-value';
    row.append(label, this.range, this.value);

    const brightRow = deps.brightness ? this.buildBrightnessRow(doc) : null;

    this.close = new ClayButton({ label: BUTTONS.close, onActivate: () => deps.onClose() }, doc);

    dialog.append(h, this.subtitles.element, this.flashing.element, row);
    if (brightRow) dialog.append(brightRow);
    if (deps.audio) {
      const audio = deps.audio;
      dialog.append(
        this.buildVolumeRow(doc, 'master', SETTINGS.masterVolume),
        this.buildVolumeRow(doc, 'ambience', SETTINGS.ambienceVolume),
        this.buildVolumeRow(doc, 'effects', SETTINGS.effectsVolume),
      );
      const mute = new ClaySwitch(doc, SETTINGS.mute, audio.get().muted, (next) => audio.set({ muted: next }));
      this.muteSwitch = mute;
      dialog.append(mute.element);
      this.unsubscribeAudio = audio.subscribe((now) => this.renderAudio(now));
    }
    dialog.append(this.close.element);
    wrap.appendChild(dialog);
    this.element = wrap;

    this.renderRange();
    this.range.addEventListener('input', this.onInput);
    this.unsubscribe = deps.settings.subscribe((now) => {
      this.subtitles.set(now.subtitles);
      this.flashing.set(now.reduceFlashing);
    });

    this.onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        deps.onClose();
      } else if (e.key === 'Tab') {
        this.trap(e, dialog);
      }
    };
    doc.addEventListener('keydown', this.onKey, true);
  }

  /** Moves focus into the dialog. Remember the opener so focus can return to it. */
  activate(opener: HTMLElement | null = this.doc.activeElement as HTMLElement | null): void {
    this.opener = opener;
    this.subtitles.focus();
  }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKey, true);
    this.range.removeEventListener('input', this.onInput);
    this.brightRange?.removeEventListener('input', this.onBrightInput);
    for (const v of this.volumes) v.range.removeEventListener('input', this.onVolumeInput);
    this.unsubscribeAudio?.();
    this.muteSwitch?.dispose();
    this.unsubscribe();
    this.subtitles.dispose();
    this.flashing.dispose();
    this.close.destroy();
    this.element.remove();
    // Focus goes back to where it was, when that element is still in the page.
    if (this.opener && this.opener.isConnected) this.opener.focus();
  }

  private readonly onInput = (): void => {
    const v = Number.parseFloat(this.range.value);
    this.deps.sensitivity.set(v);
    this.renderRange();
  };

  /** The Brightness row: a slider from CONFIG.brightness.min to max. The store saves it in localStorage. */
  private buildBrightnessRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'fn-row';
    const label = doc.createElement('label');
    label.textContent = SETTINGS.brightness;
    label.htmlFor = 'fn-brightness';
    const range = doc.createElement('input');
    range.id = 'fn-brightness';
    range.type = 'range';
    range.min = String(CONFIG.brightness.min);
    range.max = String(CONFIG.brightness.max);
    range.step = '0.05';
    const value = doc.createElement('output');
    value.htmlFor.add('fn-brightness');
    value.className = 'fn-range-value';
    row.append(label, range, value);
    this.brightRange = range;
    this.brightValue = value;
    range.addEventListener('input', this.onBrightInput);
    this.renderBrightness();
    return row;
  }

  private readonly onBrightInput = (): void => {
    if (!this.brightRange || !this.deps.brightness) return;
    this.deps.brightness.set(Number.parseFloat(this.brightRange.value));
    this.renderBrightness();
  };

  /** One volume row: a slider from 0 to 100 percent. The store keeps 0 to 1 and saves it in localStorage. */
  private buildVolumeRow(doc: Document, key: VolumeKey, text: string): HTMLElement {
    const id = `fn-volume-${key}`;
    const row = doc.createElement('div');
    row.className = 'fn-row';
    const label = doc.createElement('label');
    label.textContent = text;
    label.htmlFor = id;
    const range = doc.createElement('input');
    range.id = id;
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.step = '5';
    range.dataset['volume'] = key;
    const value = doc.createElement('output');
    value.htmlFor.add(id);
    value.className = 'fn-range-value';
    row.append(label, range, value);
    this.volumes.push({ key, range, value });
    range.addEventListener('input', this.onVolumeInput);
    this.renderAudio(this.deps.audio?.get());
    return row;
  }

  private readonly onVolumeInput = (e: Event): void => {
    const audio = this.deps.audio;
    const target = e.target as HTMLInputElement | null;
    const key = target?.dataset['volume'] as VolumeKey | undefined;
    if (!audio || !target || !key) return;
    const patch: Partial<AudioSettings> = {};
    patch[key] = Number.parseFloat(target.value) / 100;
    audio.set(patch);
  };

  private renderAudio(now: Readonly<AudioSettings> | undefined): void {
    if (!now) return;
    for (const v of this.volumes) {
      const percent = Math.round(now[v.key] * 100);
      v.range.value = String(percent);
      v.range.setAttribute('aria-valuetext', `${percent}%`);
      v.value.textContent = `${percent}%`;
    }
    this.muteSwitch?.set(now.muted);
  }

  private renderBrightness(): void {
    const store = this.deps.brightness;
    if (!store || !this.brightRange || !this.brightValue) return;
    this.brightRange.value = String(store.value);
    this.brightRange.setAttribute('aria-valuetext', store.value.toFixed(2));
    this.brightValue.textContent = store.value.toFixed(2);
  }

  private renderRange(): void {
    const v = this.deps.sensitivity.value;
    this.range.value = String(v);
    this.range.setAttribute('aria-valuetext', v.toFixed(1));
    this.value.textContent = v.toFixed(1);
  }

  private trap(e: KeyboardEvent, dialog: HTMLElement): void {
    const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => !n.hasAttribute('disabled'));
    if (items.length === 0) return;
    const first = items[0] as HTMLElement;
    const last = items[items.length - 1] as HTMLElement;
    const active = this.doc.activeElement;
    if (!dialog.contains(active)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

