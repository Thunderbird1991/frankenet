import { describe, expect, it } from 'vitest';
import type { RisPulse } from '../../../adapters';
import { TickerBuffer } from '../ticker';

describe('TickerBuffer withdrawn items', () => {
  it('prints an IPv6 withdrawn prefix in RFC 5952 form', () => {
    const pulse: RisPulse = {
      update: {
        timestampMs: 0,
        peerIp: '2001:db8::1',
        peerAsn: 64496,
        host: 'rrc00.ripe.net',
        id: 'test',
        path: [],
        originAsn: null,
        announced: [],
        withdrawn: ['2804:98ac:c000:0:0:0:0:0/34'],
        communities: [],
      },
      provenance: { badge: 'LIVE_STREAM', source: 'test', capturedAt: '2026-01-01T00:00:00.000Z' },
    };
    const ticker = new TickerBuffer(4);
    expect(ticker.add(pulse)).toBe(true);
    expect(ticker.items()[0]?.text).toBe('2804:98ac:c000::/34');
    expect(ticker.items()[0]?.kind).toBe('withdraw');
  });
});
