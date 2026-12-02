import type { StorageLike } from '../engine/sensitivity';

export interface AudioSettings {
  /** 0 to 1. */
  master: number;
  /** 0 to 1. */
  ambience: number;
  /** 0 to 1. */
  effects: number;
  muted: boolean;
}

export const AUDIO_DEFAULTS: Readonly<AudioSettings> = Object.freeze({
  master: 0.7,
  ambience: 0.4,
  effects: 0.8,
  muted: false,
});

export const AUDIO_STORAGE_KEY = 'frankenet.settings.audio';

function volume(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : fallback;
}

/** Reads the saved JSON. Anything missing or invalid falls back to the default for that field. */
export function parseAudioSettings(raw: string | null): AudioSettings {
  const out: AudioSettings = { ...AUDIO_DEFAULTS };
  if (raw === null) return out;
  try {
    const j: unknown = JSON.parse(raw);
    if (j && typeof j === 'object') {
      const o = j as Record<string, unknown>;
      out.master = volume(o['master'], out.master);
      out.ambience = volume(o['ambience'], out.ambience);
      out.effects = volume(o['effects'], out.effects);
      if (typeof o['muted'] === 'boolean') out.muted = o['muted'];
    }
  } catch {
    // Corrupt data: keep the defaults.
  }
  return out;
}

type Listener = (s: Readonly<AudioSettings>) => void;

/** Master, ambience and effects volume plus the mute toggle. Saved in localStorage. A storage failure never throws. */
export class AudioSettingsStore {
  private current: AudioSettings;
  private readonly listeners = new Set<Listener>();

  constructor(private readonly storage: StorageLike | null) {
    let raw: string | null = null;
    try {
      raw = storage ? storage.getItem(AUDIO_STORAGE_KEY) : null;
    } catch {
      raw = null;
    }
    this.current = parseAudioSettings(raw);
  }

  get(): Readonly<AudioSettings> {
    return { ...this.current };
  }

  set(patch: Partial<AudioSettings>): void {
    const next = { ...this.current };
    for (const k of ['master', 'ambience', 'effects'] as const) {
      const v = patch[k];
      if (typeof v === 'number' && Number.isFinite(v)) next[k] = Math.min(1, Math.max(0, v));
    }
    if (typeof patch.muted === 'boolean') next.muted = patch.muted;
    const changed = (Object.keys(next) as Array<keyof AudioSettings>).some((k) => next[k] !== this.current[k]);
    this.current = next;
    if (!changed) return;
    try {
      this.storage?.setItem(AUDIO_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the in-memory value.
    }
    for (const fn of [...this.listeners]) fn(this.get());
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
