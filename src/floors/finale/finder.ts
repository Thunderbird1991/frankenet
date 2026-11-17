// The Possession_Finder (design 3.5). Looks for a real RFC 6811 Invalid route in LIVE_STREAM pulses.
// Pure: no DOM, no Three.js, no timers. Time arrives through start(nowMs) and tick(nowMs).
// The RPKI port is injected, so network access stays in src/adapters/.
import type { CommonOptions, Provenance, RisStatus, RisUpdate, RpkiValidation, TelemetryResult } from '../../adapters';
import { CandidateQueue, extractCandidates } from './candidateRules';
import type { CandidateCore } from './candidateRules';
import type { FinderConfig } from './config';

export type RpkiPort = (
  input: { asn: string | number; prefix: string },
  opts: CommonOptions,
) => Promise<TelemetryResult<RpkiValidation>>;

export type FinderCandidate = CandidateCore & { readonly update: RisUpdate; readonly provenance: Provenance };

export type FinderOutcome =
  | { kind: 'accepted'; candidate: FinderCandidate; validation: RpkiValidation; provenance: Provenance }
  | { kind: 'gave-up'; reason: 'deadline' | 'failures' | 'no-live' };

export type FinderState = 'idle' | 'searching' | 'accepted' | 'gave-up' | 'stopped';

export class PossessionFinder {
  private readonly config: FinderConfig;
  private readonly rpki: RpkiPort;
  private readonly onSettled: (o: FinderOutcome) => void;
  private readonly queue: CandidateQueue<FinderCandidate>;
  private readonly inFlight = new Set<AbortController>();
  private generation = 0;
  private startMs = 0;
  private lastCallStartMs: number | null = null;
  private failures = 0;
  private streamStatus: RisStatus = 'idle';
  private _state: FinderState = 'idle';
  private _callsStarted = 0;

  constructor(opts: { config: FinderConfig; rpki: RpkiPort; onSettled(o: FinderOutcome): void }) {
    this.config = opts.config;
    this.rpki = opts.rpki;
    this.onSettled = opts.onSettled;
    this.queue = new CandidateQueue<FinderCandidate>(opts.config.queueSize);
  }

  get state(): FinderState {
    return this._state;
  }

  get callsStarted(): number {
    return this._callsStarted;
  }

  start(nowMs: number): void {
    if (this._state !== 'idle') return;
    this._state = 'searching';
    this.startMs = nowMs;
  }

  /** Only LIVE_STREAM pulses make Candidates (4.1). Anything else is ignored. */
  offer(update: RisUpdate, provenance: Provenance): void {
    if (this._state !== 'searching' || provenance.badge !== 'LIVE_STREAM') return;
    for (const core of extractCandidates(update)) this.queue.add({ ...core, update, provenance });
  }

  setStreamStatus(status: RisStatus): void {
    this.streamStatus = status;
  }

  tick(nowMs: number): void {
    if (this._state !== 'searching') return;
    const elapsed = nowMs - this.startMs;
    if (elapsed >= this.config.deadlineSeconds * 1000) {
      this.giveUp('deadline');
      return;
    }
    if (this.streamStatus !== 'live') {
      if (this._callsStarted === 0 && elapsed >= this.config.liveWaitSeconds * 1000) this.giveUp('no-live');
      return;
    }
    if (this.inFlight.size >= this.config.maxInFlight) return;
    if (this.lastCallStartMs !== null && nowMs - this.lastCallStartMs < this.config.callIntervalSeconds * 1000) return;
    const candidate = this.queue.take();
    if (candidate === null) return;
    this.startCall(candidate, nowMs);
  }

  /** Aborts every call and ignores every late result. An accepted or gave-up state is kept. */
  stop(): void {
    this.generation++;
    this.abortAll();
    if (this._state === 'idle' || this._state === 'searching') this._state = 'stopped';
  }

  private startCall(candidate: FinderCandidate, nowMs: number): void {
    const generation = this.generation;
    const controller = new AbortController();
    this.inFlight.add(controller);
    this.lastCallStartMs = nowMs;
    this._callsStarted++;
    let pending: Promise<TelemetryResult<RpkiValidation>>;
    try {
      pending = this.rpki(
        { asn: candidate.asn, prefix: candidate.prefix },
        { preferLive: true, initiator: 'floor', timeoutMs: this.config.callTimeoutMs, signal: controller.signal },
      );
    } catch {
      pending = Promise.reject(new Error('rpki port threw'));
    }
    pending.then(
      (result) => this.settle(generation, controller, candidate, result),
      () => this.settle(generation, controller, candidate, null),
    );
  }

  private settle(
    generation: number,
    controller: AbortController,
    candidate: FinderCandidate,
    result: TelemetryResult<RpkiValidation> | null,
  ): void {
    this.inFlight.delete(controller);
    if (generation !== this.generation || this._state !== 'searching') return; // 4.14
    if (result === null || !result.ok) {
      this.failures++;
      if (this.failures >= this.config.maxConsecutiveFailures) this.giveUp('failures');
      return;
    }
    this.failures = 0;
    const { value, provenance } = result.telemetry;
    if (
      value.state === 'Invalid' &&
      provenance.badge === 'LIVE_STREAM' &&
      value.asn === candidate.asn &&
      value.prefix === candidate.prefix
    ) {
      this._state = 'accepted';
      this.abortAll();
      this.onSettled({ kind: 'accepted', candidate, validation: value, provenance });
    }
    // Any other result is dropped (4.12).
  }

  private giveUp(reason: 'deadline' | 'failures' | 'no-live'): void {
    this._state = 'gave-up';
    this.abortAll();
    this.onSettled({ kind: 'gave-up', reason });
  }

  private abortAll(): void {
    for (const c of this.inFlight) c.abort();
    this.inFlight.clear();
  }
}
