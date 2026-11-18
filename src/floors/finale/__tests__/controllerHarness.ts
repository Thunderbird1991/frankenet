// Shared fakes for FinaleController tests: fake clock, stream, rpki port, visuals, UI, subtitles and a
// bundled loader that serves the real capture files of data/cache/finale. No telemetry is written here.
import type {
  BundledLoader,
  Provenance,
  RisLiveStats,
  RisLiveStream,
  RisPulse,
  RisStatus,
  RpkiValidation,
  SnapshotFile,
  TelemetryResult,
} from '../../../adapters';
import type { AutopsyReport } from '../autopsy';
import { FinaleController } from '../controller';
import type { DawnView } from '../dawn';
import type {
  BadEndingHandle,
  DawnHandle,
  FinaleDeps,
  FinaleHudView,
  FinaleUiPort,
  FinaleVisualsPort,
  FlashMode,
  GrimoireView,
} from '../deps';
import type { CauseChoice } from '../possession';
import { createFinaleSession } from '../session';
import type { FinaleSession } from '../session';
import type { Behaviour } from './finderHarness';
import { FINALE_CAPTURES } from './realPossessions';

/** Lets every pending promise continuation run (the finder, the snapshot loader). */
export async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

export class FakeClock {
  constructor(public ms: number) {}
  now = (): number => this.ms;
}

export class FakeStream implements RisLiveStream {
  statusValue: RisStatus = 'live';
  started = false;
  closed = false;
  reads = 0;
  /** Gives the pulse for a read, or null. Reads happen once per controller tick. */
  feed: (nowMs: number) => RisPulse | null = () => null;
  start(): void {
    this.started = true;
  }
  readPulse(nowMs: number): RisPulse | null {
    this.reads += 1;
    return this.closed ? null : this.feed(nowMs);
  }
  status(): RisStatus {
    return this.statusValue;
  }
  lastError(): string | null {
    return null;
  }
  stats(): RisLiveStats {
    return { received: this.reads, dropped: 0, replayed: 0, reconnects: 0, malformed: 0, slowPathParses: 0 };
  }
  close(): void {
    this.closed = true;
  }
}

interface FakeCall {
  readonly dueAt: number;
  done: boolean;
  settle(): void;
}

/** A RpkiPort whose calls finish when the test driver releases them at a chosen clock time. */
export class FakeRpki {
  readonly calls: FakeCall[] = [];
  constructor(
    private readonly clock: FakeClock,
    private readonly behave: (index: number, input: { asn: string | number; prefix: string }) => Behaviour,
  ) {}

  readonly port = (
    input: { asn: string | number; prefix: string },
    opts: { signal?: AbortSignal },
  ): Promise<TelemetryResult<RpkiValidation>> => {
    const b = this.behave(this.calls.length, input);
    return new Promise((resolve, reject) => {
      const call: FakeCall = {
        dueAt: this.clock.ms + b.latencyMs,
        done: false,
        settle: () => {
          call.done = true;
          if (b.reply.kind === 'result') resolve(b.reply.result);
          else reject(new Error('fake rpki: rejected'));
        },
      };
      opts.signal?.addEventListener('abort', () => {
        call.done = true;
        reject(new Error('aborted'));
      });
      this.calls.push(call);
    });
  };

  /** Settles every call due at or before `t`, oldest due first. */
  async releaseDue(t: number): Promise<void> {
    for (;;) {
      let next: FakeCall | null = null;
      for (const c of this.calls) if (!c.done && c.dueAt <= t && (next === null || c.dueAt < next.dueAt)) next = c;
      if (next === null) return;
      next.settle();
      await flush();
    }
  }
}

const MOOD_METHODS = ['setPossessed', 'setEyes', 'setGlowTint', 'setBreathing', 'drainToCalm', 'flashChest', 'setCrt', 'breakStrap'];

export class FakeVisuals implements FinaleVisualsPort {
  readonly calls: { name: string; args: readonly unknown[]; atMs: number }[] = [];
  constructor(private readonly clock: FakeClock) {}
  private rec(name: string, ...args: unknown[]): void {
    this.calls.push({ name, args, atMs: this.clock.ms });
  }
  /** Calls that change the mood of the room, or unlock the book for a possession. */
  moodCalls(): { name: string; atMs: number }[] {
    return this.calls.filter(
      (c) => MOOD_METHODS.includes(c.name) || (c.name === 'lockGrimoire' && c.args[0] === false),
    );
  }
  pulse(): void {
    this.rec('pulse');
  }
  setPossessed(on: boolean): void {
    this.rec('setPossessed', on);
  }
  flashChest(): void {
    this.rec('flashChest');
  }
  drainToCalm(seconds: number): void {
    this.rec('drainToCalm', seconds);
  }
  setEyes(open: boolean): void {
    this.rec('setEyes', open);
  }
  setGlowTint(tint: 'rest' | 'cursed' | 'green'): void {
    this.rec('setGlowTint', tint);
  }
  setBreathing(speed: 'normal' | 'slow'): void {
    this.rec('setBreathing', speed);
  }
  breakStrap(index: 1 | 2 | 3): void {
    this.rec('breakStrap', index);
  }
  resetStraps(): void {
    this.rec('resetStraps');
  }
  lockGrimoire(locked: boolean): void {
    this.rec('lockGrimoire', locked);
  }
  lockLever(locked: boolean): void {
    this.rec('lockLever', locked);
  }
  lightsOut(seconds: number): void {
    this.rec('lightsOut', seconds);
  }
  setFlashMode(mode: FlashMode): void {
    this.rec('setFlashMode', mode);
  }
  setCrt(mode: 'calm' | 'wild' | 'spread'): void {
    this.rec('setCrt', mode);
  }
}

export class FakeUi implements FinaleUiPort {
  readonly huds: { view: FinaleHudView; atMs: number }[] = [];
  readonly grimoireViews: GrimoireView[] = [];
  readonly announcements: string[] = [];
  unavailableShown = 0;
  autopsy: AutopsyReport | null = null;
  disposed = false;
  grimoireHandlers: { onChoose(c: CauseChoice): void; onClose(): void } | null = null;
  constructor(private readonly clock: FakeClock) {}
  hudSkip: (() => void) | null = null;
  setHudSkip(handler: () => void): void {
    this.hudSkip = handler;
  }
  setHud(view: FinaleHudView): void {
    this.huds.push({ view, atMs: this.clock.ms });
  }
  announce(text: string): void {
    this.announcements.push(text);
  }
  openGrimoire(view: GrimoireView, h: { onChoose(c: CauseChoice): void; onClose(): void }): void {
    this.grimoireViews.push(view);
    this.grimoireHandlers = h;
  }
  updateGrimoire(view: GrimoireView): void {
    this.grimoireViews.push(view);
  }
  closeGrimoire(): void {
    this.grimoireHandlers = null;
  }
  showDawn(): DawnHandle {
    return { update: (_view: DawnView) => undefined };
  }
  showBadEnding(): BadEndingHandle {
    return { showButtons: () => undefined };
  }
  showUnavailable(): void {
    this.unavailableShown += 1;
  }
  hideUnavailable(): void {
    // nothing to remove in the fake
  }
  showAutopsy(report: AutopsyReport): void {
    this.autopsy = report;
  }
  dispose(): void {
    this.disposed = true;
  }
}

/** Records the lines in the order they were shown, with the clock time of each. */
export class FakeSubtitles {
  readonly shown: { text: string; atMs: number }[] = [];
  clears = 0;
  constructor(private readonly clock: FakeClock) {}
  show(line: { text: string }): Promise<void> {
    this.shown.push({ text: line.text, atMs: this.clock.ms });
    return Promise.resolve();
  }
  clear(): void {
    this.clears += 1;
  }
  texts(): string[] {
    return this.shown.map((s) => s.text);
  }
}

/** Serves the real capture files of data/cache/finale as SnapshotFile (the newest capturedAt per name). */
export function realBundledLoader(files: readonly SnapshotFile[] = FINALE_CAPTURES): Pick<BundledLoader, 'find'> {
  return {
    find: (name: string) => {
      const same = files.filter((f) => f.name === name && f.provenance === 'CACHED_SNAPSHOT');
      same.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
      return Promise.resolve(same[0] ?? null);
    },
  };
}

export interface Env {
  readonly clock: FakeClock;
  readonly stream: FakeStream;
  readonly rpki: FakeRpki;
  readonly visuals: FakeVisuals;
  readonly ui: FakeUi;
  readonly subtitles: FakeSubtitles;
  readonly session: FinaleSession;
  readonly controller: FinaleController;
  readonly deps: FinaleDeps;
  readonly navigation: { titles: number; possessed: number };
  readonly engine: { remounts: number };
  completed: number;
  /** Clock time of the mount. */
  readonly mountMs: number;
}

export interface EnvOptions {
  startMs?: number;
  session?: FinaleSession;
  judgeTour?: boolean;
  behave?: (index: number, input: { asn: string | number; prefix: string }) => Behaviour;
  bundled?: Pick<BundledLoader, 'find'>;
  status?: RisStatus;
}

/** Builds a controller on fake ports and mounts it. Call `await flush()` afterwards (the snapshot load). */
export function mountController(opts: EnvOptions = {}): Env {
  const clock = new FakeClock(opts.startMs ?? 1_000_000);
  const stream = new FakeStream();
  if (opts.status !== undefined) stream.statusValue = opts.status;
  const rpki = new FakeRpki(clock, opts.behave ?? (() => ({ latencyMs: 0, reply: { kind: 'reject' } })));
  const visuals = new FakeVisuals(clock);
  const ui = new FakeUi(clock);
  const subtitles = new FakeSubtitles(clock);
  const session = opts.session ?? createFinaleSession();
  const navigation = { titles: 0, possessed: 0 };
  const engine = { remounts: 0 };
  const judge = opts.judgeTour === true;
  const env = { completed: 0 };
  const deps: FinaleDeps = {
    now: clock.now,
    createStream: () => stream,
    rpki: rpki.port,
    bundled: opts.bundled ?? realBundledLoader(),
    subtitles,
    flashMode: () => 'pulse',
    reducedMotion: () => false,
    judgeTour: () => judge,
    ui,
    engine: {
      suspendInput: () => undefined,
      resumeInput: () => undefined,
      remountFinale: () => {
        engine.remounts += 1;
      },
    },
    navigation: {
      returnToTitle: () => {
        navigation.titles += 1;
      },
      openPossessed: () => {
        navigation.possessed += 1;
      },
    },
    session,
    completeGame: () => {
      env.completed += 1;
    },
  };
  const controller = new FinaleController(deps, visuals);
  const mountMs = clock.ms;
  controller.mount();
  return {
    clock,
    stream,
    rpki,
    visuals,
    ui,
    subtitles,
    session,
    controller,
    deps,
    navigation,
    engine,
    get completed(): number {
      return env.completed;
    },
    set completed(v: number) {
      env.completed = v;
    },
    mountMs,
  };
}

/** One frame: move the clock, finish the rpki calls that are due, then tick. */
export async function frame(env: Env, atMs: number): Promise<void> {
  env.clock.ms = atMs;
  await env.rpki.releaseDue(atMs);
  env.controller.tick(atMs);
  await flush();
}

export type { Provenance };
