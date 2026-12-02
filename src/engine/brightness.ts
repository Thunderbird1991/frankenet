import { CONFIG } from './config';
import type { StorageLike } from './sensitivity';

/**
 * Parses a stored or typed brightness. Numbers and numeric strings inside [min, max] are returned as is.
 * Anything else returns the default (not a clamp), the same rule as the mouse sensitivity.
 */
export function parseBrightness(raw: unknown): number {
  const { min, max, default: def } = CONFIG.brightness;
  let n: number;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string') {
    const t = raw.trim();
    if (t === '') return def;
    n = Number(t);
  } else return def;
  if (!Number.isFinite(n) || n < min || n > max) return def;
  return n;
}

type Listener = (value: number) => void;

/** The Brightness setting. Saved in localStorage; a storage failure keeps the in-memory value and never throws. */
export class BrightnessStore {
  private current: number = CONFIG.brightness.default;
  private readonly listeners = new Set<Listener>();

  /** `storage` is null when localStorage itself is unavailable. */
  constructor(private readonly storage: StorageLike | null) {
    if (storage) {
      try {
        this.current = parseBrightness(storage.getItem(CONFIG.brightness.storageKey));
      } catch {
        this.current = CONFIG.brightness.default;
      }
    }
  }

  get value(): number {
    return this.current;
  }

  /** Clamps into range, ignores NaN, never throws. */
  set(v: number): void {
    if (typeof v !== 'number' || Number.isNaN(v)) return;
    const { min, max } = CONFIG.brightness;
    const next = Math.min(max, Math.max(min, v));
    const changed = next !== this.current;
    this.current = next;
    if (this.storage) {
      try {
        this.storage.setItem(CONFIG.brightness.storageKey, String(next));
      } catch {
        // Keep the in-memory value.
      }
    }
    if (changed) for (const fn of [...this.listeners]) fn(next);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
