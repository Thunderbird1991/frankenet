import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BundledLoader, GhostManifest } from '../cache/bundled';
import type { SnapshotFile } from '../cache/snapshot';
import type { AdapterContext } from '../context';
import { createRisLiveStream, risGhostSnapshotName, RIS_SAMPLE_SNAPSHOT_NAME } from '../risLive';

// The sample is a real rrc00 capture written by scripts/capture-fixtures.mjs into data/cache/ris-live/.
const DIR = new URL('../../../data/cache/ris-live/', import.meta.url);
const sampleFile = readdirSync(DIR).find((f) => f.endsWith(`__${RIS_SAMPLE_SNAPSHOT_NAME}.json`)) as string;
const sample = JSON.parse(readFileSync(new URL(sampleFile, DIR), 'utf8')) as SnapshotFile & {
  raw: { ack: { offsetMs: number }; frames: { offsetMs: number; data: string }[] };
};
const NOTE = 'Sampled replay: every 50th update of a recorded rrc00 capture, played in a loop.';
const idOf = (text: string): string => (JSON.parse(text) as { data: { id: string } }).data.id;

function makeCtx(bundled: Partial<BundledLoader>): AdapterContext {
  const loader: BundledLoader = {
    find: async () => null,
    listGhostEvents: async () => [],
    findGhost: async () => null,
    ...bundled,
  };
  // No webSocket factory: every connect fails at once, so the stream reaches replay after its backoff.
  return {
    fetch: vi.fn() as unknown as typeof fetch,
    now: () => new Date(),
    cache: { get: () => null, set: () => false },
    bundled: loader,
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
  } as AdapterContext;
}

const sampleLoader: Partial<BundledLoader> = {
  find: async (name) => (name === RIS_SAMPLE_SNAPSHOT_NAME ? sample : null),
};

/** Starts a stream that has no socket, and runs its 1 s + 2 s + 4 s backoff until it is in replay. */
async function replayStream(ctx: AdapterContext, ghostEvent?: string) {
  const stream = createRisLiveStream(ghostEvent !== undefined ? { ghostEvent } : {}, ctx);
  stream.start();
  await vi.advanceTimersByTimeAsync(7_000);
  expect(stream.status()).toBe('replay');
  return stream;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the bundled sample', () => {
  it('is a real, bounded capture in the snapshot shape', () => {
    expect(sample.name).toBe('ris-live-rrc00-sample');
    expect(sample.provenance).toBe('CACHED_SNAPSHOT');
    expect(sample.source).toContain('wss://ris-live.ripe.net/v1/ws/');
    expect(Number.isNaN(Date.parse(sample.capturedAt))).toBe(false);
    expect(sample.raw.frames.length).toBeGreaterThan(100);
    expect(JSON.stringify(sample).length).toBeLessThan(400_000);
  });
});

describe('replay from the bundled snapshot', () => {
  it('pulses carry CACHED_SNAPSHOT, the snapshot source and the snapshot capturedAt', async () => {
    const stream = await replayStream(makeCtx(sampleLoader));
    expect(stream.readPulse(0)).toBeNull(); // nothing is due at offset 0
    const pulse = stream.readPulse(1_000);
    expect(pulse).not.toBeNull();
    expect(pulse?.provenance).toEqual({
      badge: 'CACHED_SNAPSHOT',
      source: sample.source,
      capturedAt: sample.capturedAt,
      note: NOTE, // the UI shows that the replay is a sample
    });
    expect(stream.stats().replayed).toBe(1);
    stream.close();
  });

  it('emits the newest frame whose recorded offset has been reached', async () => {
    const stream = await replayStream(makeCtx(sampleLoader));
    stream.readPulse(5_000); // starts the replay clock at 5 000 ms
    const base = sample.raw.ack.offsetMs;
    const dueBy = (rel: number) =>
      [...sample.raw.frames].filter((f) => f.offsetMs - base <= rel).pop() as { data: string };
    const first = stream.readPulse(5_250);
    expect(first?.update.id).toBe(idOf(dueBy(250).data));
    const second = stream.readPulse(5_500);
    expect(second?.update.id).toBe(idOf(dueBy(500).data));
    expect(second?.update.id).not.toBe(first?.update.id);
    stream.close();
  });

  it('returns at most 4 pulses per second, in recorded order, with no repeats', async () => {
    const stream = await replayStream(makeCtx(sampleLoader));
    const order = new Map(sample.raw.frames.map((f, i) => [idOf(f.data), i]));
    const times: number[] = [];
    const indexes: number[] = [];
    for (let ms = 0; ms < 20_000; ms += 16) {
      const p = stream.readPulse(ms);
      if (p !== null) {
        times.push(ms);
        indexes.push(order.get(p.update.id) as number);
      }
    }
    expect(times.length).toBeGreaterThan(40);
    expect(times.length).toBeLessThanOrEqual(80); // 4 per second over 20 s
    for (let i = 1; i < times.length; i++) {
      expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThanOrEqual(250);
      expect(indexes[i] as number).toBeGreaterThan(indexes[i - 1] as number);
    }
    stream.close();
  });

  it('loops, so a 30 s sample keeps producing pulses', async () => {
    const stream = await replayStream(makeCtx(sampleLoader));
    let pulsesAfterOnePass = 0;
    for (let ms = 0; ms < 70_000; ms += 50) {
      if (stream.readPulse(ms) !== null && ms > 35_000) pulsesAfterOnePass++;
    }
    expect(pulsesAfterOnePass).toBeGreaterThan(20);
    stream.close();
  });

  it('is never labelled LIVE_STREAM', async () => {
    const stream = await replayStream(makeCtx(sampleLoader));
    for (let ms = 0; ms < 5_000; ms += 100) {
      const p = stream.readPulse(ms);
      if (p !== null) expect(p.provenance.badge).not.toBe('LIVE_STREAM');
    }
    stream.close();
  });
});

describe('ghost replay', () => {
  // The frames are the real sample frames. The ghost wrapper is constructed here because no RIS Live
  // ghost capture exists yet, so the snapshot name and manifest are test data.
  const eventId = 'test-event';
  // Both objects carry the word "constructed", and they exist only in memory inside this file. The
  // boundaries test fails if that marker ever appears in a file under data/cache.
  const manifest: GhostManifest = { id: eventId, title: 'Constructed test event', occurredAt: '2021-10-04T15:40:00.000Z', snapshots: [risGhostSnapshotName(eventId)] };
  const ghostSnap: SnapshotFile = {
    ...sample,
    name: risGhostSnapshotName(eventId),
    source: 'constructed: test-only ghost wrapper around real rrc00 sample frames',
    provenance: 'HISTORICAL_GHOST',
    capturedAt: '2026-05-01T00:00:00.000Z',
  };

  it('uses HISTORICAL_GHOST with the manifest event and the ghost capturedAt', async () => {
    const ctx = makeCtx({
      ...sampleLoader,
      listGhostEvents: async () => [manifest],
      findGhost: async (id, name) => (id === eventId && name === risGhostSnapshotName(eventId) ? ghostSnap : null),
    });
    const stream = await replayStream(ctx, eventId);
    stream.readPulse(0); // the first read starts the replay clock
    const pulse = stream.readPulse(1_000);
    expect(pulse?.provenance).toEqual({
      badge: 'HISTORICAL_GHOST',
      source: ghostSnap.source,
      capturedAt: '2026-05-01T00:00:00.000Z',
      note: NOTE,
      ghostEvent: { id: eventId, title: 'Constructed test event', occurredAt: '2021-10-04T15:40:00.000Z' },
    });
    stream.close();
  });

  it('without a manifest the ghost is not used, and the bundled sample is labelled CACHED_SNAPSHOT', async () => {
    const ctx = makeCtx({ ...sampleLoader, findGhost: async () => ghostSnap, listGhostEvents: async () => [] });
    const stream = await replayStream(ctx, eventId);
    stream.readPulse(0);
    expect(stream.readPulse(1_000)?.provenance.badge).toBe('CACHED_SNAPSHOT');
    stream.close();
  });

  it('a ghost event with no ghost capture falls back to the CACHED_SNAPSHOT sample, and says so', async () => {
    const stream = await replayStream(makeCtx(sampleLoader), 'unknown-event');
    expect(stream.lastError()).toContain('no ghost capture for unknown-event');
    expect(stream.lastError()).toContain('replaying the bundled sample instead');
    stream.readPulse(0);
    expect(stream.readPulse(1_000)?.provenance.badge).toBe('CACHED_SNAPSHOT');
    expect(stream.readPulse(1_000)).toBeNull(); // throttled
    stream.close();
  });
});

describe('replay when data is missing or damaged', () => {
  it('with no snapshot at all, stays in replay, emits nothing and says why', async () => {
    const stream = await replayStream(makeCtx({}));
    expect(stream.readPulse(1_000)).toBeNull();
    expect(stream.lastError()).toContain('No RIS Live replay available');
    stream.close();
  });

  it('a loader that throws does not escape', async () => {
    const stream = await replayStream(
      makeCtx({
        find: async () => {
          throw new Error('disk gone');
        },
      }),
    );
    expect(stream.readPulse(1_000)).toBeNull();
    expect(stream.lastError()).toContain('disk gone');
    stream.close();
  });

  it('a snapshot that claims HISTORICAL_GHOST is not replayed as CACHED_SNAPSHOT', async () => {
    const stream = await replayStream(makeCtx({ find: async () => ({ ...sample, provenance: 'HISTORICAL_GHOST' }) }));
    expect(stream.readPulse(1_000)).toBeNull();
    stream.close();
  });

  it('mutated snapshot: malformed frames are skipped and counted', async () => {
    const real = sample.raw.frames[0]?.data as string;
    const mutated: SnapshotFile = {
      ...sample,
      raw: { ack: { offsetMs: 0 }, frames: [{ offsetMs: 0, data: real }, { offsetMs: 10, data: 'garbage' }] },
    };
    const stream = await replayStream(makeCtx({ find: async () => mutated }));
    stream.readPulse(0);
    const pulse = stream.readPulse(1_000);
    expect(pulse?.update.id).toBe(idOf(real)); // the garbage frame is newest, so it is skipped
    expect(stream.stats().malformed).toBe(1);
    stream.close();
  });

  it('mutated snapshot: without a sampling record the pulse carries no sampling note', async () => {
    const { sampling: _dropped, ...rest } = sample.raw as unknown as Record<string, unknown>;
    const stream = await replayStream(makeCtx({ find: async () => ({ ...sample, raw: rest }) }));
    stream.readPulse(0);
    const pulse = stream.readPulse(1_000);
    expect(pulse).not.toBeNull();
    expect(pulse?.provenance).not.toHaveProperty('note');
    stream.close();
  });

  it.each([
    ['no frames', { frames: [] }],
    ['frames not sorted', { frames: [{ offsetMs: 10, data: 'x' }, { offsetMs: 5, data: 'y' }] }],
    ['a frame without data', { frames: [{ offsetMs: 1 }] }],
  ])('mutated snapshot: %s gives no replay', async (_name, raw) => {
    const stream = await replayStream(makeCtx({ find: async () => ({ ...sample, raw }) }));
    expect(stream.readPulse(1_000)).toBeNull();
    expect(stream.lastError()).toContain('No RIS Live replay available');
    stream.close();
  });
});

describe('close', () => {
  it('stops replay pulses, leaves no timers and is safe to call twice', async () => {
    const stream = await replayStream(makeCtx(sampleLoader));
    stream.readPulse(0);
    expect(stream.readPulse(1_000)).not.toBeNull();
    stream.close();
    expect(stream.status()).toBe('closed');
    expect(stream.readPulse(5_000)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => stream.close()).not.toThrow();
    expect(stream.status()).toBe('closed');
  });

  it('a replay load that finishes after close() is ignored', async () => {
    let release: (s: SnapshotFile | null) => void = () => undefined;
    const slow = new Promise<SnapshotFile | null>((resolve) => {
      release = resolve;
    });
    const ctx = makeCtx({ find: () => slow });
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    await vi.advanceTimersByTimeAsync(7_000);
    expect(stream.status()).toBe('replay');
    stream.close();
    release(sample);
    await vi.advanceTimersByTimeAsync(0);
    expect(stream.status()).toBe('closed');
    expect(stream.readPulse(1_000)).toBeNull();
  });

  it('close() while connecting leaves no timers', () => {
    const ctx = makeCtx({});
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    stream.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});
