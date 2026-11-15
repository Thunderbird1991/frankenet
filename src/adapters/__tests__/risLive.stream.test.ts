import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterContext, WebSocketLike } from '../context';
import {
  MAX_RECONNECTS,
  PULSE_INTERVAL_MS,
  RIS_LIVE_SOURCE,
  RIS_LIVE_URL,
  RIS_SUBSCRIBE_MESSAGE,
  createRisLiveStream,
  reconnectDelayMs,
} from '../risLive';

// Frames come from a real rrc00 capture (scripts/capture-fixtures.mjs).
interface RisFixture {
  readonly raw: {
    readonly ack: { data: string };
    readonly frames: readonly { offsetMs: number; data: string }[];
  };
}
const fixture = JSON.parse(
  readFileSync(new URL('../__fixtures__/ris-live-rrc00-60s.json', import.meta.url), 'utf8'),
) as RisFixture;
const frames = fixture.raw.frames.map((f) => f.data);
const ACK = fixture.raw.ack.data;
const PONG = '{"type":"pong","data":null}'; // seen live after a client ping

type Listener = (event: { data?: unknown }) => void;

class FakeSocket implements WebSocketLike {
  readonly sent: string[] = [];
  closed = false;
  private readonly listeners: Record<string, Listener[]> = {};
  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  addEventListener(type: string, listener: Listener): void {
    (this.listeners[type] ??= []).push(listener);
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners[type] = (this.listeners[type] ?? []).filter((l) => l !== listener);
  }
  listenerCount(): number {
    return Object.values(this.listeners).reduce((n, l) => n + l.length, 0);
  }
  emit(type: 'open' | 'message' | 'close' | 'error', data?: unknown): void {
    for (const l of [...(this.listeners[type] ?? [])]) l({ data });
  }
}

function setup(withSocketFactory = true) {
  const sockets: FakeSocket[] = [];
  const ctx = {
    fetch: vi.fn() as unknown as typeof fetch,
    now: () => new Date(),
    cache: { get: () => null, set: () => false },
    bundled: { find: async () => null, listGhostEvents: async () => [], findGhost: async () => null },
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
    ...(withSocketFactory
      ? {
          webSocket: (url: string) => {
            const s = new FakeSocket(url);
            sockets.push(s);
            return s;
          },
        }
      : {}),
  } as AdapterContext;
  const last = (): FakeSocket => sockets[sockets.length - 1] as FakeSocket;
  return { ctx, sockets, last };
}

/** Connects the newest socket and acknowledges the subscription. */
function goLive(s: FakeSocket): void {
  s.emit('open');
  s.emit('message', ACK);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('reconnectDelayMs', () => {
  it('doubles from 1 s and caps at 15 s', () => {
    expect([1, 2, 3, 4, 5, 6, 100].map(reconnectDelayMs)).toEqual([1000, 2000, 4000, 8000, 15000, 15000, 15000]);
    expect(reconnectDelayMs(0)).toBe(1000);
    expect(reconnectDelayMs(Number.NaN)).toBe(1000);
  });
});

describe('connect and subscribe', () => {
  it('opens the documented URL, subscribes on open, and goes live on the ack', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    expect(stream.status()).toBe('idle');
    stream.start();
    expect(sockets).toHaveLength(1);
    expect(last().url).toBe('wss://ris-live.ripe.net/v1/ws/?client=frankenet');
    expect(RIS_LIVE_URL).toBe(last().url);
    expect(stream.status()).toBe('connecting');

    last().emit('open');
    expect(last().sent).toEqual([RIS_SUBSCRIBE_MESSAGE]);
    expect(JSON.parse(last().sent[0] as string)).toEqual({
      type: 'ris_subscribe',
      data: { host: 'rrc00', type: 'UPDATE', socketOptions: { acknowledge: true } },
    });
    expect(stream.status()).toBe('connecting'); // an open socket is not live until the ack

    last().emit('message', ACK);
    expect(stream.status()).toBe('live');
    stream.close();
  });

  it('start() twice opens one socket', () => {
    const { ctx, sockets } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    stream.start();
    expect(sockets).toHaveLength(1);
    stream.close();
  });

  it('measures the 8 s connect timeout to the ack, not to the open', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    last().emit('open');
    vi.advanceTimersByTime(7_999);
    expect(stream.status()).toBe('connecting');
    expect(last().closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(sockets[0]?.closed).toBe(true); // timed out with an open socket and no ack
    expect(stream.status()).toBe('connecting');
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2); // reconnect after 1 s
    expect(stream.stats().reconnects).toBe(1);
    stream.close();
  });

  it('an ack just before the timeout keeps the connection and leaves only the stall watchdog', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    last().emit('open');
    vi.advanceTimersByTime(7_999);
    last().emit('message', ACK);
    expect(stream.status()).toBe('live');
    expect(vi.getTimerCount()).toBe(1); // the stall watchdog, with no connect timer left
    stream.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('stall watchdog', () => {
  it('stays live while frames keep arriving, however long it runs', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    for (let s = 0; s < 120; s += 5) {
      last().emit('message', frames[0]);
      vi.advanceTimersByTime(5_000);
    }
    expect(stream.status()).toBe('live');
    stream.close();
  });

  it('treats 10 s of silence as a dead connection and reconnects', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    last().emit('message', frames[0]);
    vi.advanceTimersByTime(9_999);
    expect(stream.status()).toBe('live'); // the frame at 0 s counted for the first check
    vi.advanceTimersByTime(1);
    expect(stream.status()).toBe('live'); // the check at 10 s saw that frame and started a new window
    vi.advanceTimersByTime(10_000);
    expect(stream.status()).toBe('connecting'); // a whole window with no frame
    expect(sockets[0]?.closed).toBe(true);
    expect(sockets[0]?.listenerCount()).toBe(0);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    stream.close();
  });

  it('a server that acknowledges but never sends an update ends in replay, with no timers left', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    for (let i = 0; i < 10 && stream.status() !== 'replay'; i++) {
      vi.advanceTimersByTime(10_000); // a silent window: the watchdog fails the connection
      if (stream.status() === 'connecting') {
        vi.advanceTimersByTime(4_000); // longest backoff in use
        goLive(last());
      }
    }
    expect(stream.status()).toBe('replay');
    expect(sockets).toHaveLength(4); // the first connection and three reconnects
    expect(vi.getTimerCount()).toBe(0);
    stream.close();
  });
});

describe('hot path', () => {
  it('never JSON-parses an update frame on arrival', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    const spy = vi.spyOn(JSON, 'parse');
    try {
      for (let i = 0; i < 1_000; i++) last().emit('message', frames[i % frames.length]);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    expect(stream.stats()).toMatchObject({ received: 1_000, slowPathParses: 0 });
    stream.close();
  });

  it('an update with another layout still works, and is counted as a slow path parse', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    const original = JSON.parse(frames[0] as string) as { type: string; data: unknown };
    last().emit('message', JSON.stringify({ data: original.data, type: original.type })); // type moved to the end
    expect(stream.stats()).toMatchObject({ received: 1, slowPathParses: 1 });
    expect(stream.readPulse(0)).not.toBeNull();
    stream.close();
  });
});

describe('reconnect and replay', () => {
  it('reconnects after 1 s, 2 s and 4 s, then switches to replay', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();

    const delays = [1_000, 2_000, 4_000];
    expect(MAX_RECONNECTS).toBe(delays.length);
    delays.forEach((delay, i) => {
      last().emit('close'); // failure number i + 1
      expect(stream.status()).toBe('connecting');
      vi.advanceTimersByTime(delay - 1);
      expect(sockets).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(i + 2);
    });

    last().emit('close'); // the last reconnect also fails
    expect(stream.status()).toBe('replay');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(4); // no further attempts
    expect(stream.stats().reconnects).toBe(3);
    stream.close();
  });

  it('a socket error followed by a close counts as one failure', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    last().emit('error');
    last().emit('close');
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    stream.close();
  });

  it('the first update after a reconnect resets the failure count, so a later drop starts again at 1 s', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    last().emit('close');
    vi.advanceTimersByTime(1_000);
    last().emit('close');
    vi.advanceTimersByTime(2_000);
    goLive(last());
    expect(stream.status()).toBe('live');
    last().emit('message', frames[0]); // the first update proves the connection recovered

    last().emit('close'); // an unexpected drop while live
    expect(stream.status()).toBe('connecting');
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(4);
    stream.close();
  });

  it('without a WebSocket factory the stream ends up in replay', () => {
    const { ctx } = setup(false);
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    vi.advanceTimersByTime(1_000 + 2_000 + 4_000);
    expect(stream.status()).toBe('replay');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a constructed ris_error frame sets status error with its message, then replay', () => {
    // ris_error has not been seen live, so this frame is constructed to test the mechanics.
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    last().emit('open');
    last().emit('message', '{"type":"ris_error","data":{"message":"bad subscription"}}');
    expect(stream.status()).toBe('error');
    expect(stream.lastError()).toBe('bad subscription');
    expect(last().closed).toBe(true);
    vi.advanceTimersByTime(0);
    expect(stream.status()).toBe('replay');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('reading pulses', () => {
  it('returns the newest buffered update with LIVE_STREAM and the message timestamp', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    const [older, newer] = frames.filter((f) => !f.includes('"path":[]')).slice(0, 2) as [string, string];
    last().emit('message', older);
    last().emit('message', newer);

    const pulse = stream.readPulse(1_000);
    const expectedId = (JSON.parse(newer) as { data: { id: string; timestamp: number } }).data;
    expect(pulse?.update.id).toBe(expectedId.id);
    expect(pulse?.provenance).toEqual({
      badge: 'LIVE_STREAM',
      source: RIS_LIVE_SOURCE,
      capturedAt: new Date(Math.round(expectedId.timestamp * 1000)).toISOString(),
    });
    expect(stream.stats()).toMatchObject({ received: 2, dropped: 0 });
    stream.close();
  });

  it('returns null before the ack and when nothing is buffered', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    expect(stream.readPulse(0)).toBeNull(); // idle
    stream.start();
    last().emit('open');
    last().emit('message', frames[0]);
    expect(stream.readPulse(0)).toBeNull(); // connecting
    last().emit('message', ACK);
    stream.close();
    expect(stream.readPulse(10_000)).toBeNull(); // closed
  });

  it('at 1000 messages per simulated second, returns no more than 4 pulses', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({ capacity: 100 }, ctx); // smaller than 250 ms of traffic
    stream.start();
    goLive(last());

    let pulses = 0;
    const times: number[] = [];
    for (let ms = 0; ms < 3_000; ms++) {
      last().emit('message', frames[ms % frames.length]); // one message per millisecond
      if (stream.readPulse(ms) !== null) {
        pulses++;
        times.push(ms);
      }
    }
    expect(pulses).toBe(12); // 4 per second over 3 simulated seconds
    for (let i = 1; i < times.length; i++) {
      expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThanOrEqual(PULSE_INTERVAL_MS);
    }
    const s = stream.stats();
    expect(s.received).toBe(3_000);
    expect(s.dropped).toBeGreaterThan(0); // the buffer overwrote the oldest frames instead of growing
    stream.close();
  });

  it('a failed read does not start the throttle window', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    expect(stream.readPulse(0)).toBeNull();
    last().emit('message', frames[0]);
    expect(stream.readPulse(10)).not.toBeNull(); // 10 ms after an empty read is still allowed
    stream.close();
  });

  it('skips a malformed buffered frame and counts it', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    last().emit('message', frames[0]);
    last().emit('message', '{"type":"ris_message","data":{"broken":true}}');
    const pulse = stream.readPulse(0);
    expect(pulse).not.toBeNull();
    expect(stream.stats().malformed).toBe(1);
    stream.close();
  });

  it('ignores pong and binary frames, and still buffers a ris_message with another key order', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    last().emit('message', PONG);
    last().emit('message', new Uint8Array([1, 2, 3]));
    expect(stream.stats().received).toBe(0);
    expect(stream.status()).toBe('live');

    const original = JSON.parse(frames[0] as string) as { type: string; data: unknown };
    last().emit('message', JSON.stringify({ data: original.data, type: original.type }));
    expect(stream.stats().received).toBe(1);
    expect(stream.readPulse(0)).not.toBeNull();
    stream.close();
  });

  it('drops frames from a dead connection, so they are never read as live', () => {
    const { ctx, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    goLive(last());
    last().emit('message', frames[0]);
    last().emit('close');
    vi.advanceTimersByTime(1_000);
    goLive(last());
    expect(stream.readPulse(0)).toBeNull();
    stream.close();
  });
});

describe('close', () => {
  it('closes the socket, removes listeners, clears timers and is safe to call twice', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    expect(vi.getTimerCount()).toBe(1); // the connect timer
    stream.close();
    expect(stream.status()).toBe('closed');
    expect(sockets[0]?.closed).toBe(true);
    expect(last().listenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(() => stream.close()).not.toThrow();
    stream.start();
    expect(sockets).toHaveLength(1); // a closed stream stays closed
  });

  it('cancels a pending reconnect', () => {
    const { ctx, sockets, last } = setup();
    const stream = createRisLiveStream({}, ctx);
    stream.start();
    last().emit('close');
    expect(vi.getTimerCount()).toBe(1); // the reconnect timer
    stream.close();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });
});
