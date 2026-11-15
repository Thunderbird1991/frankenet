import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  adapterError,
  err,
  isoUtc,
  ok,
  type AdapterError,
  type Attempt,
  type Telemetry,
  type TelemetryResult,
} from '../types';

describe('TelemetryResult typing', () => {
  it('exposes telemetry only after narrowing on ok', () => {
    // Compile-time checks only. Never called, so nothing runs on the placeholder.
    const typeChecks = (r: TelemetryResult<number>): void => {
      // @ts-expect-error telemetry is not reachable before narrowing
      void r.telemetry;
      // @ts-expect-error error is not reachable before narrowing
      void r.error;

      if (r.ok) {
        expectTypeOf(r.telemetry).toEqualTypeOf<Telemetry<number>>();
      } else {
        expectTypeOf(r.error).toEqualTypeOf<AdapterError>();
      }
      expectTypeOf(r.attempts).toEqualTypeOf<readonly Attempt[]>();
    };
    expect(typeChecks).toBeTypeOf('function');

    const good: TelemetryResult<number> = {
      ok: true,
      telemetry: {
        value: 1,
        provenance: { badge: 'LIVE_STREAM', source: 'test', capturedAt: isoUtc(new Date(0)) },
      },
      attempts: [],
    };
    if (good.ok) expect(good.telemetry.value).toBe(1);
  });
});

describe('helpers', () => {
  it('ok and err build discriminated results', () => {
    expect(ok(1)).toEqual({ ok: true, value: 1 });
    expect(err('x')).toEqual({ ok: false, error: 'x' });
  });

  it('adapterError keeps kind, message and extras', () => {
    const e = adapterError('http', 'bad', { status: 400, source: 'RIPEstat' });
    expect(e).toEqual({ kind: 'http', message: 'bad', status: 400, source: 'RIPEstat' });
    expect(adapterError('timeout', 't')).toEqual({ kind: 'timeout', message: 't' });
  });

  it('isoUtc ends with Z', () => {
    expect(isoUtc(new Date(Date.UTC(2021, 9, 4, 12, 0, 0)))).toBe('2021-10-04T12:00:00.000Z');
  });
});
