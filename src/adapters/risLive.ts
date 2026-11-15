// RIPE RIS Live. See .kiro/specs/data-layer/design.md section 7.6.
//
// This file holds the pure parts first: the update parser and the ring buffer.
// Live data never touches the render loop directly: frames are pushed into a fixed size
// ring buffer as raw strings and parsed lazily, only when the render loop asks for a pulse.

import { createDefaultContext } from './context';
import type { AdapterContext, WebSocketLike } from './context';
import { TIMEOUTS } from './http/timeouts';
import { normalizeAsn } from './normalize/asn';
import { adapterError, err, ok } from './types';
import { isIsoUtc } from './cache/snapshot';
import type { AdapterError, Provenance, Result } from './types';

export interface RisUpdate {
  readonly timestampMs: number;
  readonly peerIp: string;
  readonly peerAsn: number;
  readonly host: string; // 'rrc00.ripe.net'
  readonly id: string;
  /** AS path. An AS_SET is a nested array. */
  readonly path: readonly (number | readonly number[])[];
  /**
   * Last path element when it is a plain ASN. Null for a withdrawal-only update or when the path
   * ends in an AS_SET. It describes the `announced` prefixes only, never the `withdrawn` ones:
   * a withdrawal carries no path.
   */
  readonly originAsn: number | null;
  /** Flattened `announcements[].prefixes`. */
  readonly announced: readonly string[];
  readonly withdrawn: readonly string[];
  readonly communities: readonly (readonly number[])[];
}

function bad(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isAsnNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 4_294_967_295;
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/**
 * Parses the text of one `ris_message` frame. `peer_asn` is a string upstream, `timestamp` is float
 * seconds, and the `origin` field is the BGP ORIGIN attribute (IGP, EGP, INCOMPLETE), not an ASN,
 * so it is ignored. Never throws.
 */
export function parseRisUpdate(text: string): Result<RisUpdate, AdapterError> {
  let frame: unknown;
  try {
    frame = JSON.parse(text);
  } catch {
    return err(adapterError('parse', 'RIS Live frame is not valid JSON'));
  }
  if (!isRecord(frame)) return bad('$', 'frame must be an object');
  if (frame['type'] !== 'ris_message') return bad('type', 'frame is not a ris_message');
  const d = frame['data'];
  if (!isRecord(d)) return bad('data', 'data must be an object');

  const ts = d['timestamp'];
  // 8.64e12 s is the largest time a JavaScript Date can hold, so toISOString cannot throw later.
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts < 0 || ts > 8.64e12) return bad('data.timestamp', 'timestamp must be seconds as a number');

  const peerIp = d['peer'];
  if (typeof peerIp !== 'string') return bad('data.peer', 'peer must be a string');

  const peer = d['peer_asn'];
  const peerNorm = typeof peer === 'string' || typeof peer === 'number' ? normalizeAsn(String(peer)) : null;
  if (peerNorm === null || !peerNorm.ok) return bad('data.peer_asn', 'peer_asn must be an ASN');

  const host = d['host'];
  const id = d['id'];
  if (typeof host !== 'string') return bad('data.host', 'host must be a string');
  if (typeof id !== 'string') return bad('data.id', 'id must be a string');

  const rawPath = d['path'];
  if (!Array.isArray(rawPath)) return bad('data.path', 'path must be an array');
  const path: (number | readonly number[])[] = [];
  for (let i = 0; i < rawPath.length; i++) {
    const hop: unknown = rawPath[i];
    // AS0 must never appear in an AS_PATH (RFC 7607), so a frame that has it is malformed.
    if (isAsnNumber(hop) && hop !== 0) path.push(hop);
    else if (Array.isArray(hop) && hop.every((a) => isAsnNumber(a) && a !== 0)) path.push(hop as number[]);
    else return bad(`data.path[${i}]`, 'path element must be an ASN or an AS_SET of ASNs');
  }
  const last = path[path.length - 1];
  const originAsn = typeof last === 'number' ? last : null;

  const announced: string[] = [];
  const rawAnn = d['announcements'];
  if (!Array.isArray(rawAnn)) return bad('data.announcements', 'announcements must be an array');
  for (let i = 0; i < rawAnn.length; i++) {
    const a: unknown = rawAnn[i];
    const prefixes = isRecord(a) ? a['prefixes'] : undefined;
    if (!isStringArray(prefixes)) return bad(`data.announcements[${i}].prefixes`, 'prefixes must be an array of strings');
    for (const p of prefixes) announced.push(p);
  }

  const withdrawn = d['withdrawals'];
  if (!isStringArray(withdrawn)) return bad('data.withdrawals', 'withdrawals must be an array of strings');

  const rawCommunities = d['community'] ?? [];
  if (!Array.isArray(rawCommunities) || !rawCommunities.every((c) => Array.isArray(c) && c.every(isAsnNumber))) {
    return bad('data.community', 'community must be an array of number arrays');
  }

  return ok({
    timestampMs: Math.round(ts * 1000),
    peerIp,
    peerAsn: peerNorm.value.asn,
    host,
    id,
    path,
    originAsn,
    announced,
    withdrawn,
    communities: rawCommunities as number[][],
  });
}

// ---------------------------------------------------------------------------
// Ring buffer of raw frame strings
// ---------------------------------------------------------------------------

export interface RisBufferStats {
  /** Frames pushed, ever. */
  readonly received: number;
  /** Frames overwritten because the buffer was full, never read. */
  readonly dropped: number;
  /** Frames removed by `clear()` (for example older frames discarded after a newer one was read). */
  readonly discarded: number;
}

export interface RisBuffer {
  push(frame: string): void;
  /** Removes and returns the newest frame, or null when empty. */
  popNewest(): string | null;
  /** Removes every frame and returns how many were removed. */
  clear(): number;
  readonly size: number;
  readonly capacity: number;
  stats(): RisBufferStats;
}

const DEFAULT_CAPACITY = 512;

/** Fixed capacity. The oldest frame is overwritten when full, so memory cannot grow. */
export function createRisBuffer(capacity: number = DEFAULT_CAPACITY): RisBuffer {
  const cap = Number.isInteger(capacity) && capacity >= 1 ? capacity : DEFAULT_CAPACITY;
  const slots: (string | undefined)[] = new Array<string | undefined>(cap).fill(undefined);
  let head = 0; // index of the next write
  let size = 0;
  let received = 0;
  let dropped = 0;
  let discarded = 0;

  return {
    push(frame) {
      received++;
      if (size === cap) dropped++;
      else size++;
      slots[head] = frame;
      head = (head + 1) % cap;
    },
    popNewest() {
      if (size === 0) return null;
      head = (head - 1 + cap) % cap;
      const frame = slots[head] ?? null;
      slots[head] = undefined; // release the string
      size--;
      return frame;
    },
    clear() {
      const n = size;
      slots.fill(undefined);
      head = 0;
      size = 0;
      discarded += n;
      return n;
    },
    get size() {
      return size;
    },
    capacity: cap,
    stats: () => ({ received, dropped, discarded }),
  };
}

const NOTHING: { readonly update: null; readonly malformed: 0 } = Object.freeze({ update: null, malformed: 0 } as const);

/**
 * Takes the newest parseable update from the buffer. A frame that fails to parse is skipped and
 * counted, and the next newest is tried. Frames older than the one returned stay in the buffer.
 */
export function takeNewestUpdate(buffer: RisBuffer): { update: RisUpdate | null; malformed: number } {
  let malformed = 0;
  for (;;) {
    const frame = buffer.popNewest();
    // The empty result is shared, so an idle render loop allocates nothing here.
    if (frame === null) return malformed === 0 ? NOTHING : { update: null, malformed };
    const parsed = parseRisUpdate(frame);
    if (parsed.ok) return { update: parsed.value, malformed };
    malformed++;
  }
}

// ---------------------------------------------------------------------------
// Live stream
// ---------------------------------------------------------------------------

export const RIS_LIVE_URL = 'wss://ris-live.ripe.net/v1/ws/?client=frankenet';
/** Shown as the provenance source of a live pulse. */
export const RIS_LIVE_SOURCE = 'wss://ris-live.ripe.net/v1/ws/';
export const RIS_SUBSCRIBE_MESSAGE = JSON.stringify({
  type: 'ris_subscribe',
  data: { host: 'rrc00', type: 'UPDATE', socketOptions: { acknowledge: true } },
});

/** At most one pulse per 250 ms, so a consumer reads at most 4 per second. */
export const PULSE_INTERVAL_MS = 250;
/** No update for this long while 'live' means the connection is dead. rrc00 sends hundreds a second. */
export const STALL_TIMEOUT_MS = 10_000;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_CAP_MS = 15_000;

/** Delay before reconnect attempt `n` (1-based): 1 s, 2 s, 4 s, 8 s, then 15 s for every later attempt. */
export function reconnectDelayMs(n: number): number {
  const step = Number.isFinite(n) ? Math.trunc(n) : 1;
  const exp = Math.max(0, Math.min(step - 1, 30));
  return Math.min(BACKOFF_BASE_MS * 2 ** exp, BACKOFF_CAP_MS);
}

/** Snapshot name of the bundled replay sample. */
export const RIS_SAMPLE_SNAPSHOT_NAME = 'ris-live-rrc00-sample';
/** Snapshot name of a ghost event's RIS Live capture, looked up when `ghostEvent` is set. */
export const risGhostSnapshotName = (eventId: string): string => `ghost-${eventId}-ris-live`;

/**
 * 'connecting': the first connection attempt, before anything has failed. No pulses yet.
 * 'live': subscribed (`ris_subscribe_ok` received). Pulses are LIVE_STREAM.
 * 'replay': the live feed is not available, so pulses come from a snapshot. The stream keeps
 *   reconnecting in the background and returns to 'live' on the next ack. Replay does not promise
 *   data: when no snapshot could be loaded, `readPulse` returns null and `lastError()` says why.
 *   After a `ris_error` there is no background reconnect.
 */
export type RisStatus = 'idle' | 'connecting' | 'live' | 'error' | 'replay' | 'closed';

export interface RisPulse {
  readonly update: RisUpdate;
  readonly provenance: Provenance;
}

export interface RisLiveStats {
  readonly received: number;
  readonly dropped: number;
  readonly replayed: number;
  readonly reconnects: number;
  /** Buffered frames that failed to parse when a pulse was read. */
  readonly malformed: number;
  /** Update frames that missed the cheap type check and were JSON-parsed on arrival. Should stay 0. */
  readonly slowPathParses: number;
}

export interface RisLiveStream {
  start(): void;
  /** At most one pulse per 250 ms. Takes the newest buffered update. Null when there is none. */
  readPulse(nowMs: number): RisPulse | null;
  status(): RisStatus;
  /**
   * The latest problem worth telling the user: the message of a `ris_error` frame, why replay has
   * no data, or that a requested ghost capture was not available. Null when there is none.
   */
  lastError(): string | null;
  stats(): RisLiveStats;
  close(): void;
}

export interface RisLiveOptions {
  readonly ghostEvent?: string;
  readonly capacity?: number;
}

/** The control frames are rare, so only those are parsed on arrival. Updates stay raw strings. */
function controlFrame(text: string): { type: string; message: string | null } | null {
  try {
    const f: unknown = JSON.parse(text);
    if (!isRecord(f) || typeof f['type'] !== 'string') return null;
    const data = f['data'];
    const message = isRecord(data) && typeof data['message'] === 'string' ? data['message'] : null;
    return { type: f['type'], message };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Replay
// ---------------------------------------------------------------------------

interface ReplayFrame {
  /** Milliseconds after the ack of the original capture. */
  readonly offsetMs: number;
  readonly data: string;
}

interface ReplayData {
  readonly frames: readonly ReplayFrame[];
  /** Length of one pass. The replay loops, so a short sample keeps going. */
  readonly loopMs: number;
  readonly provenance: Provenance;
  /** Set when the replay is not what was asked for, for example a ghost capture was missing. */
  readonly notice: string | null;
}

/**
 * Narrows the `raw` of a bundled RIS Live capture: `{ ack?: { offsetMs }, sampling?, frames: [{ offsetMs, data }] }`.
 * `note` says the frames are a thinned sample, so the UI can show it beside the badge.
 */
function parseReplayRaw(raw: unknown): Result<{ frames: ReplayFrame[]; loopMs: number; note: string | null }, AdapterError> {
  if (!isRecord(raw)) return bad('raw', 'RIS Live capture must be an object');
  const list = raw['frames'];
  if (!Array.isArray(list) || list.length === 0) return bad('raw.frames', 'frames must be a non-empty array');
  const ack = raw['ack'];
  const baseCandidate = isRecord(ack) ? ack['offsetMs'] : undefined;
  const frames: ReplayFrame[] = [];
  let base: number | null = typeof baseCandidate === 'number' && Number.isFinite(baseCandidate) ? baseCandidate : null;
  let previous = -1;
  for (let i = 0; i < list.length; i++) {
    const f: unknown = list[i];
    if (!isRecord(f) || typeof f['offsetMs'] !== 'number' || !Number.isFinite(f['offsetMs']) || typeof f['data'] !== 'string') {
      return bad(`raw.frames[${i}]`, 'frame must be { offsetMs, data }');
    }
    if (f['offsetMs'] < previous) return bad(`raw.frames[${i}].offsetMs`, 'frame offsets must not decrease');
    previous = f['offsetMs'];
    base ??= f['offsetMs'];
    frames.push({ offsetMs: Math.max(0, f['offsetMs'] - base), data: f['data'] });
  }
  const last = frames[frames.length - 1] as ReplayFrame;
  const sampling = raw['sampling'];
  const every = isRecord(sampling) ? sampling['everyNthUpdate'] : undefined;
  const note =
    typeof every === 'number' && Number.isInteger(every) && every > 1
      ? `Sampled replay: every ${every}th update of a recorded rrc00 capture, played in a loop.`
      : null;
  return ok({ frames, loopMs: last.offsetMs + PULSE_INTERVAL_MS, note });
}

/**
 * Finds what to replay. With a ghost event: that event's RIS Live ghost snapshot, only with a
 * manifest, badge HISTORICAL_GHOST. Otherwise, or when no ghost capture exists, the newest bundled
 * sample with badge CACHED_SNAPSHOT. The snapshot's own `capturedAt` is kept.
 *
 * RIS Live only streams the present, so a ghost capture cannot be recorded from it after the fact.
 * A real ghost (named `ghost-<eventId>-ris-live`) has to be converted by a script from a real
 * archive such as RIPE RIS MRT dumps or RIPEstat bgp-updates, with that archive as its `source`.
 */
async function loadReplay(context: AdapterContext, ghostEvent: string | undefined): Promise<Result<ReplayData, AdapterError>> {
  const problems: string[] = [];
  try {
    if (ghostEvent !== undefined) {
      const snap = await context.bundled.findGhost(ghostEvent, risGhostSnapshotName(ghostEvent));
      const manifest = (await context.bundled.listGhostEvents()).find((m) => m.id === ghostEvent);
      if (snap !== null && manifest !== undefined && snap.provenance === 'HISTORICAL_GHOST' && isIsoUtc(snap.capturedAt)) {
        const parsed = parseReplayRaw(snap.raw);
        if (parsed.ok) {
          return ok({
            ...parsed.value,
            frames: parsed.value.frames,
            loopMs: parsed.value.loopMs,
            notice: null,
            provenance: {
              badge: 'HISTORICAL_GHOST',
              source: snap.source,
              capturedAt: snap.capturedAt,
              ghostEvent: { id: manifest.id, title: manifest.title, occurredAt: manifest.occurredAt },
              ...(parsed.value.note !== null ? { note: parsed.value.note } : {}),
            },
          });
        }
        problems.push(parsed.error.message);
      } else {
        problems.push(`no ghost capture for ${ghostEvent}`);
      }
    }
    const snap = await context.bundled.find(RIS_SAMPLE_SNAPSHOT_NAME);
    if (snap === null) {
      problems.push(`no bundled snapshot ${RIS_SAMPLE_SNAPSHOT_NAME}`);
    } else if (snap.provenance !== 'CACHED_SNAPSHOT' || !isIsoUtc(snap.capturedAt)) {
      problems.push('bundled snapshot has the wrong provenance or capturedAt');
    } else {
      const parsed = parseReplayRaw(snap.raw);
      if (parsed.ok) {
        return ok({
          frames: parsed.value.frames,
          loopMs: parsed.value.loopMs,
          notice: problems.length > 0 ? `${problems.join('; ')}; replaying the bundled sample instead` : null,
          provenance: {
            badge: 'CACHED_SNAPSHOT',
            source: snap.source,
            capturedAt: snap.capturedAt,
            ...(parsed.value.note !== null ? { note: parsed.value.note } : {}),
          },
        });
      }
      problems.push(parsed.error.message);
    }
  } catch (e) {
    problems.push(e instanceof Error ? e.message : 'bundled loader failed');
  }
  return err(adapterError('unavailable', `No RIS Live replay available: ${problems.join('; ')}`));
}

let defaultContext: AdapterContext | undefined;

export function createRisLiveStream(opts: RisLiveOptions = {}, ctx?: AdapterContext): RisLiveStream {
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const buffer = createRisBuffer(opts.capacity);

  let status: RisStatus = 'idle';
  let socket: WebSocketLike | null = null;
  let detach: (() => void) | null = null;
  let connectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let errorTimer: ReturnType<typeof setTimeout> | null = null;
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let framesSinceCheck = 0; // update frames seen since the watchdog last looked
  let failCurrent: (() => void) | null = null; // fails the current connection attempt, once
  let slowPathParses = 0;
  let failures = 0; // consecutive failed connections since an update last arrived
  let reconnects = 0;
  let malformed = 0;
  let lastPulseAtMs: number | null = null;
  let lastErrorMessage: string | null = null;
  let replay: ReplayData | null = null;
  let replayStartMs: number | null = null;
  let replayLastKey = -1; // cycle * frames + index of the last frame emitted
  let replayed = 0;
  let replayLoading = false;

  const clearTimers = (): void => {
    if (connectTimer !== null) clearTimeout(connectTimer);
    if (reconnectTimer !== null) clearTimeout(reconnectTimer);
    if (errorTimer !== null) clearTimeout(errorTimer);
    if (watchdogTimer !== null) clearTimeout(watchdogTimer);
    connectTimer = reconnectTimer = errorTimer = watchdogTimer = null;
  };

  // A socket that stops delivering without a close or error event would stay 'live' forever.
  // rrc00 sends hundreds of updates a second, so a silent window means the connection is dead.
  const armWatchdog = (): void => {
    if (watchdogTimer !== null) clearTimeout(watchdogTimer);
    framesSinceCheck = 0;
    watchdogTimer = setTimeout(function check() {
      watchdogTimer = null;
      if (status !== 'live') return;
      if (framesSinceCheck === 0) {
        failCurrent?.();
        return;
      }
      framesSinceCheck = 0;
      watchdogTimer = setTimeout(check, STALL_TIMEOUT_MS);
    }, STALL_TIMEOUT_MS);
  };

  const dropSocket = (): void => {
    detach?.();
    detach = null;
    const s = socket;
    socket = null;
    try {
      s?.close();
    } catch {
      // already closed
    }
  };

  /** Starts serving replay pulses. The replay data is loaded once and kept for later outages. */
  const startReplay = (): void => {
    if (status === 'replay' || status === 'closed') return;
    status = 'replay';
    replayStartMs = null; // each outage replays from the start of the sample
    replayLastKey = -1;
    if (replay === null && !replayLoading) {
      replayLoading = true;
      void loadReplay(context, opts.ghostEvent).then((r) => {
        replayLoading = false;
        if (status === 'closed') return; // closed while loading
        if (r.ok) {
          replay = r.value;
          if (r.value.notice !== null) lastErrorMessage = r.value.notice;
        } else {
          lastErrorMessage = r.error.message;
        }
      });
    }
  };

  // A failed connect, a stall or a drop starts replay at once and keeps trying to reconnect in the
  // background with exponential backoff (1 s, 2 s, 4 s, 8 s, then every 15 s). The ack switches
  // the stream back to live.
  const onConnectionFailed = (): void => {
    if (status === 'closed') return;
    if (connectTimer !== null) clearTimeout(connectTimer);
    if (watchdogTimer !== null) clearTimeout(watchdogTimer);
    if (reconnectTimer !== null) clearTimeout(reconnectTimer);
    connectTimer = watchdogTimer = reconnectTimer = null;
    failCurrent = null;
    dropSocket();
    buffer.clear(); // frames from a dead connection must not be read as live pulses
    failures++;
    startReplay();
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnects++;
      connect();
    }, reconnectDelayMs(failures));
  };

  const connect = (): void => {
    if (status === 'closed') return;
    if (status === 'idle') status = 'connecting'; // during an outage the status stays 'replay'
    if (context.webSocket === undefined) {
      // Retrying cannot help when this environment has no WebSocket.
      lastErrorMessage = 'No WebSocket is available in this environment';
      startReplay();
      return;
    }
    let ws: WebSocketLike;
    try {
      ws = context.webSocket(RIS_LIVE_URL);
    } catch {
      onConnectionFailed();
      return;
    }
    socket = ws;
    let settled = false;
    const fail = (): void => {
      if (settled) return;
      settled = true;
      onConnectionFailed();
    };

    const onOpen = (): void => {
      try {
        ws.send(RIS_SUBSCRIBE_MESSAGE);
      } catch {
        fail();
      }
    };
    const onMessage = (e: { data?: unknown }): void => {
      if (settled || typeof e.data !== 'string') return;
      const text = e.data;
      // Hot path, hundreds of calls a second: no JSON.parse. The type value sits at the start of
      // every frame RIS Live sends, so look for it in the first 40 characters and push the string.
      const at = text.indexOf('"ris_message"');
      if (at >= 0 && at < 40) {
        framesSinceCheck++;
        failures = 0; // data is flowing, so the connection really recovered
        buffer.push(text);
        return;
      }
      const c = controlFrame(text);
      if (c === null) return;
      if (c.type === 'ris_message') {
        slowPathParses++; // an update that missed the cheap check (different layout)
        framesSinceCheck++;
        failures = 0;
        buffer.push(text);
      } else if (c.type === 'ris_subscribe_ok') {
        if (connectTimer !== null) clearTimeout(connectTimer);
        connectTimer = null;
        status = 'live'; // from replay too: pulses switch to LIVE_STREAM
        lastErrorMessage = null;
        armWatchdog();
      } else if (c.type === 'ris_error') {
        settled = true;
        lastErrorMessage = c.message ?? 'RIS Live reported an error';
        status = 'error';
        if (connectTimer !== null) clearTimeout(connectTimer);
        if (watchdogTimer !== null) clearTimeout(watchdogTimer);
        connectTimer = watchdogTimer = null;
        failCurrent = null;
        dropSocket();
        buffer.clear();
        // A ris_error is a rejection (for example of the subscription), so retrying would repeat it.
        // 'error' stays visible for one tick, then the stream falls back to replay without reconnecting.
        errorTimer = setTimeout(() => {
          errorTimer = null;
          startReplay();
        }, 0);
      }
      // pong and unknown control frames need no action
    };
    const onEnd = (): void => fail();
    failCurrent = fail;

    ws.addEventListener('open', onOpen);
    ws.addEventListener('message', onMessage);
    ws.addEventListener('close', onEnd);
    ws.addEventListener('error', onEnd);
    detach = () => {
      ws.removeEventListener('open', onOpen);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('close', onEnd);
      ws.removeEventListener('error', onEnd);
    };

    // Measured to the ack (`ris_subscribe_ok`), not to the first update.
    connectTimer = setTimeout(() => {
      connectTimer = null;
      fail();
    }, TIMEOUTS.RIS_LIVE_CONNECT);
  };

  return {
    start() {
      if (status !== 'idle') return;
      connect();
    },

    readPulse(nowMs) {
      if (status !== 'live' && status !== 'replay') return null;
      if (lastPulseAtMs !== null && nowMs - lastPulseAtMs < PULSE_INTERVAL_MS) return null;

      if (status === 'replay') {
        if (replay === null) return null;
        replayStartMs ??= nowMs;
        const elapsed = Math.max(0, nowMs - replayStartMs);
        const cycle = Math.floor(elapsed / replay.loopMs);
        const t = elapsed - cycle * replay.loopMs;
        // Newest frame whose recorded offset has been reached (frames are sorted by offset).
        let lo = 0;
        let hi = replay.frames.length - 1;
        let idx = -1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if ((replay.frames[mid] as ReplayFrame).offsetMs <= t) {
            idx = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        for (; idx >= 0 && cycle * replay.frames.length + idx > replayLastKey; idx--) {
          const parsed = parseRisUpdate((replay.frames[idx] as ReplayFrame).data);
          if (!parsed.ok) {
            malformed++;
            continue;
          }
          replayLastKey = cycle * replay.frames.length + idx;
          lastPulseAtMs = nowMs;
          replayed++;
          return { update: parsed.value, provenance: replay.provenance };
        }
        return null;
      }

      const r = takeNewestUpdate(buffer);
      malformed += r.malformed;
      if (r.update === null) return null;
      buffer.clear(); // older frames are stale once a newer one is read
      lastPulseAtMs = nowMs;
      return {
        update: r.update,
        provenance: {
          badge: 'LIVE_STREAM',
          source: RIS_LIVE_SOURCE,
          capturedAt: new Date(r.update.timestampMs).toISOString(),
        },
      };
    },

    status: () => status,
    lastError: () => lastErrorMessage,

    stats() {
      const b = buffer.stats();
      return { received: b.received, dropped: b.dropped, replayed, reconnects, malformed, slowPathParses };
    },

    close() {
      if (status === 'closed') return;
      status = 'closed';
      clearTimers();
      dropSocket();
      buffer.clear();
      failCurrent = null;
      replay = null; // release the replay frames
    },
  };
}
