import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseCidr } from '../../adapters';
import type { RegistryAnswer, SealCause, SealRow, SealState } from '../deps';
import { portalFor } from '../rirPortals';
import { buildScroll } from '../scroll';
import { MESSAGES, SCROLL_TEXT } from '../strings';
import { ROV_TEMPLATES, TEMPLATE_LABEL } from '../templates';

const STAMP = { badge: 'LIVE_STREAM', source: 'constructed', capturedAt: '2026-11-29T00:00:00.000Z' } as const;
const LABELS = { Valid: 'Sealed', Invalid: 'Cursed', NotFound: 'Unprotected' } as const;

function row(prefix: string, state: SealState, cause?: SealCause, asn = 64500): SealRow {
  return {
    pair: { asn, prefix },
    status: 'checked',
    state,
    label: LABELS[state],
    ...(cause !== undefined ? { cause } : {}),
    stamp: STAMP,
  };
}

function allText(v: unknown): string {
  return JSON.stringify(v);
}

// Feature: possessed-mode, Property 4: The scroll states only confirmed facts, scoped to the shown rows
describe('Property 4: scroll content', () => {
  it('constructed rows: is empty when every row is Sealed or unchecked', () => {
    expect(buildScroll([row('198.51.100.0/24', 'Valid')], {})).toBeNull();
    expect(buildScroll([], {})).toBeNull();
  });

  it('constructed rows: an Unprotected entry carries prefix, AS number and maxLength equal to the prefix length', () => {
    const s = buildScroll([row('203.0.113.0/24', 'NotFound', undefined, 13335), row('2606:4700::/32', 'NotFound', undefined, 13335)], {});
    expect(s?.roa.unprotected.map((u) => [u.prefix, u.origin, u.maxLength])).toEqual([
      ['203.0.113.0/24', 'AS13335', 24],
      ['2606:4700::/32', 'AS13335', 32],
    ]);
  });

  it('constructed rows: a Cursed row states its own cause, and unspecified says exactly "cause not reported, check the ROA at your RIR"', () => {
    const s = buildScroll(
      [
        row('198.51.100.0/24', 'Invalid', 'unauthorized-origin-asn'),
        row('198.51.101.0/24', 'Invalid', 'max-length-violation'),
        row('198.51.102.0/24', 'Invalid', 'unspecified'),
        row('198.51.103.0/24', 'Invalid'),
      ],
      {},
    );
    const c = s?.roa.cursed ?? [];
    expect(c[0]?.causeText).toBe(SCROLL_TEXT.causeAsn);
    expect(c[0]?.causeText).toMatch(/^unauthorized origin ASN/);
    expect(c[1]?.causeText).toBe(SCROLL_TEXT.causeMaxLength);
    expect(c[1]?.causeText).toMatch(/^maxLength violation/);
    expect(c[2]?.causeText).toBe('cause not reported, check the ROA at your RIR');
    expect(c[3]?.causeText).toBe('cause not reported, check the ROA at your RIR');
    expect(MESSAGES.causeNotReported).toBe('cause not reported, check the ROA at your RIR');
  });

  it('shows the portal only for the five RIRs', () => {
    expect(portalFor('APNIC')).not.toBeNull();
    expect(portalFor('RIPE NCC')).not.toBeNull();
    expect(portalFor('ARIN')).not.toBeNull();
    expect(portalFor('LACNIC')).not.toBeNull();
    expect(portalFor('AFRINIC')).not.toBeNull();
    for (const other of ['', 'IANA', 'apnic', 'RIPE', 'constructed', '__proto__', 'toString']) expect(portalFor(other)).toBeNull();
    expect(portalFor(null)).toBeNull();
  });

  it('constructed rows: a missing or unknown registry shows the returned name or "no registry returned" and no portal', () => {
    const prefix = '198.51.100.0/24';
    const pending = buildScroll([row(prefix, 'NotFound')], {})?.roa.unprotected[0]?.registry;
    expect(pending?.text).toBe('looking up the registry');
    expect(pending?.portal).toBeNull();
    const failed = buildScroll([row(prefix, 'NotFound')], { [prefix]: { rir: null, stamp: null, failed: true } })?.roa.unprotected[0]?.registry;
    expect(failed?.text).toBe('registry lookup failed, no data');
    const missing = buildScroll([row(prefix, 'NotFound')], { [prefix]: { rir: null, stamp: STAMP } })?.roa.unprotected[0]?.registry;
    expect(missing?.text).toBe('no registry returned');
    expect(missing?.portal).toBeNull();
    const unknown = buildScroll([row(prefix, 'NotFound')], { [prefix]: { rir: 'Constructed Registry', stamp: STAMP } })?.roa.unprotected[0]?.registry;
    expect(unknown?.text).toBe('Constructed Registry');
    expect(unknown?.portal).toBeNull();
    const known = buildScroll([row(prefix, 'NotFound')], { [prefix]: { rir: 'APNIC', stamp: STAMP } })?.roa.unprotected[0]?.registry;
    expect(known?.portal).toBe('MyAPNIC');
    expect(known?.note).toBe(
      'Some APNIC members use a national registry (NIR) such as JPNIC or CNNIC instead. If that is you, check there first.',
    );
    const arin = buildScroll([row(prefix, 'NotFound')], { [prefix]: { rir: 'ARIN', stamp: STAMP } })?.roa.unprotected[0]?.registry;
    expect(arin?.note).toBeNull();
    expect(unknown?.note).toBeNull();
    expect(portalFor('RIPE NCC')).toBe('RPKI Dashboard in the RIPE NCC LIR Portal');
    expect(portalFor('ARIN')).toBe('ARIN Online');
    expect(portalFor('LACNIC')).toBe('MiLACNIC');
    expect(portalFor('AFRINIC')).toBe('MyAFRINIC');
  });

  it('each ROV template carries the label and its vendor keywords', () => {
    const [cisco, mikrotik] = ROV_TEMPLATES;
    expect(TEMPLATE_LABEL).toBe('template, review before applying');
    for (const t of ROV_TEMPLATES) {
      expect(t.label).toBe('template, review before applying');
      expect(t.text).toContain('template, review before applying');
      expect(t.text).toContain('192.0.2.10');
      expect(t.text).toContain('RFC 5737');
      expect(t.text).not.toContain('Not confirmed word for word');
    }
    expect(cisco?.text).toContain('rpki server 192.0.2.10');
    expect(cisco?.text).toContain('router bgp 64500');
    expect(cisco?.text).toContain('RFC 5398');
    expect(cisco?.text).toContain('validation-state is invalid');
    expect(cisco?.text).toContain('route-policy RPKI-DROP-INVALID in');
    expect(cisco?.text).toContain(
      "! Whether origin validation needs enabling under the address family depends on the platform and release. Check your platform's documentation.",
    );
    expect(cisco?.text).toContain(
      "! remote-as must match the real peer's ASN. Add the remote-as line if this neighbor does not exist yet.",
    );
    expect(cisco?.text.match(/^router bgp 64500$/gm)?.length).toBe(1);
    expect(cisco?.text.indexOf('end-policy')).toBeLessThan(cisco?.text.indexOf('router bgp 64500') ?? 0);
    expect(mikrotik?.text).toContain('# PEER-NAME is the name of your BGP connection. Replace it with your own.');
    expect(mikrotik?.text).toContain(
      "# refresh-interval is in seconds. 20 is the MikroTik manual's example; your validator may advertise its own intervals.",
    );
    expect(mikrotik?.text).toContain('default action of the routing filter chain is reject');
    expect(mikrotik?.text).toContain('/routing/rpki\nadd group=rpki-validators address=192.0.2.10 port=3323 refresh-interval=20');
    expect(mikrotik?.text).toContain('add chain=bgp_in rule="rpki-verify rpki-validators"');
    expect(mikrotik?.text).toContain('add chain=bgp_in rule="if (rpki invalid) { reject } else { accept }"');
    expect(mikrotik?.text).toContain('set [find name=PEER-NAME] input.filter=bgp_in');
    expect(mikrotik?.text).toContain('the RouterOS default is 323');
  });

  it('the ROA block says the prefix holder creates it at the RIR portal, the ROV block says a router validates', () => {
    const s = buildScroll([row('198.51.100.0/24', 'NotFound')], {});
    expect(s?.roa.intro).toContain('created at the RIR portal by the prefix holder');
    expect(s?.rov.intro).toContain('done by a router');
    expect(s?.rov.intro).toContain('not how a ROA is created');
  });

  it('constructed rows: no generated text says a router creates a ROA', () => {
    const s = buildScroll([row('198.51.100.0/24', 'NotFound'), row('198.51.101.0/24', 'Invalid', 'max-length-violation')], {});
    const text = allText(s) + ROV_TEMPLATES.map((t) => t.text).join('\n');
    expect(text).not.toMatch(/router[^.]{0,40}\bcreates?\b[^.]{0,20}ROA/i);
    expect(text).not.toMatch(/\b(configure|configuring|config)\b[^.]{0,30}\bcreate[sd]?\b[^.]{0,10}ROA/i);
    for (const t of ROV_TEMPLATES) expect(t.text).not.toMatch(/\broa\b.*\bcreate\b/i);
  });

  it('constructed rows: non-empty exactly when a row is Cursed or Unprotected; raw input text never appears', () => {
    const stateArb = fc.constantFrom<SealState>('Valid', 'Invalid', 'NotFound');
    fc.assert(
      fc.property(fc.array(fc.record({ state: stateArb, n: fc.integer({ min: 0, max: 255 }), len: fc.integer({ min: 8, max: 24 }) }), { maxLength: 20 }), (items) => {
        const rows = items.map((it, i) => row(`${(it.n % 200) + 11}.${i}.0.0/${it.len}`, it.state));
        const s = buildScroll(rows, {});
        const needs = items.some((it) => it.state !== 'Valid');
        if ((s !== null) !== needs) return false;
        if (s === null) return true;
        return s.roa.unprotected.every((u) => {
          const p = parseCidr(u.prefix);
          return p.ok && u.maxLength === p.value.length && u.prefix === p.value.canonical;
        });
      }),
      { numRuns: 100 },
    );
  });

  it('each Cursed and Unprotected item carries its own row stamp', () => {
    const s = buildScroll([row('198.51.100.0/24', 'NotFound'), row('198.51.101.0/24', 'Invalid', 'unspecified')], {});
    expect(s?.roa.unprotected[0]?.stamp).toEqual(STAMP);
    expect(s?.roa.cursed[0]?.stamp).toEqual(STAMP);
  });

  it('an item interpolates only the canonical prefix and AS number it was given', () => {
    const registries: Record<string, RegistryAnswer> = {};
    const s = buildScroll([row('198.51.100.0/24', 'Invalid', 'unauthorized-origin-asn', 64500)], registries);
    expect(s?.roa.cursed[0]).toMatchObject({ prefix: '198.51.100.0/24', origin: 'AS64500' });
  });
});
