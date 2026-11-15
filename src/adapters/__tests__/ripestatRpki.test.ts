import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { BundledLoader } from '../cache/bundled';
import { createLocalCache, createMemoryStorage } from '../cache/localCache';
import type { AdapterContext } from '../context';
import { getRpkiValidation } from '../ripestatRpki';

// All fixtures are real RIPEstat responses written by scripts/capture-fixtures.mjs.
interface Fixture {
  readonly source: string;
  readonly capturedAt: string;
  readonly httpStatus: number;
  readonly raw: { data: Record<string, unknown> } & Record<string, unknown>;
}

function load(name: string): Fixture {
  const url = new URL(`../__fixtures__/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Fixture;
}

const NOW = new Date('2026-11-15T15:00:00.000Z');
const MIN = 60_000;

const emptyLoader: BundledLoader = {
  find: async () => null,
  listGhostEvents: async () => [],
  findGhost: async () => null,
};

function respond(fixture: Fixture, rawOverride?: unknown): Response {
  return new Response(JSON.stringify(rawOverride ?? fixture.raw), {
    status: fixture.httpStatus,
    headers: { 'content-type': 'application/json' },
  });
}

function makeCtx(fetchImpl: (url: string) => Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => fetchImpl(String(input)));
  const ctx: AdapterContext = {
    fetch: fetchMock as unknown as typeof fetch,
    now: () => NOW,
    cache: createLocalCache(createMemoryStorage()),
    bundled: emptyLoader,
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
  };
  return { ctx, fetchMock };
}

const CASES = [
  {
    fixture: 'ripestat-rpki-valid',
    input: { asn: 'AS13335', prefix: '1.1.1.0/24' },
    state: 'Valid',
    gameLabel: 'Sealed',
    cause: undefined,
  },
  {
    fixture: 'ripestat-rpki-invalid-asn',
    input: { asn: 'AS12345', prefix: '1.1.1.0/24' },
    state: 'Invalid',
    gameLabel: 'Cursed',
    cause: 'unauthorized-origin-asn',
  },
  {
    fixture: 'ripestat-rpki-invalid-length',
    input: { asn: 'AS13335', prefix: '1.1.1.0/25' },
    state: 'Invalid',
    gameLabel: 'Cursed',
    cause: 'max-length-violation',
  },
  {
    fixture: 'ripestat-rpki-unknown',
    input: { asn: 'AS64500', prefix: '192.0.2.0/24' },
    state: 'NotFound',
    gameLabel: 'Unprotected',
    cause: undefined,
  },
] as const;

describe('getRpkiValidation with real fixtures', () => {
  it.each(CASES)('$fixture maps to $state / $gameLabel', async (c) => {
    const f = load(c.fixture);
    const { ctx, fetchMock } = makeCtx(async () => respond(f));
    const r = await getRpkiValidation(c.input, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const v = r.telemetry.value;
    expect(v.state).toBe(c.state);
    expect(v.gameLabel).toBe(c.gameLabel);
    expect(v.invalidCause).toBe(c.cause);
    expect(v.validator).toBe('routinator');
    expect(r.telemetry.provenance).toMatchObject({ badge: 'LIVE_STREAM', capturedAt: NOW.toISOString() });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(f.source);
  });

  it('turns validating_roas origin and max_length into numbers, and keeps the queried origin apart', async () => {
    const f = load('ripestat-rpki-invalid-asn');
    const { ctx } = makeCtx(async () => respond(f));
    const r = await getRpkiValidation({ asn: 12345, prefix: '1.1.1.0/24' }, {}, ctx);
    expect(r.ok && r.telemetry.value.asn).toBe(12345); // the queried (unauthorized) origin
    expect(r.ok && r.telemetry.value.roas).toEqual([
      { origin: 13335, prefix: '1.1.1.0/24', maxLength: 24, verdict: 'invalid_asn' }, // the ROA's origin
    ]);
  });

  it('accepts the ASN as 13335, as13335 or AS13335 and canonicalizes host bits', async () => {
    const f = load('ripestat-rpki-valid');
    for (const asn of ['13335', 'as13335', 'AS13335', 13335]) {
      const { ctx } = makeCtx(async () => respond(f));
      const r = await getRpkiValidation({ asn, prefix: '1.1.1.7/24' }, {}, ctx);
      expect(r.ok && r.telemetry.value.prefix).toBe('1.1.1.0/24');
    }
  });

  it('the 400 fixture gives an http error in the live attempt', async () => {
    const f = load('ripestat-rpki-bad-input-400');
    expect(f.httpStatus).toBe(400);
    const { ctx } = makeCtx(async () => respond(f));
    const r = await getRpkiValidation({ asn: 'AS13335', prefix: '1.1.1.0/24' }, {}, ctx);
    expect(r.ok).toBe(false);
    const live = r.attempts.find((a) => a.step === 'live');
    expect(live?.outcome).toBe('error');
    expect(live?.error).toMatchObject({ kind: 'http', status: 400 });
  });

  it('a payload for a different ASN or prefix is a schema error, not a result', async () => {
    const f = load('ripestat-rpki-valid');
    const { ctx } = makeCtx(async () => respond(f));
    const wrongAsn = await getRpkiValidation({ asn: 'AS99999', prefix: '1.1.1.0/24' }, {}, ctx);
    expect(wrongAsn.ok).toBe(false);
    expect(wrongAsn.attempts.find((a) => a.step === 'live')?.error).toMatchObject({ kind: 'schema', path: 'data.resource' });

    const wrongPrefix = await getRpkiValidation({ asn: 'AS13335', prefix: '1.1.2.0/24' }, {}, makeCtx(async () => respond(f)).ctx);
    expect(wrongPrefix.ok).toBe(false);
    expect(wrongPrefix.attempts.find((a) => a.step === 'live')?.error).toMatchObject({ kind: 'schema', path: 'data.prefix' });
  });
});

describe('getRpkiValidation with mutated fixtures', () => {
  it('mutated fixture: status "bogus" gives a schema error', async () => {
    const f = load('ripestat-rpki-valid');
    const raw = structuredClone(f.raw);
    raw.data['status'] = 'bogus';
    const { ctx } = makeCtx(async () => respond(f, raw));
    const r = await getRpkiValidation({ asn: 'AS13335', prefix: '1.1.1.0/24' }, {}, ctx);
    expect(r.ok).toBe(false);
    expect(r.attempts.find((a) => a.step === 'live')?.error).toMatchObject({ kind: 'schema', path: 'data.status' });
  });

  it('mutated fixture: status "invalid" gives cause "unspecified"', async () => {
    const f = load('ripestat-rpki-invalid-asn');
    const raw = structuredClone(f.raw);
    raw.data['status'] = 'invalid';
    const { ctx } = makeCtx(async () => respond(f, raw));
    const r = await getRpkiValidation({ asn: 'AS12345', prefix: '1.1.1.0/24' }, {}, ctx);
    expect(r.ok && r.telemetry.value).toMatchObject({ state: 'Invalid', gameLabel: 'Cursed', invalidCause: 'unspecified' });
  });

  it('mutated fixture: an unknown ROA validity gives a schema error that names the field', async () => {
    const f = load('ripestat-rpki-invalid-asn');
    const raw = structuredClone(f.raw);
    (raw.data['validating_roas'] as Record<string, unknown>[])[0]!['validity'] = 'weird';
    const { ctx } = makeCtx(async () => respond(f, raw));
    const r = await getRpkiValidation({ asn: 'AS12345', prefix: '1.1.1.0/24' }, {}, ctx);
    expect(r.attempts.find((a) => a.step === 'live')?.error).toMatchObject({
      kind: 'schema',
      path: 'data.validating_roas[0].validity',
    });
  });
});

describe('getRpkiValidation input and fallback behavior', () => {
  it.each([
    [{ asn: 'AS0', prefix: '1.1.1.0/24' }, 'ASN'],
    [{ asn: 'AS 13335', prefix: '1.1.1.0/24' }, 'ASN'],
    [{ asn: 'AS13335', prefix: 'garbage' }, 'Prefix'],
    [{ asn: 'AS13335', prefix: '1.1.1.0/33' }, 'Prefix'],
  ])('bad input %j gives invalid-input and no fetch', async (input, field) => {
    const f = load('ripestat-rpki-valid');
    const { ctx, fetchMock } = makeCtx(async () => respond(f));
    const r = await getRpkiValidation(input, {}, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.kind).toBe('invalid-input');
      expect(r.error.message.startsWith(field)).toBe(true);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const seed = (ctx: AdapterContext, f: Fixture, minutesAgo: number): string => {
    const capturedAt = new Date(NOW.getTime() - minutesAgo * MIN).toISOString();
    ctx.cache.set('ripestat-rpki', 'AS13335|1.1.1.0/24', { source: f.source, capturedAt, raw: f.raw });
    return capturedAt;
  };

  it('initiator "user" skips a fresh cache entry and returns LIVE_STREAM', async () => {
    const f = load('ripestat-rpki-valid');
    const { ctx, fetchMock } = makeCtx(async () => respond(f));
    seed(ctx, f, 1);
    const r = await getRpkiValidation({ asn: 'AS13335', prefix: '1.1.1.0/24' }, { initiator: 'user' }, ctx);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r.ok && r.telemetry.provenance.badge).toBe('LIVE_STREAM');
  });

  it('initiator "floor" serves the fresh entry as CACHED_SNAPSHOT with the original capturedAt', async () => {
    const f = load('ripestat-rpki-valid');
    const { ctx, fetchMock } = makeCtx(async () => respond(f));
    const capturedAt = seed(ctx, f, 1);
    const r = await getRpkiValidation({ asn: 'AS13335', prefix: '1.1.1.0/24' }, { initiator: 'floor' }, ctx);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.ok && r.telemetry.provenance).toEqual({ badge: 'CACHED_SNAPSHOT', source: f.source, capturedAt });
  });

  it('a stale entry is used only after the live call fails, and stays CACHED_SNAPSHOT', async () => {
    const f = load('ripestat-rpki-valid');
    const { ctx } = makeCtx(async () => {
      throw new TypeError('Failed to fetch');
    });
    const capturedAt = seed(ctx, f, 120);
    const r = await getRpkiValidation({ asn: 'AS13335', prefix: '1.1.1.0/24' }, {}, ctx);
    expect(r.ok && r.telemetry.provenance).toMatchObject({ badge: 'CACHED_SNAPSHOT', capturedAt });
  });

  it('a live failure with no snapshot returns unavailable', async () => {
    const { ctx } = makeCtx(async () => {
      throw new TypeError('Failed to fetch');
    });
    const r = await getRpkiValidation({ asn: 'AS13335', prefix: '1.1.1.0/24' }, {}, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe('unavailable');
    expect(r.attempts.find((a) => a.step === 'live')?.error?.kind).toBe('network');
  });
});
