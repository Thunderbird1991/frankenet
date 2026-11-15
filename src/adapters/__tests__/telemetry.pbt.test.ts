import fc from 'fast-check';
import { isIPv6 } from 'node:net';
import { describe, expect, it } from 'vitest';
import { normalizeAsn } from '../normalize/asn';
import { T568B_ORDER, validateT568B } from '../../engine/t568b';
import { formatCidr, parseCidr } from '../normalize/cidr';

// Every property runs 200 times. fast-check prints the seed and counterexample on failure.
const RUNS = { numRuns: 200 };

const MAX_ASN = 4_294_967_295;

describe('ASN normalizer properties', () => {
  const asnNumber = fc.integer({ min: 1, max: MAX_ASN });
  const prefix = fc.constantFrom('', 'as', 'AS', 'As', 'aS');
  const space = fc
    .array(fc.constantFrom(' ', '\t', '\n'), { maxLength: 3 })
    .map((chars) => chars.join(''));

  it('round trips any ASN in any prefix, case and whitespace form', () => {
    fc.assert(
      fc.property(asnNumber, prefix, space, space, (n, p, before, after) => {
        const r = normalizeAsn(`${before}${p}${n}${after}`);
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.value.asn).toBe(n);
          expect(r.value.display).toBe(`AS${n}`);
          expect(r.value.digits).toBe(String(n));
        }
      }),
      RUNS,
    );
  });

  it('never throws on arbitrary strings', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string({ unit: 'binary' })), (s) => {
        expect(typeof normalizeAsn(s).ok).toBe('boolean');
      }),
      RUNS,
    );
  });

  it('accepted results are in range and idempotent', () => {
    // Mix noise with near-valid text so a useful share of inputs is accepted.
    const nearValid = fc.tuple(prefix, fc.string({ unit: fc.constantFrom(...'0123456789'), maxLength: 12 })).map(
      ([p, digits]) => `${p}${digits}`,
    );
    fc.assert(
      fc.property(fc.oneof(nearValid, fc.string()), (s) => {
        const r = normalizeAsn(s);
        if (!r.ok) return;
        expect(r.value.asn).toBeGreaterThanOrEqual(1);
        expect(r.value.asn).toBeLessThanOrEqual(MAX_ASN);
        expect(normalizeAsn(r.value.display)).toEqual(r);
        expect(normalizeAsn(r.value.digits)).toEqual(r);
      }),
      RUNS,
    );
  });

  it('rejects zero and values above the 32-bit range', () => {
    expect(normalizeAsn('0').ok).toBe(false);
    fc.assert(
      fc.property(fc.bigInt({ min: BigInt(MAX_ASN) + 1n, max: 10n ** 20n }), prefix, (n, p) => {
        expect(normalizeAsn(`${p}${n}`).ok).toBe(false);
      }),
      RUNS,
    );
  });

  it('rejects any string with a character outside digits, "as" and whitespace', () => {
    fc.assert(
      fc.property(
        fc.string().filter((s) => /[^0-9asAS\s]/.test(s)),
        (s) => {
          expect(normalizeAsn(s).ok).toBe(false);
        },
      ),
      RUNS,
    );
  });
});

// ---------------------------------------------------------------------------
// CIDR generators
// ---------------------------------------------------------------------------

interface GeneratedV4 {
  readonly text: string;
  readonly value: bigint;
  readonly length: number;
}
interface GeneratedV6 {
  readonly text: string;
  readonly address: string; // the address part alone, without '/len'
  readonly value: bigint;
  readonly length: number;
}

const octet = fc.integer({ min: 0, max: 255 });

const ipv4Prefix: fc.Arbitrary<GeneratedV4> = fc
  .tuple(octet, octet, octet, octet, fc.integer({ min: 0, max: 32 }))
  .map(([a, b, c, d, length]) => ({
    text: `${a}.${b}.${c}.${d}/${length}`,
    value: (BigInt(a) << 24n) | (BigInt(b) << 16n) | (BigInt(c) << 8n) | BigInt(d),
    length,
  }));

const group16 = fc.oneof(
  fc.constant(0),
  fc.constant(0),
  fc.integer({ min: 0, max: 0xffff }),
);

/** IPv6 text with random zero runs, `::` placement, padding, case and an optional IPv4 tail. */
const ipv6Prefix: fc.Arbitrary<GeneratedV6> = fc
  .record({
    groups: fc.array(group16, { minLength: 8, maxLength: 8 }),
    useGap: fc.boolean(),
    gapStart: fc.integer({ min: 0, max: 7 }),
    gapLen: fc.integer({ min: 1, max: 8 }),
    useV4Tail: fc.boolean(),
    pad: fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 8, maxLength: 8 }),
    upper: fc.boolean(),
    length: fc.integer({ min: 0, max: 128 }),
    mapped: fc.integer({ min: 0, max: 3 }).map((n) => n === 0), // one in four is IPv4-mapped
  })
  .map(({ groups, useGap, gapStart, gapLen, useV4Tail, pad, upper, length, mapped }) => {
    const g = [...groups];
    if (mapped) g.splice(0, 6, 0, 0, 0, 0, 0, 0xffff);
    const start = useGap ? gapStart : 8;
    const end = useGap ? Math.min(8, start + gapLen) : 8;
    for (let i = start; i < end; i++) g[i] = 0; // the gap stands for zero groups

    const hex = (i: number): string => {
      const digits = (g[i] as number).toString(16);
      const padded = digits.padStart(Math.min(4, digits.length + (pad[i] as number)), '0');
      return upper ? padded.toUpperCase() : padded;
    };
    // A dotted tail needs the last two groups outside the gap.
    const tailOk = useV4Tail && (!useGap || end <= 6);
    const render = (from: number, to: number): string => {
      const parts: string[] = [];
      for (let i = from; i < to; i++) {
        if (tailOk && i === 6) {
          const word = ((g[6] as number) << 16) | (g[7] as number);
          parts.push(`${(word >>> 24) & 255}.${(word >>> 16) & 255}.${(word >>> 8) & 255}.${word & 255}`);
          break;
        }
        parts.push(hex(i));
      }
      return parts.join(':');
    };

    const address = useGap ? `${render(0, start)}::${render(end, 8)}` : render(0, 8);
    let value = 0n;
    for (const word of g) value = (value << 16n) | BigInt(word);
    return { text: `${address}/${length}`, address, value, length };
  });

const hostBitsOf = (value: bigint, family: 4 | 6, length: number): bigint => {
  const hostWidth = BigInt((family === 4 ? 32 : 128) - length);
  return value & ((1n << hostWidth) - 1n);
};

describe('CIDR parser properties', () => {
  it('never throws on arbitrary strings', () => {
    const cidrish = fc.string({ unit: fc.constantFrom(...'0123456789abcdefABCDEF:./%- '), maxLength: 45 });
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string({ unit: 'binary' }), cidrish), (s) => {
        expect(typeof parseCidr(s).ok).toBe('boolean');
      }),
      RUNS,
    );
  });

  it('parses every generated IPv4 prefix to the expected address', () => {
    fc.assert(
      fc.property(ipv4Prefix, (g) => {
        const r = parseCidr(g.text);
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.value.family).toBe(4);
          expect(r.value.address).toBe(g.value);
          expect(r.value.length).toBe(g.length);
        }
      }),
      RUNS,
    );
  });

  it('parses every generated IPv6 prefix to the expected address', () => {
    fc.assert(
      fc.property(ipv6Prefix, (g) => {
        const r = parseCidr(g.text);
        expect(r.ok, g.text).toBe(true);
        if (r.ok) {
          expect(r.value.family).toBe(6);
          expect(r.value.address).toBe(g.value);
          expect(r.value.length).toBe(g.length);
        }
      }),
      RUNS,
    );
  });

  it('canonical is idempotent, has no host bits and zero host bits in the network', () => {
    fc.assert(
      fc.property(fc.oneof(ipv4Prefix, ipv6Prefix), (g) => {
        const r = parseCidr(g.text);
        if (!r.ok) throw new Error(`generated text failed to parse: ${g.text}`);
        const again = parseCidr(r.value.canonical);
        expect(again.ok).toBe(true);
        if (again.ok) {
          expect(again.value.canonical).toBe(r.value.canonical);
          expect(again.value.hostBitsSet).toBe(false);
        }
        expect(hostBitsOf(r.value.network, r.value.family, r.value.length)).toBe(0n);
        expect(r.value.hostBitsSet).toBe(r.value.address !== r.value.network);
      }),
      RUNS,
    );
  });

  it('format then parse gives the same network and length', () => {
    fc.assert(
      fc.property(fc.oneof(ipv4Prefix, ipv6Prefix), (g) => {
        const r = parseCidr(g.text);
        if (!r.ok) throw new Error(`generated text failed to parse: ${g.text}`);
        const back = parseCidr(formatCidr(r.value));
        expect(back.ok).toBe(true);
        if (back.ok) {
          expect(back.value.network).toBe(r.value.network);
          expect(back.value.length).toBe(r.value.length);
          expect(back.value.family).toBe(r.value.family);
        }
      }),
      RUNS,
    );
  });

  it('rejects a prefix length above the family maximum', () => {
    fc.assert(
      fc.property(
        ipv4Prefix,
        ipv6Prefix,
        fc.integer({ min: 33, max: 5000 }),
        fc.integer({ min: 129, max: 5000 }),
        (v4, v6, over4, over6) => {
          expect(parseCidr(`${v4.text.split('/')[0]}/${over4}`).ok).toBe(false);
          expect(parseCidr(`${v6.address}/${over6}`).ok).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it('rejects negative, fractional and non-numeric prefix lengths', () => {
    const badLength = fc.oneof(
      fc.integer({ min: 1, max: 200 }).map((n) => `-${n}`),
      fc.tuple(fc.integer({ min: 0, max: 32 }), fc.integer({ min: 0, max: 9 })).map(([a, b]) => `${a}.${b}`),
      fc.constantFrom('abc', 'x24', '24x', '', ' ', '+24', '0x10', '1e1'),
    );
    fc.assert(
      fc.property(ipv4Prefix, ipv6Prefix, badLength, (v4, v6, len) => {
        expect(parseCidr(`${v4.text.split('/')[0]}/${len}`).ok).toBe(false);
        expect(parseCidr(`${v6.address}/${len}`).ok).toBe(false);
      }),
      RUNS,
    );
  });

  it('rejects an IPv4 octet with a leading zero or above 255', () => {
    fc.assert(
      fc.property(
        octet,
        octet,
        octet,
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 256, max: 999 }),
        (a, b, c, slot, leading, big) => {
          const withBad = (bad: string): string => {
            const parts = [String(a), String(b), String(c), '1'];
            parts[slot] = bad;
            return `${parts.join('.')}/24`;
          };
          expect(parseCidr(withBad(`0${leading}`)).ok).toBe(false);
          expect(parseCidr(withBad(String(big))).ok).toBe(false);
        },
      ),
      RUNS,
    );
  });
});

// ---------------------------------------------------------------------------
// IPv6 oracle: node:net for validity, an RFC 5952 reference formatter for text.
// The reference below is deliberately independent code. It does not import from src/.
// ---------------------------------------------------------------------------

/** RFC 5952 section 4 plus the section 5 mapped-address rule: lowercase hex, no leading zeros, compress the longest run of two or more
 *  zero groups (the first one on a tie), never compress a single zero group. */
function rfc5952Reference(words: readonly number[]): string {
  // Section 5: an IPv4-mapped address (::ffff:0:0/96) is written with a dotted tail.
  const isMapped = words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff;
  if (isMapped) {
    const [hi, lo] = [words[6] as number, words[7] as number];
    return `::ffff:${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  const runs: { at: number; len: number }[] = [];
  words.forEach((w, i) => {
    const open = runs[runs.length - 1];
    if (w !== 0) return;
    if (open !== undefined && open.at + open.len === i) open.len += 1;
    else runs.push({ at: i, len: 1 });
  });
  let pick: { at: number; len: number } | undefined;
  for (const run of runs) {
    if (run.len >= 2 && (pick === undefined || run.len > pick.len)) pick = run;
  }
  const hex = words.map((w) => w.toString(16));
  if (pick === undefined) return hex.join(':');
  const left = hex.slice(0, pick.at).join(':');
  const right = hex.slice(pick.at + pick.len).join(':');
  return `${left}::${right}`;
}

function wordsOf(value: bigint): number[] {
  const out: number[] = [];
  for (let shift = 112n; shift >= 0n; shift -= 16n) out.push(Number((value >> shift) & 0xffffn));
  return out;
}

describe('IPv6 oracle', () => {
  // Valid text, valid text with one character changed, and noise from the IPv6 alphabet.
  // No '%', '/' or whitespace: zone ids are rejected on purpose and the parser trims whitespace.
  const alphabet = fc.string({ unit: fc.constantFrom(...'0123456789abcdefABCDEF:.'), maxLength: 45 });
  const mutated = fc
    .tuple(ipv6Prefix, fc.nat(), fc.constantFrom(...'0123456789abcdefgABCDEFG:.'), fc.constantFrom('replace', 'insert', 'delete'))
    .map(([g, at, ch, how]) => {
      const text = g.address;
      const i = at % (text.length + 1);
      if (how === 'insert') return text.slice(0, i) + ch + text.slice(i);
      if (how === 'delete') return text.slice(0, i) + text.slice(i + 1);
      return text.slice(0, i) + ch + text.slice(i + 1);
    });
  const candidates = fc.oneof(ipv6Prefix.map((g) => g.address), mutated, alphabet);

  it('node:net isIPv6 agrees with parseCidr(text + "/64")', () => {
    fc.assert(
      fc.property(candidates, (text) => {
        expect(parseCidr(`${text}/64`).ok, text).toBe(isIPv6(text));
      }),
      RUNS,
    );
  });

  it('canonical address equals the independent RFC 5952 reference', () => {
    fc.assert(
      fc.property(ipv6Prefix, (g) => {
        const r = parseCidr(g.text);
        if (!r.ok) throw new Error(`generated text failed to parse: ${g.text}`);
        const hostWidth = BigInt(128 - g.length);
        const networkValue = (g.value >> hostWidth) << hostWidth;
        const expected = `${rfc5952Reference(wordsOf(networkValue))}/${g.length}`;
        expect(r.value.canonical).toBe(expected);
        expect(isIPv6(expected.split('/')[0] as string)).toBe(true);
      }),
      RUNS,
    );
  });
});

// ---------------------------------------------------------------------------
// T568B
// ---------------------------------------------------------------------------

describe('T568B validator properties', () => {
  const canonical: readonly string[] = T568B_ORDER;

  it('accepts the canonical order', () => {
    expect(validateT568B([...T568B_ORDER])).toEqual({ valid: true, mismatches: [] });
  });

  it('every non-identity permutation is invalid with at least 2 mismatches', () => {
    const permutation = fc
      .shuffledSubarray([...T568B_ORDER], { minLength: 8, maxLength: 8 })
      .filter((p) => p.some((color, i) => color !== canonical[i]));
    fc.assert(
      fc.property(permutation, (p) => {
        const r = validateT568B(p);
        expect(r.valid).toBe(false);
        expect(r.mismatches.length).toBeGreaterThanOrEqual(2);
        for (const m of r.mismatches) {
          expect(m.expected).toBe(T568B_ORDER[m.pin - 1]);
          expect(m.actual).toBe(p[m.pin - 1]);
          expect(m.actual).not.toBe(m.expected);
        }
      }),
      RUNS,
    );
  });

  it('any single swap gives exactly 2 mismatches, at the swapped pins', () => {
    fc.assert(
      fc.property(
        fc.tuple(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 7 })).filter(([i, j]) => i !== j),
        ([i, j]) => {
          const swapped = [...T568B_ORDER] as string[];
          [swapped[i], swapped[j]] = [swapped[j] as string, swapped[i] as string];
          const r = validateT568B(swapped);
          expect(r.valid).toBe(false);
          expect(r.mismatches.map((m) => m.pin).sort((a, b) => a - b)).toEqual([Math.min(i, j) + 1, Math.max(i, j) + 1]);
        },
      ),
      RUNS,
    );
  });

  it('arbitrary arrays never throw, and a non-permutation carries a problem code', () => {
    const wire = fc.oneof(fc.constantFrom(...T568B_ORDER), fc.string());
    const isPermutation = (a: readonly string[]): boolean =>
      a.length === 8 && new Set(a).size === 8 && a.every((c) => canonical.includes(c));
    fc.assert(
      fc.property(fc.array(wire, { maxLength: 12 }), (a) => {
        const r = validateT568B(a);
        if (isPermutation(a)) {
          expect(r.mismatches.length === 0).toBe(r.valid);
        } else {
          expect(r.valid).toBe(false);
          expect('problems' in r && r.problems.length > 0).toBe(true);
        }
      }),
      RUNS,
    );
  });

  it('reports wrong-length, duplicate and unknown-color for the matching generated cases', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 7 }), (i, j) => {
        const dup = [...T568B_ORDER] as string[];
        dup[i] = dup[(i + 1 + (j % 7)) % 8] as string;
        const r = validateT568B(dup);
        expect('problems' in r && r.problems).toContain('duplicate');

        const short = validateT568B(canonical.slice(0, i));
        expect('problems' in short && short.problems).toContain('wrong-length');

        const unknown = [...T568B_ORDER] as string[];
        unknown[j] = 'purple';
        const u = validateT568B(unknown);
        expect('problems' in u && u.problems).toContain('unknown-color');
      }),
      RUNS,
    );
  });
});
