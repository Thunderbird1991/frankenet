import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultContext } from '../../src/adapters';
import type { AdapterContext } from '../../src/adapters';
import { parseSnapshotFile } from '../../src/adapters/cache/snapshot';
import { captureGhostSnapshot, checkRpki, risLiveSample } from './tools';
import type { ToolResult } from './tools';

// Test doubles for the network. These are inputs to the code under test, not telemetry shown to a player.
const RIPESTAT_BODY = {
  status: 'ok',
  data: {
    resource: '64500',
    prefix: '192.0.2.0/24',
    status: 'invalid_length',
    validating_roas: [{ origin: '64500', prefix: '192.0.2.0/23', max_length: 23, validity: 'invalid_length' }],
    validator: 'routinator',
  },
};

const fixedNow = new Date('2026-11-20T10:00:00.000Z');

function fakeFetch(body: unknown, status = 200): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function contextWith(overrides: Partial<AdapterContext>): AdapterContext {
  return { ...createDefaultContext({ env: 'node' }), now: () => fixedNow, ...overrides };
}

function parse(result: ToolResult): Record<string, unknown> {
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

describe('check_rpki', () => {
  it('reports state, maxLength cause, validating ROAs and provenance', async () => {
    const result = await checkRpki({ asn: 'as64500', prefix: '192.0.2.0/24' }, contextWith({ fetch: fakeFetch(RIPESTAT_BODY) }));
    const out = parse(result);
    expect(result.isError).toBeUndefined();
    expect(out['asn']).toBe('AS64500');
    expect(out['state']).toBe('Invalid');
    expect(out['gameLabel']).toBe('Cursed');
    expect(out['cause']).toBe('max-length-violation');
    expect(out['validatingRoas']).toEqual([{ originAsn: 'AS64500', prefix: '192.0.2.0/23', maxLength: 23, verdict: 'invalid_length' }]);
    expect(out['provenance']).toMatchObject({ badge: 'LIVE_STREAM', capturedAt: fixedNow.toISOString() });
  });

  it('returns an error result for a bad prefix instead of throwing', async () => {
    const result = await checkRpki({ asn: 64500, prefix: 'not-a-prefix' }, contextWith({ fetch: fakeFetch(RIPESTAT_BODY) }));
    expect(result.isError).toBe(true);
  });
});

describe('capture_ghost_snapshot', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'frankenet-mcp-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes the untouched live response with source and capturedAt in the snapshot format', async () => {
    const result = await captureGhostSnapshot(
      { kind: 'ripestat-rpki', params: { asn: 64500, prefix: '192.0.2.0/24' } },
      { cacheRoot: root, makeContext: () => contextWith({ fetch: fakeFetch(RIPESTAT_BODY) }) },
    );
    expect(result.isError).toBeUndefined();

    const files = await readdir(join(root, 'rpki'));
    expect(files).toEqual(['2026-11-20T10-00-00-000Z__ripestat-rpki-AS64500.json']);
    const text = await readFile(join(root, 'rpki', files[0] as string), 'utf8');
    const snap = parseSnapshotFile(JSON.parse(text), files[0]);
    expect(snap.ok).toBe(true);
    if (!snap.ok) return;
    expect(snap.value.name).toBe('ripestat-rpki-AS64500');
    expect(snap.value.provenance).toBe('CACHED_SNAPSHOT');
    expect(snap.value.capturedAt).toBe(fixedNow.toISOString());
    expect(snap.value.source).toContain('https://stat.ripe.net/data/rpki-validation/data.json');
    expect(snap.value.raw).toEqual(RIPESTAT_BODY);
  });

  it('writes nothing when the live request fails', async () => {
    const result = await captureGhostSnapshot(
      { kind: 'ripestat-rpki', params: { asn: 64500, prefix: '192.0.2.0/24' } },
      { cacheRoot: root, makeContext: () => contextWith({ fetch: fakeFetch({ error: 'down' }, 503) }) },
    );
    expect(result.isError).toBe(true);
    await expect(readdir(join(root, 'rpki'))).rejects.toThrow();
  });
});

describe('ris_live_sample', () => {
  const frame = (id: string, origin: number, prefix: string): string =>
    JSON.stringify({
      type: 'ris_message',
      data: {
        timestamp: 1_790_000_000.5,
        peer: '192.0.2.1',
        peer_asn: '64496',
        host: 'rrc00.ripe.net',
        id,
        path: [64496, origin],
        announcements: [{ next_hop: '192.0.2.1', prefixes: [prefix] }],
        withdrawals: [],
      },
    });

  type Listener = (event: { data?: unknown }) => void;
  function fakeSocket(frames: string[]): NonNullable<AdapterContext['webSocket']> {
    return () => {
      const listeners: Record<string, Listener[]> = {};
      const emit = (type: string, data?: unknown): void => listeners[type]?.forEach((l) => l({ data }));
      queueMicrotask(() => emit('open'));
      return {
        send: () => {
          emit('message', JSON.stringify({ type: 'ris_subscribe_ok', data: {} }));
          for (const f of frames) emit('message', f);
        },
        close: () => undefined,
        addEventListener: (type, listener) => void (listeners[type] ??= []).push(listener),
        removeEventListener: () => undefined,
      };
    };
  }

  it('summarizes count, rate and sample origins from the live feed', async () => {
    let t = 0;
    const clock = { sleep: async (ms: number) => void (t += ms), nowMs: () => t };
    const frames = [frame('a', 13335, '1.1.1.0/24'), frame('b', 15169, '8.8.8.0/24'), frame('c', 32934, '157.240.0.0/16')];
    const result = await risLiveSample({ seconds: 2 }, contextWith({ webSocket: fakeSocket(frames) }), clock);
    const out = parse(result);
    expect(out['status']).toBe('live');
    expect(out['updatesReceived']).toBe(3);
    expect(out['updatesPerSecond']).toBe(1.5);
    // The stream hands out the newest buffered update, so the sample is the last frame.
    expect(out['sampleOriginAsns']).toEqual(['AS32934']);
    expect(out['samplePrefixes']).toEqual(['157.240.0.0/16']);
    expect(out['provenance']).toMatchObject({ badge: 'LIVE_STREAM' });
  });
});
