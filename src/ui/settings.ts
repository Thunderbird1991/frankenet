import type { StorageLike } from '../engine/sensitivity';

export interface AppSettings {
  subtitles: boolean;
  reduceFlashing: boolean;
}

export const SETTINGS_KEYS = Object.freeze({
  subtitles: 'frankenet.settings.subtitles',
  reduceFlashing: 'frankenet.settings.reduceFlashing',
} as const);

/** Only the strings `true` and `false` are valid. Anything else is null (treated as missing). */
export function parseBool(raw: unknown): boolean | null {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return null;
}

type Listener = (s: Readonly<AppSettings>) => void;

/**
 * Subtitles and reduce-flashing settings. Mouse sensitivity is not here: it stays in the
 * engine's SensitivityStore. Storage failures keep the in-memory value and never throw.
 */
export class SettingsStore {
  private current: AppSettings;
  private readonly listeners = new Set<Listener>();

  constructor(
    private readonly storage: StorageLike | null,
    prefersReducedMotion: boolean,
  ) {
    this.current = {
      subtitles: this.read(SETTINGS_KEYS.subtitles) ?? true,
      reduceFlashing: this.read(SETTINGS_KEYS.reduceFlashing) ?? prefersReducedMotion,
    };
  }

  get(): Readonly<AppSettings> {
    return { ...this.current };
  }

  set(patch: Partial<AppSettings>): void {
    const next = { ...this.current };
    for (const k of ['subtitles', 'reduceFlashing'] as const) {
      const v = patch[k];
      if (typeof v !== 'boolean') continue;
      next[k] = v;
      this.write(SETTINGS_KEYS[k], v);
    }
    const changed = next.subtitles !== this.current.subtitles || next.reduceFlashing !== this.current.reduceFlashing;
    this.current = next;
    if (changed) for (const fn of [...this.listeners]) fn(this.get());
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private read(key: string): boolean | null {
    if (!this.storage) return null;
    try {
      return parseBool(this.storage.getItem(key));
    } catch {
      return null;
    }
  }

  private write(key: string, value: boolean): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(key, String(value));
    } catch {
      // Keep the in-memory value.
    }
  }
}

/** Red strobes become slow pulses when reduce flashing is on. */
export function lightFlashMode(s: Pick<AppSettings, 'reduceFlashing'>): 'strobe' | 'pulse' {
  return s.reduceFlashing ? 'pulse' : 'strobe';
}
