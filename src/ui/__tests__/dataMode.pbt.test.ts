import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import type { ProvenanceBadge, TelemetryResult } from '../../adapters';
import { UI_CONFIG } from '../config';
import { DataModeMonitor, badgeDescription, badgeText, defaultProbe, formatUtc, toDataMode, type BadgeState, type Probe } from '../dataMode';

const RUNS = { numRuns: 200 };
const BADGES: readonly ProvenanceBadge[] = ['LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST'];

type Outcome = ProvenanceBadge | 'fail' | 'throw';
const outcome = fc.constantFrom<Outcome>('LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST', 'fail', 'throw');

const result = (badge: ProvenanceBadge): TelemetryResult<unknown> => ({
  ok: true,
  telemetry: {
    value: null,
    provenance: { badge, source: 'test-source', capturedAt: '2026-01-01T00:00:00.000Z' },
  },
  attempts: [],
});
const failure: TelemetryResult<unknown> = { ok: false, error: { kind: 'network', message: 'down' }, attempts: [] };

interface Deferred {
  outcome: Outcome;
  settle(): void;
}

/** A probe whose calls finish only when the test says so. */
function controllable() {
  const calls: Deferred[] = [];
  const probe: Probe = () =>
    new Promise((resolve, reject) => {
      const o = pendingOutcomes.shift() as Outcome;
      calls.push({
        outcome: o,
        settle: () => {
          if (o === 'throw') reject(new Error('boom'));
          else resolve(o === 'fail' ? failure : result(o));
        },
      });
    });
  const pendingOutcomes: Outcome[] = [];
  return { probe, calls, queue: (o: Outcome) => void pendingOutcomes.push(o) };
}

function expected(o: Outcome): BadgeState {
  if (o === 'fail' || o === 'throw') return { kind: 'no-data' };
  return {
    kind: 'mode',
    mode: toDataMode(o),
    provenance: { badge: o, source: 'test-source', capturedAt: '2026-01-01T00:00:00.000Z' },
  };
}

describe('data mode', () => {
  it('Property 10: toDataMode maps the three badges 1 to 1', () => {
    expect(toDataMode('LIVE_STREAM')).toBe('LIVE');
    expect(toDataMode('CACHED_SNAPSHOT')).toBe('CACHED');
    expect(toDataMode('HISTORICAL_GHOST')).toBe('GHOST');
    expect(new Set(BADGES.map(toDataMode)).size).toBe(3);
  });

  // Feature: ui-kit-and-title, Property 10: Data mode mapping and latest result wins
  it('Property 10: the final state comes from the call that started last, whatever the finishing order', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(outcome, { minLength: 1, maxLength: 6 }),
        fc.nat(),
        async (outcomes, seed) => {
          const c = controllable();
          const m = new DataModeMonitor(c.probe, { setInterval: () => 1, clearInterval: () => {} });
          expect(m.state).toEqual({ kind: 'checking' });

          const running: Promise<void>[] = [];
          for (const o of outcomes) {
            c.queue(o);
            running.push(m.check());
          }
          // Finish the calls in a shuffled order (seeded by fast-check).
          const order = outcomes.map((_, i) => i);
          let s = seed;
          for (let i = order.length - 1; i > 0; i--) {
            s = (s * 1103515245 + 12345) & 0x7fffffff;
            const j = s % (i + 1);
            [order[i], order[j]] = [order[j] as number, order[i] as number];
          }
          for (const i of order) {
            c.calls[i]?.settle();
            await Promise.resolve();
          }
          await Promise.all(running);

          const last = outcomes[outcomes.length - 1] as Outcome;
          expect(m.state).toEqual(expected(last));
          if (m.state.kind === 'mode' && m.state.mode === 'LIVE') expect(last).toBe('LIVE_STREAM');
        },
      ),
      RUNS,
    );
  });

  it('Property 10: an older call that finishes first never sets the state', async () => {
    const c = controllable();
    const m = new DataModeMonitor(c.probe, { setInterval: () => 1, clearInterval: () => {} });
    c.queue('LIVE_STREAM');
    c.queue('HISTORICAL_GHOST');
    const a = m.check();
    const b = m.check();
    c.calls[0]?.settle();
    await a;
    expect(m.state).toEqual({ kind: 'checking' }); // the older result is ignored
    c.calls[1]?.settle();
    await b;
    expect(m.state).toMatchObject({ kind: 'mode', mode: 'GHOST' });
  });

  it('Property 10: LIVE only comes from a LIVE_STREAM result', async () => {
    for (const o of ['CACHED_SNAPSHOT', 'HISTORICAL_GHOST', 'fail', 'throw'] as const) {
      const c = controllable();
      const m = new DataModeMonitor(c.probe, { setInterval: () => 1, clearInterval: () => {} });
      c.queue(o);
      const p = m.check();
      c.calls[0]?.settle();
      await p;
      expect(m.state.kind === 'mode' && m.state.mode === 'LIVE').toBe(false);
    }
  });

  it('Property 10: the state carries the provenance of the result', async () => {
    const c = controllable();
    const m = new DataModeMonitor(c.probe, { setInterval: () => 1, clearInterval: () => {} });
    c.queue('CACHED_SNAPSHOT');
    const p = m.check();
    c.calls[0]?.settle();
    await p;
    expect(m.state).toMatchObject({ kind: 'mode', provenance: { source: 'test-source', capturedAt: '2026-01-01T00:00:00.000Z' } });
  });

  it('Property 10: start checks now and on the interval, stop ends calls and ignores late results', async () => {
    const c = controllable();
    let tick: (() => void) | null = null;
    const set = vi.fn((fn: () => void, ms: number) => {
      tick = fn;
      expect(ms).toBe(UI_CONFIG.badge.recheckSeconds * 1000);
      return 7;
    });
    const clear = vi.fn();
    const m = new DataModeMonitor(c.probe, { setInterval: set, clearInterval: clear });

    c.queue('LIVE_STREAM');
    m.start();
    m.start(); // a second start changes nothing
    expect(set).toHaveBeenCalledTimes(1);
    expect(c.calls.length).toBe(1);

    c.queue('CACHED_SNAPSHOT');
    tick!();
    expect(c.calls.length).toBe(2);

    m.stop();
    expect(clear).toHaveBeenCalledWith(7);
    c.calls[1]?.settle(); // late result after stop
    c.calls[0]?.settle();
    await Promise.resolve();
    await Promise.resolve();
    expect(m.state).toEqual({ kind: 'checking' });

    tick!(); // a timer firing after stop makes no call
    await m.check();
    expect(c.calls.length).toBe(2);
  });

  it('start after stop works again', async () => {
    const c = controllable();
    const m = new DataModeMonitor(c.probe, { setInterval: () => 1, clearInterval: () => {} });
    m.stop();
    c.queue('LIVE_STREAM');
    m.start();
    expect(c.calls.length).toBe(1);
    c.calls[0]?.settle();
    await Promise.resolve();
    await Promise.resolve();
    expect(m.state).toMatchObject({ kind: 'mode', mode: 'LIVE' });
  });

  it('notifies subscribers with each new state and stops after unsubscribe', async () => {
    const c = controllable();
    const m = new DataModeMonitor(c.probe, { setInterval: () => 1, clearInterval: () => {} });
    const seen: BadgeState[] = [];
    const off = m.subscribe((s) => seen.push(s));
    c.queue('fail');
    const p = m.check();
    c.calls[0]?.settle();
    await p;
    expect(seen).toEqual([{ kind: 'no-data' }]);
    off();
    c.queue('LIVE_STREAM');
    const q = m.check();
    c.calls[1]?.settle();
    await q;
    expect(seen.length).toBe(1);
  });

  it('badge text: the three modes, CHECKING and NO DATA, and the description carries source and capture time', () => {
    // Hand-built provenance, only to test the badge text. The source and time are made up, not a real capture,
    // and nothing here is shown to a player as telemetry. 'CACHED_SNAPSHOT' is used because this test is about
    // the CACHED badge label itself.
    const prov = { badge: 'CACHED_SNAPSHOT' as const, source: 'RIPEstat rpki-validation', capturedAt: '2026-11-16T14:02:31.000Z', note: 'sample' };
    expect(badgeText({ kind: 'checking' })).toBe('CHECKING');
    expect(badgeText({ kind: 'no-data' })).toBe('NO DATA');
    expect(badgeText({ kind: 'mode', mode: 'LIVE', provenance: { ...prov, badge: 'LIVE_STREAM' } })).toBe('LIVE');
    expect(badgeText({ kind: 'mode', mode: 'CACHED', provenance: prov })).toBe('CACHED');
    expect(badgeText({ kind: 'mode', mode: 'GHOST', provenance: { ...prov, badge: 'HISTORICAL_GHOST' } })).toBe('GHOST');
    const d = badgeDescription({ kind: 'mode', mode: 'CACHED', provenance: prov });
    expect(d).toContain('CACHED');
    expect(d).toContain('RIPEstat rpki-validation');
    expect(d).toContain('2026-11-16 14:02 UTC');
    expect(d).toContain('sample');
    expect(badgeDescription({ kind: 'checking' })).not.toMatch(/Source|Captured/);
    expect(formatUtc('not a date')).toBe('not a date');
  });

  it('the default probe is built from the config target without making a call', () => {
    expect(typeof defaultProbe()).toBe('function');
    expect(UI_CONFIG.badge.probe).toEqual({ asn: 'AS13335', prefix: '1.1.1.0/24' });
  });
});
