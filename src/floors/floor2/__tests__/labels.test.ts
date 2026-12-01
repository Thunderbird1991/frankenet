// Entity labels never repeat the ASN. IODA's own entity name already reads "AS812 (ROGERS-COMMUNICATIONS)".
import { describe, expect, it } from 'vitest';
import { formatAsnLabel, nameMentionsAsn } from '../../../adapters/normalize/asn';
import { archwayLabel } from '../../floor1/corridorModel';
import { formatEntity, mapLabel } from '../doctor';
import type { OutageCase } from '../deps';

const rogers = { entityType: 'asn', entityCode: '812', entityName: 'AS812 (ROGERS-COMMUNICATIONS)' } as const;

describe('ASN label format', () => {
  it('does not repeat the ASN when the name already carries it', () => {
    expect(formatEntity(rogers)).toBe('AS812 (ROGERS-COMMUNICATIONS)');
    expect(formatEntity({ ...rogers, entityCode: 'as812' })).toBe('AS812 (ROGERS-COMMUNICATIONS)');
    expect(formatEntity(rogers)).not.toMatch(/AS812.*AS812/);
  });

  it('adds the ASN in front of a plain name, and shows the bare ASN without a name', () => {
    expect(formatEntity({ entityType: 'asn', entityCode: '32934', entityName: 'Facebook' })).toBe('AS32934 (Facebook)');
    expect(formatEntity({ entityType: 'asn', entityCode: '13335', entityName: null })).toBe('AS13335');
    expect(formatEntity({ entityType: 'asn', entityCode: 'AS13335', entityName: '  ' })).toBe('AS13335');
  });

  it('keeps the name or the code for a non-ASN entity', () => {
    expect(formatEntity({ entityType: 'country', entityCode: 'CA', entityName: 'Canada' })).toBe('Canada');
    expect(formatEntity({ entityType: 'country', entityCode: 'CA', entityName: null })).toBe('CA');
  });

  it('the map label is the entity and the start time, with the ASN once', () => {
    const c = { ...rogers, eventStartS: Date.parse('2022-07-08T08:40:00Z') / 1000 } as unknown as OutageCase;
    expect(mapLabel(c)).toBe('AS812 (ROGERS-COMMUNICATIONS), 2022-07-08 08:40 UTC');
  });

  it('nameMentionsAsn matches the whole number only', () => {
    expect(nameMentionsAsn('AS812 (ROGERS)', 812)).toBe(true);
    expect(nameMentionsAsn('ROGERS (as812)', '812')).toBe(true);
    expect(nameMentionsAsn('AS8123 (OTHER)', 812)).toBe(false);
    expect(nameMentionsAsn('ROGERS', 812)).toBe(false);
    expect(formatAsnLabel(8123, 'AS812 (ROGERS)')).toBe('AS8123 (AS812 (ROGERS))');
  });

  it('the Floor 1 archway label and the Possessed probe label do not repeat the ASN either', () => {
    const probe = (network: string) => ({ network, asn: 13335, city: 'Singapore', country: 'SG' }) as never;
    expect(archwayLabel(probe('Cloudflare'), 8)).toBe('Cloudflare (AS13335), Singapore, 8 hops');
    expect(archwayLabel(probe('AS13335 (CLOUDFLARENET)'), 1)).toBe('AS13335 (CLOUDFLARENET), Singapore, 1 hop');
  });
});
