// Shared test harness for the Possession_Finder tests: a fake clock and a fake RpkiPort.
// Results come from the real RIPEstat fixtures (see realPossessions.ts). Only timing varies.
import type { Provenance, ProvenanceBadge, RisStatus, RisUpdate, RpkiValidation, TelemetryResult } from '../../../adapters';
import { FINALE_CONFIG } from '../config';
import { PossessionFinder } from '../finder';
import type { FinderOutcome } from '../finder';
import { RIS_PROVENANCE } from './realPossessions';
import type { RealRpki } from './realPossessions';

export type FakeReply =
  | { kind: 'result'; result: TelemetryResult<RpkiValidation> }
  | { kind: 'reject' };

export interface FakeCall {
  readonly index: number;
  readonly startedAt: number;
  readonly dueAt: number;
  readonly input: { asn: string | number; prefix: string };
  readonly signal: AbortSignal;
  done: boolean;
  aborted: boolean;
  settle(): void;
}

export interface Behaviour {
  latencyMs: number;
  reply: FakeReply;
}

/** A real fixture validation as a port result with the chosen badge attached. */
export function replyOf(real: RealRpki, badge: ProvenanceBadge): FakeReply {
  const provenance: Provenance = { ...real.provenance, badge };
  return { kind: 'result', result: { ok: true, telemetry: { value: real.validation, provenance }, attempts: [] } };
}

export const REJECTED_CALL: FakeReply = {
  kind: 'result',
  result: { ok: false, error: { kind: 'network', message: 'fake port: call failed' }, attempts: [] },
};

export class FinderHarness {
  now: number;
  readonly startMs: number;
  readonly calls: FakeCall[] = [];
  readonly settled: { outcome: FinderOutcome; at: number }[] = [];
  readonly finder: PossessionFinder;
  /** Highest number of calls that were open at the same time. */
  maxOpen = 0;
  /** When true the fake port keeps going after an abort and still answers (a late result). */
  private readonly ignoreAbort: boolean;

  constructor(
    startMs: number,
    behave: (index: number, input: { asn: string | number; prefix: string }) => Behaviour,
    opts: { ignoreAbort?: boolean; config?: typeof FINALE_CONFIG.finder } = {},
  ) {
    const config = opts.config ?? FINALE_CONFIG.finder;
    this.ignoreAbort = opts.ignoreAbort === true;
    this.startMs = startMs;
    this.now = startMs;
    this.finder = new PossessionFinder({
      config,
      rpki: (input, opts) => this.port(input, opts.signal as AbortSignal, behave),
      onSettled: (outcome) => {
        this.settled.push({ outcome, at: this.now });
      },
    });
    this.finder.start(startMs);
  }

  private port(
    input: { asn: string | number; prefix: string },
    signal: AbortSignal,
    behave: (index: number, input: { asn: string | number; prefix: string }) => Behaviour,
  ): Promise<TelemetryResult<RpkiValidation>> {
    const index = this.calls.length;
    const b = behave(index, input);
    return new Promise((resolve, reject) => {
      const call: FakeCall = {
        index,
        startedAt: this.now,
        dueAt: this.now + b.latencyMs,
        input,
        signal,
        done: false,
        aborted: false,
        settle: () => {
          call.done = true;
          if (b.reply.kind === 'result') resolve(b.reply.result);
          else reject(new Error('fake port: rejected'));
        },
      };
      signal.addEventListener('abort', () => {
        call.aborted = true;
        if (!this.ignoreAbort) reject(new Error('aborted'));
      });
      this.calls.push(call);
      this.maxOpen = Math.max(this.maxOpen, this.open());
    });
  }

  /** Calls started and neither answered nor aborted. */
  open(): number {
    return this.calls.filter((c) => !c.done && !c.aborted).length;
  }

  /** Completes every call due at or before `t` in time order, then moves the clock to `t`. */
  async advanceTo(t: number): Promise<void> {
    for (;;) {
      let next: FakeCall | null = null;
      for (const c of this.calls) {
        if (c.done || (c.aborted && !this.ignoreAbort) || c.dueAt > t) continue;
        if (next === null || c.dueAt < next.dueAt) next = c;
      }
      if (next === null) break;
      this.now = Math.max(this.now, next.dueAt);
      next.settle();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    }
    this.now = Math.max(this.now, t);
  }

  offer(update: RisUpdate, provenance: Provenance = RIS_PROVENANCE): void {
    this.finder.offer(update, provenance);
  }

  setStatus(status: RisStatus): void {
    this.finder.setStreamStatus(status);
  }

  tick(): void {
    this.finder.tick(this.now);
  }
}
