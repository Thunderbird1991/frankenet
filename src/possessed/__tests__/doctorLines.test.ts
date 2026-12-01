import { describe, expect, it } from 'vitest';
import type { SealCause, SealRow } from '../deps';
import { coveringOriginText, cursedLine } from '../strings';

const STAMP = { badge: 'LIVE_STREAM', source: 'constructed', capturedAt: '2026-11-29T00:00:00.000Z' } as const;

function cursed(cause: SealCause | undefined, roas?: SealRow['roas']): SealRow {
  return {
    pair: { asn: 64500, prefix: '198.51.100.0/24' },
    status: 'checked',
    state: 'Invalid',
    label: 'Cursed',
    ...(cause !== undefined ? { cause } : {}),
    ...(roas !== undefined ? { roas } : {}),
    stamp: STAMP,
  };
}

describe('cause-aware Cursed Doctor line', () => {
  it('constructed rows: unauthorized origin names the announcing ASN', () => {
    expect(cursedLine(cursed('unauthorized-origin-asn'))).toBe(
      'Cursed. 198.51.100.0/24 is announced by AS64500, but its ROA names a different origin. Either the ROA is out of date, or someone else is announcing your space. Check it now.',
    );
  });

  it('constructed rows: max length comes from the row ROAs of the announcing origin', () => {
    const roas = [
      { origin: 64501, prefix: '198.51.100.0/23', maxLength: 23 },
      { origin: 64500, prefix: '198.51.100.0/23', maxLength: 22 },
    ];
    expect(cursedLine(cursed('max-length-violation', roas))).toBe(
      'Cursed. 198.51.100.0/24 is more specific than its ROA allows (max length /22). Raise the ROA max length or stop announcing the more specific route.',
    );
  });

  it('constructed rows: no line for a max-length violation without ROA data', () => {
    expect(cursedLine(cursed('max-length-violation'))).toBeNull();
    expect(cursedLine(cursed('max-length-violation', []))).toBeNull();
    expect(cursedLine(cursed('max-length-violation', [{ origin: 64501, prefix: '198.51.100.0/23', maxLength: 23 }]))).toBeNull();
  });

  it('constructed rows: unspecified and missing cause use the not-reported line', () => {
    const text =
      'Cursed. 198.51.100.0/24 is announced in a way its ROA does not allow; the cause was not reported. Check the ROA at your RIR.';
    expect(cursedLine(cursed('unspecified'))).toBe(text);
    expect(cursedLine(cursed(undefined))).toBe(text);
  });

  it('covering origin text', () => {
    expect(coveringOriginText('AS13335', '1.1.1.0/24')).toBe('AS13335, origin of covering prefix 1.1.1.0/24');
  });
});
