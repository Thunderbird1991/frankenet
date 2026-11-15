import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalCache, createMemoryStorage } from '../localCache';
import type { StorageLike } from '../localCache';
import { nameFromFileName, parseSnapshotFile, snapshotKey } from '../snapshot';

const T1 = '2026-01-01T00:00:00.000Z';
const T2 = '2026-01-02T00:00:00.000Z';
const entry = (capturedAt = T1, raw: unknown = { payload: 'mechanics-a' }) => ({ source: 'mechanics-source', capturedAt, raw });

describe('snapshotKey', () => {
  it('builds frankenet:v1:<adapterId>:<queryKey>', () => {
    expect(snapshotKey('mechanics-adapter', 'q|1')).toBe('frankenet:v1:mechanics-adapter:q|1');
  });
});

describe('parseSnapshotFile', () => {
  const base = { name: 'mechanics-x', source: 'mechanics-src', capturedAt: T1, provenance: 'CACHED_SNAPSHOT', raw: { a: 1 } };

  it('accepts a full snapshot', () => {
    expect(parseSnapshotFile(base)).toEqual({ ok: true, value: base });
  });
  it('accepts the capture-ghosts shape and takes the name from the file name', () => {
    const { name: _n, ...noName } = base;
    const r = parseSnapshotFile(noName, 'data/cache/ghosts/nightly/2026-11-15T12-00-00-000Z__ripestat-rpki-AS13335.json');
    expect(r.ok && r.value.name).toBe('ripestat-rpki-AS13335');
  });
  it('rejects a missing name without a usable file name', () => {
    const { name: _n, ...noName } = base;
    expect(parseSnapshotFile(noName).ok).toBe(false);
    expect(parseSnapshotFile(noName, 'nodoubleunderscore.json').ok).toBe(false);
  });
  it('keeps raw null and optional fields', () => {
    const r = parseSnapshotFile({ ...base, raw: null, schemaVersion: 1, httpStatus: 200 });
    expect(r).toMatchObject({ ok: true, value: { raw: null, schemaVersion: 1, httpStatus: 200 } });
  });
  it.each([
    ['not an object', 'x'],
    ['array', []],
    ['null', null],
    ['missing capturedAt', { ...base, capturedAt: undefined }],
    ['capturedAt without Z', { ...base, capturedAt: '2026-01-01T00:00:00+02:00' }],
    ['capturedAt garbage', { ...base, capturedAt: 'yesterday' }],
    ['bad provenance', { ...base, provenance: 'LIVE_STREAM' }],
    ['missing source', { ...base, source: undefined }],
    ['missing raw', { name: 'n', source: 's', capturedAt: T1, provenance: 'CACHED_SNAPSHOT' }],
    ['bad schemaVersion', { ...base, schemaVersion: 2 }],
    ['bad httpStatus', { ...base, httpStatus: '200' }],
  ])('rejects %s', (_label, input) => {
    expect(parseSnapshotFile(input).ok).toBe(false);
  });
});

describe('nameFromFileName', () => {
  it('reads the part after the first __', () => {
    expect(nameFromFileName('a/b/2026__x__y.json')).toBe('x__y');
    expect(nameFromFileName('plain.json')).toBeNull();
    expect(nameFromFileName('stamp__.json')).toBeNull();
  });
});

describe('createLocalCache', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round trips an entry and keeps capturedAt', () => {
    const c = createLocalCache(createMemoryStorage());
    expect(c.set('mechanics', 'k', entry())).toBe(true);
    expect(c.get('mechanics', 'k')).toEqual(entry());
  });

  it('returns a stale entry unchanged', () => {
    const c = createLocalCache(createMemoryStorage());
    c.set('mechanics', 'k', entry('2000-01-01T00:00:00.000Z'));
    expect(c.get('mechanics', 'k')?.capturedAt).toBe('2000-01-01T00:00:00.000Z');
  });

  it('misses on an absent key', () => {
    expect(createLocalCache(createMemoryStorage()).get('mechanics', 'nope')).toBeNull();
  });

  it('deletes corrupt JSON and treats it as a miss', () => {
    const s = createMemoryStorage();
    s.setItem(snapshotKey('mechanics', 'k'), '{not json');
    const c = createLocalCache(s);
    expect(c.get('mechanics', 'k')).toBeNull();
    expect(s.getItem(snapshotKey('mechanics', 'k'))).toBeNull();
  });

  it('deletes an entry missing capturedAt', () => {
    const s = createMemoryStorage();
    s.setItem(snapshotKey('mechanics', 'k'), JSON.stringify({ source: 's', raw: {} }));
    const c = createLocalCache(s);
    expect(c.get('mechanics', 'k')).toBeNull();
    expect(s.length).toBe(0);
  });

  it('survives storage that throws on every call', () => {
    const boom = (): never => {
      throw new Error('SecurityError');
    };
    const s: StorageLike = {
      getItem: boom,
      setItem: boom,
      removeItem: boom,
      key: boom,
      get length(): number {
        return boom();
      },
    };
    const c = createLocalCache(s);
    expect(c.get('mechanics', 'k')).toBeNull();
    expect(c.set('mechanics', 'k', entry())).toBe(false);
  });

  it('falls back to memory when accessing localStorage throws', () => {
    vi.stubGlobal('localStorage', undefined);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    try {
      const c = createLocalCache();
      expect(c.set('mechanics', 'k', entry())).toBe(true);
      expect(c.get('mechanics', 'k')).toEqual(entry());
    } finally {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('evicts the oldest 10 on one quota error, then retries', () => {
    const inner = createMemoryStorage();
    for (let i = 0; i < 12; i++) {
      // i = 0 is oldest
      const day = String(i + 1).padStart(2, '0');
      inner.setItem(snapshotKey('mechanics', `old${i}`), JSON.stringify(entry(`2026-02-${day}T00:00:00.000Z`)));
    }
    inner.setItem('other-app-key', 'keep');
    let failNext = true;
    const s: StorageLike = {
      getItem: (k) => inner.getItem(k),
      removeItem: (k) => inner.removeItem(k),
      key: (i) => inner.key(i),
      get length() {
        return inner.length;
      },
      setItem(k, v) {
        if (failNext) {
          failNext = false;
          throw new DOMException('full', 'QuotaExceededError');
        }
        inner.setItem(k, v);
      },
    };
    const c = createLocalCache(s);
    expect(c.set('mechanics', 'new', entry(T2))).toBe(true);
    expect(c.get('mechanics', 'new')).toEqual(entry(T2));
    expect(inner.getItem(snapshotKey('mechanics', 'old0'))).toBeNull();
    expect(inner.getItem(snapshotKey('mechanics', 'old9'))).toBeNull();
    expect(inner.getItem(snapshotKey('mechanics', 'old10'))).not.toBeNull();
    expect(inner.getItem(snapshotKey('mechanics', 'old11'))).not.toBeNull();
    expect(inner.getItem('other-app-key')).toBe('keep');
  });

  it('drops the write when the retry also fails', () => {
    const inner = createMemoryStorage();
    let calls = 0;
    const s: StorageLike = {
      getItem: (k) => inner.getItem(k),
      removeItem: (k) => inner.removeItem(k),
      key: (i) => inner.key(i),
      get length() {
        return inner.length;
      },
      setItem() {
        calls++;
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    expect(createLocalCache(s).set('mechanics', 'k', entry())).toBe(false);
    expect(calls).toBe(2);
  });
});
