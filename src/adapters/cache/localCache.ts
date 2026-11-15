// localStorage cache with memory fallback. See .kiro/specs/data-layer/design.md section 6.1.

import { CACHE_KEY_PREFIX, isIsoUtc, snapshotKey } from './snapshot';

/** Minimal Storage surface we use. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

export interface CacheEntry {
  readonly source: string;
  readonly capturedAt: string; // ISO 8601 UTC, the time the data was captured, never the read time
  readonly raw: unknown;
}

export interface LocalCache {
  /** Returns the entry even when stale. A corrupt entry is deleted and reported as a miss. */
  get(adapterId: string, queryKey: string): CacheEntry | null;
  /** Returns false when the write was dropped. Never throws. */
  set(adapterId: string, queryKey: string, entry: CacheEntry): boolean;
}

const EVICT_COUNT = 10;

export function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

/** Access to `localStorage` can itself throw (private mode, blocked cookies). */
function resolveStorage(): StorageLike {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (s !== undefined && s !== null) {
      // Touch it once: some browsers throw only on first use.
      s.length;
      return s;
    }
  } catch {
    // fall through to memory
  }
  return createMemoryStorage();
}

function decode(text: string): CacheEntry | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o['source'] !== 'string' || !isIsoUtc(o['capturedAt']) || !('raw' in o)) return null;
  return { source: o['source'], capturedAt: o['capturedAt'], raw: o['raw'] };
}

export function createLocalCache(storage?: StorageLike): LocalCache {
  const store = storage ?? resolveStorage();

  function safeRemove(key: string): void {
    try {
      store.removeItem(key);
    } catch {
      // ignore
    }
  }

  /** Removes up to EVICT_COUNT oldest frankenet entries. Entries that cannot be read go first. */
  function evictOldest(): void {
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k !== null && k.startsWith(CACHE_KEY_PREFIX)) keys.push(k);
      }
      const dated = keys.map((k) => {
        let t = Number.NEGATIVE_INFINITY;
        try {
          const text = store.getItem(k);
          const e = text === null ? null : decode(text);
          if (e !== null) t = Date.parse(e.capturedAt);
        } catch {
          // unreadable: treated as oldest
        }
        return { k, t };
      });
      dated.sort((a, b) => a.t - b.t);
      for (const { k } of dated.slice(0, EVICT_COUNT)) safeRemove(k);
    } catch {
      // ignore
    }
  }

  return {
    get(adapterId, queryKey) {
      const key = snapshotKey(adapterId, queryKey);
      let text: string | null;
      try {
        text = store.getItem(key);
      } catch {
        return null;
      }
      if (text === null) return null;
      const entry = decode(text);
      if (entry === null) {
        safeRemove(key);
        return null;
      }
      return entry;
    },

    set(adapterId, queryKey, entry) {
      const key = snapshotKey(adapterId, queryKey);
      let text: string;
      try {
        text = JSON.stringify({ source: entry.source, capturedAt: entry.capturedAt, raw: entry.raw });
      } catch {
        return false;
      }
      try {
        store.setItem(key, text);
        return true;
      } catch {
        // Probably a quota error: evict the oldest 10 and retry once.
      }
      evictOldest();
      try {
        store.setItem(key, text);
        return true;
      } catch {
        return false;
      }
    },
  };
}
