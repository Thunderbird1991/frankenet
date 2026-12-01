// Required test (possessed-mode, routing correction): which port calls each input kind makes.
// Every port here is CONSTRUCTED: a test double with made-up answers. None of it is telemetry and none of it
// is shown to a player. The real RIPEstat answers are the fixtures in src/adapters/__fixtures__/.

import { describe, expect, it } from 'vitest';
import type { AdapterError, ProvenanceBadge, RpkiValidation, TelemetryResult } from '../../adapters';
import { PossessedController } from '../controller';
import type { InspectPort, OriginPair, PossessedDeps, PossessedView } from '../deps';
import { routeInput } from '../route';

const CONSTRUCTED_SOURCE = 'constructed test double (not telemetry)';
const CONSTRUCTED_AT = '2026-12-01T00:00:00.000Z';
/**
 * Test-only badge. These answers are made up, so they must not carry a real badge (LIVE_STREAM, CACHED_SNAPSHOT or
 * HISTORICAL_GHOST): a cached snapshot is a real capture. The cast is the only place the production type is bent.
 */
const TEST_ONLY_BADGE = 'TEST_DOUBLE_NOT_TELEMETRY' as unknown as ProvenanceBadge;

function good<T>(value: T): TelemetryResult<T> {
  return {
    ok: true,
    attempts: [],
    telemetry: {
      value,
      provenance: { badge: TEST_ONLY_BADGE, source: CONSTRUCTED_SOURCE, capturedAt: CONSTRUCTED_AT },
    },
  };
}

function bad(kind: AdapterError['kind'], message: string): TelemetryResult<never> {
  return { ok: false, error: { kind, message }, attempts: [] };
}

type Answer = 'Valid' | 'Invalid' | 'InvalidLength' | 'NotFound';

function validation(pair: OriginPair, state: Answer): RpkiValidation {
  if (state === 'InvalidLength') {
    // RFC 6811: the origin ASN matches a ROA, but the announced prefix is longer than the ROA's maxLength.
    return {
      asn: pair.asn,
      prefix: pair.prefix,
      state: 'Invalid',
      gameLabel: 'Cursed',
      invalidCause: 'max-length-violation',
      roas: [{ origin: pair.asn, prefix: '8.8.8.0/24', maxLength: 24, verdict: 'invalid_length' }],
      validator: 'constructed',
    };
  }
  if (state === 'Invalid') {
    return {
      asn: pair.asn,
      prefix: pair.prefix,
      state,
      gameLabel: 'Cursed',
      invalidCause: 'unauthorized-origin-asn',
      roas: [{ origin: 196615, prefix: pair.prefix, maxLength: 24, verdict: 'invalid_asn' }],
      validator: 'constructed',
    };
  }
  return {
    asn: pair.asn,
    prefix: pair.prefix,
    state,
    gameLabel: state === 'Valid' ? 'Sealed' : 'Unprotected',
    roas: [],
    validator: 'constructed',
  };
}

interface Calls {
  prefixOrigins: string[];
  originOf: string[];
  announcedPrefixes: number[];
  validate: OriginPair[];
  resolveDomain: string[];
}

interface Script {
  prefixOrigins?: Record<string, { asns: number[]; prefix: string | null }>;
  originOf?: Record<string, { asns: number[]; prefix: string | null }>;
  announced?: Record<number, string[]>;
  domains?: Record<string, string[]>;
  stateOf?: (pair: OriginPair) => Answer | 'fail';
}

function harness(script: Script) {
  const calls: Calls = { prefixOrigins: [], originOf: [], announcedPrefixes: [], validate: [], resolveDomain: [] };
  const views: PossessedView[] = [];
  const port: InspectPort = {
    resolveDomain: async (d) => {
      calls.resolveDomain.push(d);
      const list = script.domains?.[d];
      return list === undefined ? bad('unavailable', 'constructed: no such domain') : good({ addresses: list });
    },
    originOf: async (p) => {
      calls.originOf.push(p);
      const r = script.originOf?.[p];
      return r === undefined ? bad('unavailable', 'constructed: no origin') : good(r);
    },
    prefixOrigins: async (p) => {
      calls.prefixOrigins.push(p);
      const r = script.prefixOrigins?.[p];
      return r === undefined ? bad('unavailable', 'constructed: no origin') : good(r);
    },
    announcedPrefixes: async (asn) => {
      calls.announcedPrefixes.push(asn);
      const list = script.announced?.[asn];
      return list === undefined ? bad('unavailable', 'constructed: no list') : good({ prefixes: list, totalAnnounced: list.length });
    },
    validate: async (pair) => {
      calls.validate.push(pair);
      const st = script.stateOf?.(pair) ?? 'Valid';
      return st === 'fail' ? bad('timeout', 'constructed: timed out after 8000 ms') : good(validation(pair, st));
    },
    registry: async () => good({ rir: 'RIPE NCC' }),
    signals: async () => ({ bgp: bad('unavailable', 'constructed'), ping: bad('unavailable', 'constructed') }),
    traceroute: async () => bad('unavailable', 'constructed'),
  };
  const deps: PossessedDeps = {
    now: () => 1_800_000_000_000,
    inspect: port,
    ui: { render: (v) => void views.push(v), dispose: () => undefined },
  };
  const controller = new PossessedController(deps);
  const done = async (): Promise<PossessedView> => {
    for (let i = 0; i < 400; i++) {
      const v = controller.view;
      if (v.altar.status !== 'loading' && v.altar.status !== 'idle' && v.scroll.status === 'ready') return v;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error('controller did not settle');
  };
  return { controller, calls, done };
}

const BEACON = '93.175.147.0/24';

describe('routing of a typed prefix (RIPE RPKI test beacon, constructed ports)', () => {
  it('constructed: the beacon prefix routes to single-prefix validation, not to ASN expansion', () => {
    const d = routeInput(BEACON);
    expect(d.kind).toBe('plan');
    if (d.kind !== 'plan') return;
    expect(d.plan.path).toBe('prefix-validate');
    expect(d.plan.canonical).toBe(BEACON);
  });

  it('constructed: the beacon is validated once, as typed, for AS12654 and announced-prefixes is never called', async () => {
    const h = harness({
      prefixOrigins: { [BEACON]: { asns: [12654], prefix: BEACON } },
      // A list that would show the old bug if it were ever requested.
      announced: { 12654: Array.from({ length: 82 }, (_, i) => `10.${i}.0.0/16`) },
      stateOf: (p) => (p.prefix === BEACON ? 'Invalid' : 'Valid'),
    });
    h.controller.inspect(BEACON);
    const v = await h.done();

    expect(h.calls.prefixOrigins).toEqual([BEACON]);
    expect(h.calls.announcedPrefixes).toEqual([]);
    expect(h.calls.originOf).toEqual([]);
    expect(h.calls.validate).toEqual([{ asn: 12654, prefix: BEACON }]);

    expect(v.altar.rows).toHaveLength(1);
    const row = v.altar.rows[0];
    expect(row?.label).toBe('Cursed');
    expect(row?.state).toBe('Invalid');
    expect(row?.cause).toBe('unauthorized-origin-asn');
    expect(row?.roas?.map((r) => r.origin)).toEqual([196615]);
    expect(v.notice ?? '').not.toMatch(/showing/);
    expect(v.scroll.content).not.toBeNull();
  });

  it('constructed: a prefix announced by two origins is validated once per origin, still no expansion', async () => {
    const h = harness({ prefixOrigins: { [BEACON]: { asns: [64501, 64500], prefix: BEACON } } });
    h.controller.inspect(BEACON);
    const v = await h.done();
    expect(h.calls.announcedPrefixes).toEqual([]);
    expect(h.calls.validate).toEqual([
      { asn: 64500, prefix: BEACON },
      { asn: 64501, prefix: BEACON },
    ]);
    expect(v.altar.rows).toHaveLength(2);
  });

  it('constructed: a typed prefix that is not announced as such is validated as typed and shows the covering prefix', async () => {
    const h = harness({ prefixOrigins: { '93.175.147.0/25': { asns: [12654], prefix: BEACON } } });
    h.controller.inspect('93.175.147.0/25');
    const v = await h.done();
    expect(h.calls.validate).toEqual([{ asn: 12654, prefix: '93.175.147.0/25' }]);
    expect(v.coveringOrigin?.prefix).toBe(BEACON);
  });
});

describe('routing of an ASN, a bare IP and a domain (constructed ports)', () => {
  it('constructed: an ASN input calls announced-prefixes, caps at 20 and says "showing 20 of 25"', async () => {
    const list = Array.from({ length: 25 }, (_, i) => `198.51.${i}.0/24`);
    const h = harness({ announced: { 13335: list } });
    h.controller.inspect('AS13335');
    const v = await h.done();
    expect(h.calls.announcedPrefixes).toEqual([13335]);
    expect(h.calls.prefixOrigins).toEqual([]);
    expect(h.calls.originOf).toEqual([]);
    expect(h.calls.validate.map((p) => p.prefix)).toEqual(list.slice(0, 20));
    expect(v.notice).toContain('showing 20 of 25');
  });

  it('constructed: a bare IP checks its covering prefix with its origin and never expands', async () => {
    const h = harness({ originOf: { '1.1.1.1': { asns: [64500], prefix: '1.1.1.0/24' } } });
    h.controller.inspect('1.1.1.1');
    const v = await h.done();
    expect(h.calls.originOf).toEqual(['1.1.1.1']);
    expect(h.calls.prefixOrigins).toEqual([]);
    expect(h.calls.announcedPrefixes).toEqual([]);
    expect(h.calls.validate).toEqual([{ asn: 64500, prefix: '1.1.1.0/24' }]);
    expect(v.coveringOrigin?.prefix).toBe('1.1.1.0/24');
  });

  it('constructed: a domain checks the covering prefix of each resolved IP and never expands', async () => {
    const h = harness({
      domains: { 'example.com': ['1.1.1.1', '8.8.8.8'] },
      originOf: {
        '1.1.1.1': { asns: [64500], prefix: '1.1.1.0/24' },
        '8.8.8.8': { asns: [64501], prefix: '8.8.8.0/24' },
      },
    });
    h.controller.inspect('example.com');
    await h.done();
    expect(h.calls.announcedPrefixes).toEqual([]);
    expect(h.calls.prefixOrigins).toEqual([]);
    expect([...h.calls.originOf].sort()).toEqual(['1.1.1.1', '8.8.8.8']);
    expect(h.calls.validate).toEqual([
      { asn: 64500, prefix: '1.1.1.0/24' },
      { asn: 64501, prefix: '8.8.8.0/24' },
    ]);
  });
});

describe('a failed validation is never silent (constructed ports)', () => {
  it('constructed: a prefix whose validation failed is an unchecked row with the error text and is counted', async () => {
    const h = harness({
      prefixOrigins: { [BEACON]: { asns: [64500, 64501], prefix: BEACON } },
      stateOf: (p) => (p.asn === 64501 ? 'fail' : 'Valid'),
    });
    h.controller.inspect(BEACON);
    const v = await h.done();
    expect(v.altar.rows).toHaveLength(2);
    const failed = v.altar.rows.find((r) => r.status === 'unchecked');
    expect(failed?.pair).toEqual({ asn: 64501, prefix: BEACON });
    expect(failed?.reason).toContain('constructed: timed out after 8000 ms');
    expect(v.altar.summary?.unchecked).toBe(1);
    expect(v.altar.summary?.checked).toBe(1);
    // An unchecked row carries no stamp: nothing was returned, so there is no source or time to show.
    expect(failed?.stamp).toBeUndefined();
  });
});

describe('a maxLength violation, an IPv6 prefix and the row stamps (constructed ports)', () => {
  // A /25 inside 8.8.8.0/24. A documentation range would be refused as special-use, so a routable one is used.
  const TOO_SPECIFIC = '8.8.8.0/25';

  it('constructed: a maxLength violation is an Invalid row with cause max-length-violation, named in the Doctor line', async () => {
    const h = harness({
      prefixOrigins: { [TOO_SPECIFIC]: { asns: [64500], prefix: TOO_SPECIFIC } },
      stateOf: () => 'InvalidLength',
    });
    h.controller.inspect(TOO_SPECIFIC);
    const v = await h.done();

    expect(h.calls.validate).toEqual([{ asn: 64500, prefix: TOO_SPECIFIC }]);
    const row = v.altar.rows[0];
    expect(row?.state).toBe('Invalid');
    expect(row?.label).toBe('Cursed');
    // The cause is the maxLength violation, not an unauthorized origin: the origin matches a ROA.
    expect(row?.cause).toBe('max-length-violation');
    expect(row?.cause).not.toBe('unauthorized-origin-asn');
    expect(row?.roas).toEqual([{ origin: 64500, prefix: '8.8.8.0/24', maxLength: 24 }]);
    expect(v.altar.summary?.verdict).toBe('cursed');
    // The Doctor line names the cause (too specific) and the ROA's own maxLength.
    expect(v.doctor).toContain('24');
    expect(v.doctor).toContain(TOO_SPECIFIC);
  });

  it('constructed: an IPv6 prefix is validated exactly as typed (canonical form), never expanded', async () => {
    const V6 = '2606:4700::/32';
    const h = harness({ prefixOrigins: { [V6]: { asns: [64500], prefix: V6 } } });
    h.controller.inspect('2606:4700:0:0:0:0:0:0/32'); // the same prefix, written long
    const v = await h.done();

    expect(h.calls.prefixOrigins).toEqual([V6]);
    expect(h.calls.announcedPrefixes).toEqual([]);
    expect(h.calls.originOf).toEqual([]);
    expect(h.calls.validate).toEqual([{ asn: 64500, prefix: V6 }]);
    expect(v.altar.rows).toHaveLength(1);
    expect(v.altar.rows[0]?.pair.prefix).toBe(V6);
    expect(v.altar.rows[0]?.label).toBe('Sealed');
  });

  it('constructed: every result row carries the stamp (source and time) of its own answer', async () => {
    const h = harness({
      prefixOrigins: { [BEACON]: { asns: [64500, 64501], prefix: BEACON } },
      stateOf: (p) => (p.asn === 64501 ? 'Invalid' : 'NotFound'),
    });
    h.controller.inspect(BEACON);
    const v = await h.done();

    expect(v.altar.rows).toHaveLength(2);
    for (const row of v.altar.rows) {
      expect(row.status).toBe('checked');
      expect(row.stamp).toEqual({ badge: TEST_ONLY_BADGE, source: CONSTRUCTED_SOURCE, capturedAt: CONSTRUCTED_AT });
    }
    // The summary reports the oldest time and the source of the weakest-badge row, taken from the rows.
    expect(v.altar.summary?.oldestCapturedAt).toBe(CONSTRUCTED_AT);
    expect(v.altar.summary?.badgeSource).toBe(CONSTRUCTED_SOURCE);
  });
});
