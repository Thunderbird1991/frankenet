import { getRpkiValidation } from '../adapters';
import type { Provenance, ProvenanceBadge, TelemetryResult } from '../adapters';
import { UI_CONFIG } from './config';
import { BADGE } from './strings';

export type DataMode = 'LIVE' | 'CACHED' | 'GHOST';

/** The three data-layer provenance badges, as the player sees them. */
export function toDataMode(b: ProvenanceBadge): DataMode {
  switch (b) {
    case 'LIVE_STREAM':
      return 'LIVE';
    case 'CACHED_SNAPSHOT':
      return 'CACHED';
    case 'HISTORICAL_GHOST':
      return 'GHOST';
  }
}

export type BadgeState =
  | { kind: 'checking' }
  | { kind: 'mode'; mode: DataMode; provenance: Provenance }
  | { kind: 'no-data'; detail?: string };

export type Probe = (signal: AbortSignal) => Promise<TelemetryResult<unknown>>;

/**
 * One real, small RIPEstat call through the adapters, made live first. Only the provenance
 * of the result is used: it says whether the data came live, from cache, or from a ghost.
 */
export function defaultProbe(): Probe {
  return (signal) =>
    getRpkiValidation(UI_CONFIG.badge.probe, { preferLive: true, timeoutMs: UI_CONFIG.badge.timeoutMs, signal });
}

export interface MonitorOptions {
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
  recheckSeconds?: number;
}

type Listener = (s: BadgeState) => void;

/**
 * Finds the data mode. `checking` until the first result, `no-data` when the call fails or
 * throws. Only the newest call may set the state, and nothing runs after `stop()`.
 */
export class DataModeMonitor {
  private current: BadgeState = { kind: 'checking' };
  private seq = 0;
  private controller: AbortController | null = null;
  private timer: unknown = null;
  private running = false;
  private stopped = false;
  private readonly listeners = new Set<Listener>();
  private readonly setIntervalFn: (fn: () => void, ms: number) => unknown;
  private readonly clearIntervalFn: (handle: unknown) => void;
  private readonly recheckMs: number;

  constructor(
    private readonly probe: Probe,
    opts: MonitorOptions = {},
  ) {
    this.setIntervalFn = opts.setInterval ?? ((fn, ms) => setInterval(fn, ms));
    this.clearIntervalFn = opts.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
    this.recheckMs = (opts.recheckSeconds ?? UI_CONFIG.badge.recheckSeconds) * 1000;
  }

  get state(): BadgeState {
    return this.current;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Checks now and then every `recheckSeconds`, until `stop()`. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.stopped = false;
    void this.check();
    this.timer = this.setIntervalFn(() => void this.check(), this.recheckMs);
  }

  /** Clears the timer and aborts the call in flight. A late result is ignored. */
  stop(): void {
    this.running = false;
    this.stopped = true;
    if (this.timer !== null) this.clearIntervalFn(this.timer);
    this.timer = null;
    this.seq++; // anything in flight is now older than the newest call
    this.controller?.abort();
    this.controller = null;
  }

  /** One call. A result that arrives after a newer call has started is ignored. */
  async check(): Promise<void> {
    if (this.stopped) return;
    const mine = ++this.seq;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;

    let next: BadgeState;
    try {
      const result = await this.probe(controller.signal);
      next = result.ok
        ? { kind: 'mode', mode: toDataMode(result.telemetry.provenance.badge), provenance: result.telemetry.provenance }
        : { kind: 'no-data' };
    } catch {
      next = { kind: 'no-data' };
    }
    if (mine !== this.seq) return;
    this.current = next;
    for (const fn of [...this.listeners]) fn(next);
  }
}

/** The text of the badge. Never one of the three modes unless a real result said so. */
export function badgeText(s: BadgeState): string {
  switch (s.kind) {
    case 'checking':
      return BADGE.checking;
    case 'no-data':
      return BADGE.noData;
    case 'mode':
      return s.mode === 'LIVE' ? BADGE.live : s.mode === 'CACHED' ? BADGE.cached : BADGE.ghost;
  }
}

/** `2026-11-16T14:02:31.000Z` to `2026-11-16 14:02 UTC`. Anything else is returned as it is. */
export function formatUtc(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return m ? `${m[1]} ${m[2]} UTC` : iso;
}

/** Tooltip and accessible description: the mode, its source, when it was captured, and the note. */
export function badgeDescription(s: BadgeState): string {
  const head = `${BADGE.prefix} ${badgeText(s)}.`;
  if (s.kind === 'no-data') return s.detail ? `${head} ${s.detail}` : head;
  if (s.kind !== 'mode') return head;
  const p = s.provenance;
  const parts = [head, `Source: ${p.source}.`, `Captured ${formatUtc(p.capturedAt)}.`];
  if (p.note) parts.push(p.note);
  return parts.join(' ');
}
