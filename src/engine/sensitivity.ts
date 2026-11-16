import { CONFIG } from './config';

/**
 * Parses a stored or typed sensitivity. Numbers and numeric strings inside
 * [min, max] are returned as is. Anything else returns the default (not a clamp).
 */
export function parseSensitivity(raw: unknown): number {
  const { min, max, default: def } = CONFIG.sensitivity;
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

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export class SensitivityStore {
  private current: number = CONFIG.sensitivity.default;

  /** `storage` is null when localStorage itself is unavailable. */
  constructor(private readonly storage: StorageLike | null) {
    if (storage) {
      try {
        this.current = parseSensitivity(storage.getItem(CONFIG.sensitivity.storageKey));
      } catch {
        this.current = CONFIG.sensitivity.default;
      }
    }
  }

  get value(): number {
    return this.current;
  }

  /** Clamps into range, ignores NaN, never throws. */
  set(v: number): void {
    if (typeof v !== 'number' || Number.isNaN(v)) return;
    const { min, max } = CONFIG.sensitivity;
    this.current = Math.min(max, Math.max(min, v));
    if (!this.storage) return;
    try {
      this.storage.setItem(CONFIG.sensitivity.storageKey, String(this.current));
    } catch {
      // Keep the in-memory value.
    }
  }
}
