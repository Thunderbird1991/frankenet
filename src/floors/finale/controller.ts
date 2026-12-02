// The FinaleController (design 3.12). Tick-driven: every time comes from the injected clock.
// Pure: no DOM global, no Three.js, no timers. Network access only through the ports of FinaleDeps.
import type { RisLiveStream, RisPulse } from '../../adapters';
import { playSfx, setBreathingRate } from '../../audio';
import type { HoldEvent } from '../../engine/hold';
import { streamBadgeState } from '../../ui/finale/streamBadge';
import { buildAutopsyReport } from './autopsy';
import { FINALE_CONFIG } from './config';
import { dawnState } from './dawn';
import type { BadEndingHandle, DawnHandle, FinaleDeps, FinaleHudView, FinaleVisualsPort, GrimoireView } from './deps';
import { PossessionFinder } from './finder';
import type { FinderOutcome } from './finder';
import { causeWords, fillTemplate } from './format';
import { ledgerEntryOf } from './ledger';
import { PhaseMachine, calmExit } from './phase';
import type { FinalePhase, FinderSettled } from './phase';
import { beaconDoctorLine, buildPossession, choiceOfCause, grimoirePages, judgeCause } from './possession';
import type { CauseChoice, Possession } from './possession';
import type { FinaleSession } from './session';
import { UpdateRateMeter, breathingSpeed } from './rateMeter';
import { chooseSnapshot, loadPossessionSnapshots } from './snapshot';
import type { PossessionSnapshot } from './snapshot';
import { DOCTOR_LINES, FINALE_TEXT, PHASE_ANNOUNCEMENTS } from './strings';
import { TickerBuffer } from './ticker';
import { TourRunner } from './tourScript';

const DAWN_LINES = [
  DOCTOR_LINES.endingSleep,
  DOCTOR_LINES.endingDawn,
  DOCTOR_LINES.endingCamera,
  DOCTOR_LINES.endingAutopsy,
] as const;

export class FinaleController {
  private readonly machine = new PhaseMachine('calm');
  private readonly meter = new UpdateRateMeter(FINALE_CONFIG.rate.windowSeconds);
  private readonly ticker = new TickerBuffer();
  private readonly session: FinaleSession;
  private stream: RisLiveStream | null = null;
  private finder: PossessionFinder | null = null;
  private disposed = false;
  private mounted = false;

  private mountMs = 0;
  private minMs = FINALE_CONFIG.calm.minSeconds * 1000;
  private tickIndex = 0;
  private lastSampleMs: number | null = null;
  private lastThumpMs: number | null = null;
  private lastPulse: RisPulse | null = null;

  private snapshots: readonly PossessionSnapshot[] | null = null;
  private settled: FinderSettled | null = null;
  private heldPossession: Possession | null = null;
  private pendingGiveUp = false;
  private retryPending = false;
  private possession: Possession | null = null;
  /** Clock time of the frame that started the possession. The Judge Tour runner starts from it (task 9.1). */
  private possessionStartMs: number | null = null;
  private tourRunner: TourRunner | null = null;
  private lastTourTickMs = 0;

  // Inline calm lines (no scheduler class).
  private calmActive = false;
  private calmExplainShown = false;
  private calmRateShown = false;
  private calmLineOnScreen = false;

  private chosen: CauseChoice | null = null;
  private grimoireOpen = false;
  private holdPercent: number | null = null;
  private alert: FinaleHudView['alert'] = null;
  private result: FinaleHudView['result'] = null;
  private attemptMistakes = 0;
  private failedRecorded = false;
  private lastHudKey = '';
  private lastFlash: string | null = null;

  private exorcismEndMs: number | null = null;
  private dawnStartMs: number | null = null;
  private dawn: DawnHandle | null = null;
  private dawnCueShown = -1;
  private dawnKey = '';
  private badEnding: BadEndingHandle | null = null;
  private lightsOutEndMs: number | null = null;

  constructor(
    private readonly deps: FinaleDeps,
    private readonly visuals: FinaleVisualsPort,
  ) {
    this.session = deps.session;
  }

  get phase(): FinalePhase {
    return this.machine.phase;
  }

  /** The Possession of this controller, or null before it starts. */
  get currentPossession(): Possession | null {
    return this.possession;
  }

  /** Clock time at which the possession started, or null. */
  get possessionStartedAtMs(): number | null {
    return this.possessionStartMs;
  }

  mount(): void {
    if (this.disposed || this.mounted) return;
    this.mounted = true;
    const now = this.deps.now();
    if (this.session.runStartMs === null) {
      this.session.runStartMs = now;
      this.session.attempts = 1;
    }
    this.mountMs = now;
    this.stream = this.deps.createStream();
    this.stream.start();
    this.ui().setHudSkip(() => (this.deps.judgeTour() ? this.skipTour() : this.skipEnding()));
    this.ui().announce(PHASE_ANNOUNCEMENTS.calm);
    this.machine.subscribe((to) => {
      if (!this.disposed) this.ui().announce(PHASE_ANNOUNCEMENTS[to]);
    });
    this.visuals.lockGrimoire(true);
    this.visuals.lockLever(true);
    this.pushHud();

    if (this.session.possession !== null && !this.deps.judgeTour()) {
      this.retryPending = true; // retry: no calm, no minimum, no finder
      return;
    }
    if (this.deps.judgeTour()) {
      this.loadSnapshots();
      return;
    }
    this.startSearch(now, true);
  }

  tick(nowMs: number): void {
    if (this.disposed || !this.mounted) return;
    this.tickIndex += 1;
    if (this.machine.phase !== 'autopsy') this.readPulseOnce(nowMs);
    this.sampleRate(nowMs);
    this.thumpHeart(nowMs);
    this.finder?.tick(nowMs);
    this.showCalmLines(nowMs);
    this.tickTour(nowMs);
    this.advanceTimeline(nowMs);
    const mode = this.deps.flashMode();
    if (mode !== this.lastFlash) {
      this.lastFlash = mode;
      this.visuals.setFlashMode(mode);
    }
  }

  openGrimoire(): void {
    const p = this.possession;
    if (this.disposed || this.machine.phase !== 'possession' || p === null || this.grimoireOpen) return;
    this.grimoireOpen = true;
    this.deps.engine.suspendInput();
    this.ui().openGrimoire(this.grimoireView(p), {
      onChoose: (c) => this.chooseCause(c),
      onClose: () => this.closeGrimoire(),
    });
    this.say(fillTemplate(DOCTOR_LINES.grimoireOpen, {}));
  }

  closeGrimoire(): void {
    if (!this.grimoireOpen) return;
    this.grimoireOpen = false;
    this.ui().closeGrimoire();
    if (!this.disposed) this.deps.engine.resumeInput();
  }

  chooseCause(choice: CauseChoice): void {
    const p = this.possession;
    if (this.disposed || this.machine.phase !== 'possession' || p === null) return;
    this.chosen = choice;
    this.visuals.lockLever(false);
    if (this.grimoireOpen) this.ui().updateGrimoire(this.grimoireView(p));
  }

  onHold(ev: { kind: 'start' | 'progress' | 'cancel' | 'complete'; progress?: number }): void {
    if (this.disposed || this.machine.phase !== 'possession') return;
    switch (ev.kind) {
      case 'start':
        this.holdPercent = 0;
        playSfx('lever-pull'); // the Exorcism Lever moves
        this.visuals.setLeverPull?.(0);
        break;
      case 'progress': {
        const p = Number.isFinite(ev.progress) ? Math.min(1, Math.max(0, ev.progress ?? 0)) : 0;
        this.holdPercent = Math.round(p * 100);
        this.visuals.setLeverPull?.(p);
        break;
      }
      case 'cancel':
        this.holdPercent = null;
        this.visuals.setLeverPull?.(0);
        break;
      case 'complete':
        this.holdPercent = null;
        this.visuals.setLeverPull?.(1);
        this.completeTry();
        break;
    }
    this.pushHud();
  }

  /** The `TourControls.scriptedHold` entry (task 9.1 wires the runner). Same path as a real lever pull. */
  scriptedHold(event: HoldEvent, progress: number): void {
    if (event === 'none') return;
    this.onHold({ kind: event, progress });
  }

  /** Button TRY THE FINALE AGAIN. Ignored outside `bad-ending`. The session keeps Possession, Mistakes and run time. */
  retry(opts?: { keepPossession?: boolean }): void {
    if (this.disposed || this.machine.phase !== 'bad-ending') return;
    if (opts?.keepPossession === false) this.session.possession = null;
    this.session.attempts += 1;
    this.deps.engine.remountFinale();
  }

  /** SKIP in the dawn. */
  skipEnding(): void {
    if (this.disposed || this.machine.phase !== 'ending') return;
    this.reachAutopsy();
  }

  /** SKIP or Escape in the Judge Tour: cancels the script and reaches the Autopsy within this call. */
  skipTour(): void {
    if (this.disposed || !this.deps.judgeTour() || this.possession === null) return;
    const phase = this.machine.phase;
    if (phase === 'autopsy' || phase === 'calm' || phase === 'unavailable' || phase === 'bad-ending') return;
    this.tourRunner?.cancel();
    this.tourRunner = null;
    if (this.grimoireOpen) this.closeGrimoire();
    this.holdPercent = null;
    if (phase === 'possession') {
      this.machine.request('exorcised');
      this.visuals.drainToCalm(0);
      this.visuals.setEyes(false);
      this.visuals.setGlowTint('green');
      this.visuals.setCrt('calm');
      this.visuals.lockLever(true);
      this.alert = null;
      this.result = { text: FINALE_TEXT.hud.result, detail: null };
    }
    if (this.machine.phase === 'exorcised') {
      this.exorcismEndMs = null;
      this.machine.request('ending');
    }
    this.reachAutopsy();
  }

  /** TRY AGAIN in `unavailable`: a new finder window and a new snapshot load, no minimum calm. */
  restartSearch(): void {
    if (this.disposed || this.machine.phase !== 'unavailable') return;
    this.machine.request('calm');
    this.ui().hideUnavailable();
    const now = this.deps.now();
    this.settled = null;
    this.heldPossession = null;
    this.pendingGiveUp = false;
    this.snapshots = null;
    this.mountMs = now;
    this.minMs = 0;
    this.calmActive = false;
    this.pushHud();
    if (this.deps.judgeTour()) {
      this.loadSnapshots();
      return;
    }
    this.startSearch(now, false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.finder?.stop();
    this.tourRunner?.cancel();
    this.tourRunner = null;
    this.stream?.close();
    this.deps.subtitles.clear();
    if (this.grimoireOpen) {
      this.grimoireOpen = false;
      this.ui().closeGrimoire();
      this.deps.engine.resumeInput();
    }
    this.ui().dispose();
  }

  // ---- search and settling ----

  private startSearch(now: number, withCalmLines: boolean): void {
    this.calmActive = withCalmLines;
    this.minMs = withCalmLines ? FINALE_CONFIG.calm.minSeconds * 1000 : 0;
    const finder = new PossessionFinder({
      config: FINALE_CONFIG.finder,
      rpki: this.deps.rpki,
      onSettled: (o) => this.onFinderSettled(o),
    });
    this.finder = finder;
    finder.start(now);
    this.loadSnapshots();
  }

  private loadSnapshots(): void {
    void loadPossessionSnapshots(this.deps.bundled).then(
      (list) => this.onSnapshots(list),
      () => this.onSnapshots([]),
    );
  }

  private onSnapshots(list: readonly PossessionSnapshot[]): void {
    if (this.disposed) return;
    this.snapshots = list;
    if (this.deps.judgeTour()) {
      if (this.machine.phase !== 'calm') return;
      const p = this.bundledPossession();
      if (p === null) {
        this.enterUnavailable();
        return;
      }
      this.machine.request('possession');
      this.startPossession(p);
      return;
    }
    if (this.pendingGiveUp) {
      this.pendingGiveUp = false;
      this.settleFromSnapshot();
    }
  }

  private onFinderSettled(o: FinderOutcome): void {
    if (this.disposed) return;
    if (o.kind === 'accepted') {
      const p = buildPossession({
        origin: 'live',
        validation: o.validation,
        rpkiProvenance: o.provenance,
        update: o.candidate.update,
        risProvenance: o.candidate.provenance,
      });
      if (p !== null) {
        this.heldPossession = p;
        this.settled = { kind: 'possession', possession: p };
        return;
      }
      // Not accepted. The finder has stopped, so the rest is handled as a give-up.
    }
    if (this.snapshots === null) {
      this.pendingGiveUp = true;
      return;
    }
    this.settleFromSnapshot();
  }

  private settleFromSnapshot(): void {
    const p = this.bundledPossession();
    this.settled = p !== null ? { kind: 'possession', possession: p } : { kind: 'fallback-unavailable' };
  }

  private bundledPossession(): Possession | null {
    const s = chooseSnapshot(this.snapshots ?? [], this.session.lastBundledCause);
    if (s === null) return null;
    return buildPossession({
      origin: 'bundled',
      validation: s.validation,
      rpkiProvenance: s.rpkiProvenance,
      update: s.update,
      risProvenance: s.risProvenance,
      beacon: s.beacon,
    });
  }

  private enterUnavailable(): void {
    if (!this.machine.request('unavailable') && this.machine.phase !== 'unavailable') return;
    this.ui().showUnavailable({
      onTryAgain: () => this.restartSearch(),
      onTitle: () => this.deps.navigation.returnToTitle(),
    });
    this.say(fillTemplate(DOCTOR_LINES.unavailableLine, {}));
    this.pushHud();
  }

  // ---- the possession ----

  private startPossession(p: Possession): void {
    this.calmActive = false;
    if (this.calmLineOnScreen) {
      this.calmLineOnScreen = false;
      this.deps.subtitles.clear();
    }
    this.heldPossession = null;
    this.possession = p;
    this.session.possession = p;
    this.possessionStartMs = this.deps.now();
    if (this.deps.judgeTour()) {
      this.tourRunner = new TourRunner(this.possessionStartMs, this, choiceOfCause(p.cause));
      this.lastTourTickMs = this.possessionStartMs;
    }
    if (p.origin === 'bundled') this.session.lastBundledCause = p.cause;
    this.session.ledger.add(ledgerEntryOf(p.rpkiProvenance));
    this.session.ledger.add(ledgerEntryOf(p.ris.provenance));
    playSfx('possession-sting');
    this.visuals.setPossessed(true);
    this.visuals.lockGrimoire(false);
    this.alert = { text: FINALE_TEXT.hud.alertCause(causeWords(p.cause), p.beacon), cached: p.origin === 'bundled' };
    this.pushHud();
    this.say(fillTemplate(DOCTOR_LINES.possessionAnnounce, { announcedAsn: p.asn, announcedPrefix: p.prefix }));
    if (p.origin === 'bundled') {
      this.say(fillTemplate(DOCTOR_LINES.possessionCached, { capturedAt: p.rpkiProvenance.capturedAt }));
      const beacon = beaconDoctorLine(p);
      if (beacon !== null) this.say(beacon);
    }
  }

  private grimoireView(p: Possession): GrimoireView {
    const pages = grimoirePages(p);
    return {
      pages,
      footer: FINALE_TEXT.grimoire.footer,
      chosen: this.chosen,
      highlight: this.deps.judgeTour() ? (p.cause === 'max-length-violation' ? 'too-specific' : 'wrong-origin') : null,
    };
  }

  private completeTry(): void {
    const p = this.possession;
    if (this.machine.phase !== 'possession' || this.chosen === null || p === null) return;
    if (this.grimoireOpen) this.closeGrimoire();
    if (judgeCause(p, this.chosen)) {
      this.machine.request('exorcised');
      playSfx('exorcism-chime'); // the route is rejected by ROV and the room calms down
      const drain = this.deps.judgeTour() ? 0 : FINALE_CONFIG.exorcism.seconds;
      this.visuals.drainToCalm(drain);
      this.visuals.setEyes(false);
      this.visuals.setGlowTint('green');
      this.visuals.setCrt('calm');
      this.visuals.lockLever(true);
      this.alert = null;
      this.result = { text: FINALE_TEXT.hud.result, detail: null };
      this.say(fillTemplate(DOCTOR_LINES.exorcismCorrect, {}));
      this.say(fillTemplate(DOCTOR_LINES.exorcismStillInvalid, { causeWords: causeWords(p.cause) }));
      this.exorcismEndMs = this.deps.now() + drain * 1000;
      this.pushHud();
      return;
    }
    this.session.mistakes += 1;
    this.attemptMistakes += 1;
    const index = Math.min(3, this.attemptMistakes) as 1 | 2 | 3;
    playSfx('wire-wrong');
    this.visuals.breakStrap(index);
    this.chosen = null;
    this.visuals.lockLever(true);
    this.say(fillTemplate(DOCTOR_LINES.wrongTry, {}));
    if (p.cause === 'max-length-violation') {
      this.say(
        fillTemplate(DOCTOR_LINES.hintTooSpecific, {
          maxLength: p.roa === null ? undefined : p.roa.maxLength,
          announcedLength: p.announcedLength,
        }),
      );
    } else {
      this.say(fillTemplate(DOCTOR_LINES.hintWrongOrigin, { roaAsn: p.roa === null ? undefined : p.roa.origin }));
    }
    if (this.attemptMistakes >= FINALE_CONFIG.maxMistakesPerAttempt) this.enterBadEnding();
  }

  private enterBadEnding(): void {
    if (!this.machine.request('bad-ending')) return;
    if (!this.failedRecorded) {
      this.failedRecorded = true;
      this.session.failedAttempts += 1;
    }
    this.badEnding = this.ui().showBadEnding({
      onRetry: () => this.retry(),
      onTitle: () => this.deps.navigation.returnToTitle(),
    });
    this.visuals.setCrt('spread');
    this.visuals.lightsOut(FINALE_CONFIG.badEnding.lightsOutSeconds);
    this.lightsOutEndMs = this.deps.now() + FINALE_CONFIG.badEnding.lightsOutSeconds * 1000;
  }

  private startEnding(nowMs: number): void {
    if (!this.machine.request('ending')) return;
    this.exorcismEndMs = null;
    this.dawnStartMs = nowMs;
    this.visuals.setBreathing('slow');
    this.dawn = this.ui().showDawn({ onSkip: () => this.skipEnding() });
    this.pushHud();
  }

  private reachAutopsy(): void {
    if (!this.machine.request('autopsy')) return;
    const report = buildAutopsyReport({
      session: this.session,
      nowMs: this.deps.now(),
      judgeTour: this.deps.judgeTour(),
    });
    this.pushHud();
    this.ui().showAutopsy(report, {
      onCheckNetwork: () => this.deps.navigation.openPossessed(),
      onTitle: () => this.deps.navigation.returnToTitle(),
    });
    if (!this.session.completeCalled) {
      this.session.completeCalled = true;
      this.deps.completeGame();
    }
  }

  // ---- tick sections ----

  private readPulseOnce(nowMs: number): void {
    const stream = this.stream;
    if (stream === null) return;
    const pulse = stream.readPulse(nowMs);
    if (pulse === null) return;
    const first = this.lastPulse === null;
    this.lastPulse = pulse;
    this.visuals.pulse(pulse.update, this.tickIndex);
    this.ticker.add(pulse);
    if (first) this.session.ledger.add(ledgerEntryOf(pulse.provenance));
    if (pulse.provenance.badge === 'LIVE_STREAM') this.finder?.offer(pulse.update, pulse.provenance);
  }

  private sampleRate(nowMs: number): void {
    const stream = this.stream;
    if (stream === null) return;
    const status = stream.status();
    this.finder?.setStreamStatus(status);
    if (this.lastSampleMs !== null && nowMs - this.lastSampleMs < FINALE_CONFIG.rate.sampleEverySeconds * 1000) return;
    this.lastSampleMs = nowMs;
    const stats = stream.stats();
    this.meter.sample({ atMs: nowMs, received: stats.received, status, reconnects: stats.reconnects });
    // The breathing quickens a little when the real update rate rises. No rate (not live) leaves it at normal speed.
    const rate = this.meter.value();
    const b = FINALE_CONFIG.breathing;
    setBreathingRate(rate === null ? 1 : breathingSpeed(rate, b.slowUpdatesPerMinute, b.fastUpdatesPerMinute, b.maxSpeed));
    if (this.lastPulse !== null) this.session.ledger.add(ledgerEntryOf(this.lastPulse.provenance));
    this.pushHud();
  }

  private tickTour(nowMs: number): void {
    const runner = this.tourRunner;
    if (runner === null) return;
    const dt = Math.max(0, (nowMs - this.lastTourTickMs) / 1000);
    this.lastTourTickMs = nowMs;
    if (this.machine.phase === 'possession') runner.tick(nowMs, dt);
    if (runner.done) this.tourRunner = null;
  }

  /** A heartbeat every few seconds while the room is calm. */
  private thumpHeart(nowMs: number): void {
    if (this.machine.phase !== 'calm') return;
    if (this.lastThumpMs !== null && nowMs - this.lastThumpMs < FINALE_CONFIG.calm.heartThumpSeconds * 1000) return;
    this.lastThumpMs = nowMs;
    playSfx('heart-thump');
  }

  /** Calm lines without a scheduler class: explain once, then one of the two rate lines, never both. */
  private showCalmLines(nowMs: number): void {
    if (!this.calmActive || this.machine.phase !== 'calm' || this.stream === null) return;
    const elapsed = nowMs - this.mountMs;
    if (!this.calmExplainShown) {
      if (elapsed >= FINALE_CONFIG.calm.explainAtSeconds * 1000) {
        this.calmExplainShown = true;
        this.calmLineOnScreen = true;
        this.say(fillTemplate(DOCTOR_LINES.calmExplain, {}));
      }
      return;
    }
    if (this.calmRateShown) return;
    const rate = this.meter.value();
    if (rate !== null) {
      this.calmRateShown = true;
      this.calmLineOnScreen = true;
      this.say(fillTemplate(DOCTOR_LINES.calmRate, { updatesPerMin: rate }));
    } else if (
      this.stream.status() !== 'live' &&
      elapsed >= FINALE_CONFIG.calm.notLiveRateLineAtSeconds * 1000
    ) {
      this.calmRateShown = true;
      this.calmLineOnScreen = true;
      // A missing number gives the recorded-sample fallback of the same line.
      this.say(fillTemplate(DOCTOR_LINES.calmRate, { updatesPerMin: null }));
    }
  }

  private advanceTimeline(nowMs: number): void {
    const phase = this.machine.phase;
    if (phase === 'calm') {
      if (this.retryPending) {
        this.retryPending = false;
        const kept = this.session.possession;
        if (kept !== null && this.machine.request('possession')) this.startPossession(kept);
        return;
      }
      const exit = calmExit(phase, this.settled, nowMs - this.mountMs, this.minMs);
      if (exit === 'possession' && this.settled?.kind === 'possession') {
        const p = this.settled.possession;
        this.machine.request('possession');
        this.startPossession(p);
      } else if (exit === 'unavailable') {
        this.enterUnavailable();
      }
      return;
    }
    if (phase === 'exorcised') {
      if (this.exorcismEndMs !== null && nowMs >= this.exorcismEndMs) this.startEnding(nowMs);
      return;
    }
    if (phase === 'ending') {
      this.advanceDawn(nowMs);
      return;
    }
    if (phase === 'bad-ending') {
      if (this.lightsOutEndMs !== null && nowMs >= this.lightsOutEndMs) {
        this.lightsOutEndMs = null;
        this.badEnding?.showButtons();
        this.say(fillTemplate(DOCTOR_LINES.badSpreads, {}));
      }
    }
  }

  private advanceDawn(nowMs: number): void {
    if (this.dawnStartMs === null) return;
    const scale = this.deps.judgeTour() ? FINALE_CONFIG.tour.dawnScale : 1;
    const view = dawnState((nowMs - this.dawnStartMs) / 1000, scale, this.deps.reducedMotion(), this.ticker.size);
    const key = `${view.cue}|${view.litLetters}|${view.cameraRise}|${view.showTicker}|${this.ticker.size}`;
    if (key !== this.dawnKey) {
      this.dawnKey = key;
      this.dawn?.update(view, this.ticker.items());
    }
    while (this.dawnCueShown < view.cue) {
      this.dawnCueShown += 1;
      const line = DAWN_LINES[this.dawnCueShown];
      if (line !== undefined) this.say(fillTemplate(line, {}));
    }
    if (view.cue >= 3) this.reachAutopsy();
  }

  // ---- helpers ----

  private ui(): FinaleDeps['ui'] {
    return this.deps.ui;
  }

  private say(text: string): void {
    if (this.disposed) return;
    this.deps.subtitles.show({ text }).catch(() => undefined);
  }

  private pushHud(): void {
    if (this.disposed) return;
    const stream = this.stream;
    const phase = this.machine.phase;
    const view: FinaleHudView = {
      badge: streamBadgeState({
        hasPulse: this.lastPulse !== null,
        status: stream === null ? 'idle' : stream.status(),
        provenance: this.lastPulse === null ? null : this.lastPulse.provenance,
        lastError: stream === null ? null : stream.lastError(),
      }),
      alert: this.alert,
      result: this.result,
      strapsBroken: Math.min(3, this.attemptMistakes) as 0 | 1 | 2 | 3,
      hold: this.holdPercent === null ? null : { percent: this.holdPercent },
      skipVisible: phase === 'ending' || (this.deps.judgeTour() && phase !== 'autopsy'),
    };
    const key = JSON.stringify(view);
    if (key === this.lastHudKey) return;
    this.lastHudKey = key;
    this.ui().setHud(view);
  }
}
