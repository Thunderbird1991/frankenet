import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRisBuffer, parseRisUpdate, takeNewestUpdate } from '../risLive';

// The fixture is a real rrc00 capture written by scripts/capture-fixtures.mjs.
interface RisFixture {
  readonly source: string;
  readonly capturedAt: string;
  readonly raw: { readonly frames: readonly { offsetMs: number; data: string }[] };
}

const fixture = JSON.parse(
  readFileSync(new URL('../__fixtures__/ris-live-rrc00-60s.json', import.meta.url), 'utf8'),
) as RisFixture;

interface RawData {
  timestamp: number;
  peer: string;
  peer_asn: string;
  id: string;
  host: string;
  path: (number | number[])[];
  community?: number[][];
  origin?: string;
  announcements: { next_hop: string; prefixes: string[] }[];
  withdrawals: string[];
}
const dataOf = (text: string): RawData => (JSON.parse(text) as { data: RawData }).data;
const frames = fixture.raw.frames.map((f) => f.data);

const withdrawalOnly = frames.find((t) => {
  const d = dataOf(t);
  return d.announcements.length === 0 && d.withdrawals.length > 0;
});
// A real update whose path ends in an AS_SET.
const asSet = frames.find((t) => Array.isArray(dataOf(t).path.at(-1)));
const plain = frames.find((t) => {
  const d = dataOf(t);
  return d.path.length > 0 && d.path.every((p) => typeof p === 'number') && d.origin === 'IGP';
});

describe('parseRisUpdate with real frames', () => {
  it('the fixture holds the frames these tests need', () => {
    expect(withdrawalOnly).toBeDefined();
    expect(asSet).toBeDefined();
    expect(plain).toBeDefined();
  });

  it('parses every kept frame, and each field follows the rules', () => {
    expect(frames.length).toBeGreaterThan(500);
    for (const text of frames) {
      const r = parseRisUpdate(text);
      expect(r.ok, text).toBe(true);
      if (!r.ok) continue;
      const d = dataOf(text);
      const last = d.path[d.path.length - 1];
      expect(r.value.peerAsn).toBe(Number(d.peer_asn));
      expect(r.value.timestampMs).toBe(Math.round(d.timestamp * 1000));
      expect(r.value.originAsn).toBe(typeof last === 'number' ? last : null);
      expect(r.value.announced).toEqual(d.announcements.flatMap((a) => a.prefixes));
      expect(r.value.withdrawn).toEqual(d.withdrawals);
      expect(r.value.host).toBe('rrc00.ripe.net');
      expect(Number.isNaN(r.value.originAsn ?? 0)).toBe(false);
    }
  });

  it('peer_asn string becomes a number, timestamp seconds become milliseconds', () => {
    const d = dataOf(plain as string);
    const r = parseRisUpdate(plain as string);
    if (!r.ok) throw new Error('expected ok');
    expect(typeof d.peer_asn).toBe('string');
    expect(typeof r.value.peerAsn).toBe('number');
    expect(r.value.timestampMs).toBeGreaterThan(d.timestamp * 1000 - 1);
    expect(Number.isInteger(r.value.timestampMs)).toBe(true);
  });

  it('originAsn is the last path element, and the origin field "IGP" is ignored', () => {
    const d = dataOf(plain as string);
    const r = parseRisUpdate(plain as string);
    if (!r.ok) throw new Error('expected ok');
    expect(d.origin).toBe('IGP');
    expect(r.value.originAsn).toBe(d.path[d.path.length - 1]);
    expect(r.value.path).toEqual(d.path);
    expect(r.value).not.toHaveProperty('origin');
  });

  it('a withdrawal-only update has originAsn null', () => {
    const r = parseRisUpdate(withdrawalOnly as string);
    if (!r.ok) throw new Error('expected ok');
    expect(r.value.originAsn).toBeNull();
    expect(r.value.path).toEqual([]);
    expect(r.value.announced).toEqual([]);
    expect(r.value.withdrawn.length).toBeGreaterThan(0);
  });

  it('an AS_SET path keeps the nested array and gives originAsn null when it ends the path', () => {
    const d = dataOf(asSet as string);
    const r = parseRisUpdate(asSet as string);
    if (!r.ok) throw new Error('expected ok');
    expect(r.value.path).toEqual(d.path);
    expect(Array.isArray(r.value.path[r.value.path.length - 1])).toBe(true);
    expect(r.value.originAsn).toBeNull();
  });

  it('handles the IGP and INCOMPLETE ORIGIN attribute values without using them as an ASN', () => {
    const seen = new Set(frames.map((t) => dataOf(t).origin));
    expect(seen.has('IGP')).toBe(true);
    for (const t of frames.filter((x) => dataOf(x).origin === 'INCOMPLETE')) {
      const r = parseRisUpdate(t);
      const last = dataOf(t).path.at(-1);
      expect(r.ok && r.value.originAsn).toBe(typeof last === 'number' ? last : null);
    }
    expect(frames.some((x) => dataOf(x).origin === 'INCOMPLETE')).toBe(true);
  });

  it('flattens prefixes across several announcements, and reads communities', () => {
    const multi = frames.find((t) => {
      const d = dataOf(t);
      return d.announcements.reduce((n, a) => n + a.prefixes.length, 0) > 1 && (d.community?.length ?? 0) > 0;
    });
    expect(multi).toBeDefined();
    const d = dataOf(multi as string);
    const r = parseRisUpdate(multi as string);
    if (!r.ok) throw new Error('expected ok');
    expect(r.value.announced).toEqual(d.announcements.flatMap((a) => a.prefixes));
    expect(r.value.communities).toEqual(d.community);
  });
});

describe('parseRisUpdate rejects bad frames without throwing', () => {
  const mutate = (change: (d: Record<string, unknown>) => void): string => {
    const frame = JSON.parse(plain as string) as { data: Record<string, unknown> };
    change(frame.data);
    return JSON.stringify(frame);
  };

  it('mutated frame: origin "EGP" is ignored like any other ORIGIN attribute', () => {
    const r = parseRisUpdate(mutate((d) => (d['origin'] = 'EGP')));
    const d = dataOf(plain as string);
    expect(r.ok && r.value.originAsn).toBe(d.path.at(-1));
  });

  it('mutated frame: an AS_SET in the middle of the path leaves originAsn as the last plain ASN', () => {
    const r = parseRisUpdate(mutate((d) => (d['path'] = [100, [200, 300], 400])));
    expect(r.ok && r.value.originAsn).toBe(400);
    expect(r.ok && r.value.path).toEqual([100, [200, 300], 400]);
  });

  it.each([
    ['not JSON', 'not json at all', 'parse'],
    ['a JSON array', '[1,2]', 'schema'],
    ['empty text', '', 'parse'],
    ['a pong frame (real shape)', '{"type":"pong","data":null}', 'schema'],
    ['an ack frame (real shape)', '{"type":"ris_subscribe_ok","data":{}}', 'schema'],
  ])('%s', (_name, text, kind) => {
    const r = parseRisUpdate(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe(kind);
  });

  it.each([
    ['mutated frame: timestamp is a string', (d: Record<string, unknown>) => (d['timestamp'] = '1794753610'), 'data.timestamp'],
    ['mutated frame: peer_asn is not an ASN', (d: Record<string, unknown>) => (d['peer_asn'] = 'abc'), 'data.peer_asn'],
    ['mutated frame: AS0 in the path (RFC 7607)', (d: Record<string, unknown>) => (d['path'] = [0, 1]), 'data.path[0]'],
    ['mutated frame: path has a string element', (d: Record<string, unknown>) => (d['path'] = [1, 'x']), 'data.path[1]'],
    ['mutated frame: path has an AS_SET with a string', (d: Record<string, unknown>) => (d['path'] = [1, [2, 'x']]), 'data.path[1]'],
    ['mutated frame: announcements missing', (d: Record<string, unknown>) => delete d['announcements'], 'data.announcements'],
    ['mutated frame: withdrawals not strings', (d: Record<string, unknown>) => (d['withdrawals'] = [1]), 'data.withdrawals'],
    ['mutated frame: community malformed', (d: Record<string, unknown>) => (d['community'] = [['a']]), 'data.community'],
  ])('%s', (_name, change, path) => {
    const r = parseRisUpdate(mutate(change));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ kind: 'schema', path });
  });
});

describe('ring buffer', () => {
  it('returns the newest first and counts received', () => {
    const b = createRisBuffer(4);
    for (const s of ['a', 'b', 'c']) b.push(s);
    expect(b.size).toBe(3);
    expect([b.popNewest(), b.popNewest(), b.popNewest(), b.popNewest()]).toEqual(['c', 'b', 'a', null]);
    expect(b.stats()).toEqual({ received: 3, dropped: 0, discarded: 0 });
  });

  it('on overflow the oldest frames are overwritten and counted as dropped', () => {
    const b = createRisBuffer(3);
    for (const s of ['1', '2', '3', '4', '5']) b.push(s);
    expect(b.size).toBe(3);
    expect(b.stats()).toEqual({ received: 5, dropped: 2, discarded: 0 });
    expect([b.popNewest(), b.popNewest(), b.popNewest()]).toEqual(['5', '4', '3']);
  });

  it('memory is bounded: a long run keeps size at capacity', () => {
    const b = createRisBuffer(100);
    for (let i = 0; i < 10_000; i++) b.push(frames[i % frames.length] as string);
    expect(b.size).toBe(100);
    expect(b.stats()).toMatchObject({ received: 10_000, dropped: 9_900 });
  });

  it('keeps working after a wrap and a partial pop', () => {
    const b = createRisBuffer(3);
    for (const s of ['1', '2', '3', '4']) b.push(s); // holds 2,3,4
    expect(b.popNewest()).toBe('4');
    b.push('5'); // holds 2,3,5
    expect([b.popNewest(), b.popNewest(), b.popNewest()]).toEqual(['5', '3', '2']);
  });

  it('clear removes everything, reports the count, and releases the frames', () => {
    const b = createRisBuffer(5);
    for (const s of ['1', '2', '3']) b.push(s);
    expect(b.clear()).toBe(3);
    expect(b.size).toBe(0);
    expect(b.popNewest()).toBeNull();
    expect(b.stats().discarded).toBe(3);
    expect(b.clear()).toBe(0);
  });

  it('a bad capacity falls back to the default instead of throwing', () => {
    for (const c of [0, -1, 1.5, Number.NaN]) expect(createRisBuffer(c).capacity).toBe(512);
  });
});

describe('takeNewestUpdate', () => {
  it('skips a malformed frame, counts it, and returns the next newest update', () => {
    const b = createRisBuffer(10);
    b.push(plain as string);
    b.push('garbage');
    b.push('{"type":"pong","data":null}');
    const r = takeNewestUpdate(b);
    expect(r.malformed).toBe(2);
    expect(r.update?.originAsn).toBe((dataOf(plain as string).path.at(-1) as number));
    expect(b.size).toBe(0);
  });

  it('returns null when the buffer holds nothing parseable, or nothing', () => {
    const b = createRisBuffer(3);
    expect(takeNewestUpdate(b)).toEqual({ update: null, malformed: 0 });
    b.push('garbage');
    expect(takeNewestUpdate(b)).toEqual({ update: null, malformed: 1 });
  });

  it('takes the newest update, not the oldest, and leaves older frames in place', () => {
    const [a, c] = frames.filter((t) => dataOf(t).path.length > 0).slice(0, 2) as [string, string];
    const b = createRisBuffer(10);
    b.push(a);
    b.push(c);
    const r = takeNewestUpdate(b);
    expect(r.update?.id).toBe(dataOf(c).id);
    expect(b.size).toBe(1);
  });
});
