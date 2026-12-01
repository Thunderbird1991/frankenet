// Floor 1 controller: phases, target picking, request tokens, provenance, fallback, Doctor lines and scoring.
// No DOM and no Three.js. Every network call goes through the injected traceroute port (src/adapters/).
import type { TracerouteMeasurement } from '../../adapters/globalping';
import { DEFAULT_TARGET, FLOOR1_CONFIG, TRACEROUTE_QUERY, isTarget, type Target } from './config';
import { buildCorridorModels, fastestCorridors, score, type CorridorModel, type HopCard, type Score } from './corridorModel';
import type { Floor1Deps, Floor1HudView, Floor1Result, Floor1VisualsPort, HudBadge, TracerouteResult } from './deps';
import type { CorridorLetter } from './layout';
import { nextPhase, type Floor1Phase, type PhaseRequest } from './phase';
import { TourRunner } from './tourScript';
import {
  FLOOR1_LINES,
  arrivalLine,
  asnPath,
  corridorCountWord,
  fillLine,
  type Floor1DoctorLine,
  type Floor1TokenValue,
} from './strings';

export type PickResult = 'started' | 'same' | 'rejected';

/** The lantern nearest to the player, measured by the floor. The controller applies the distance thresholds. */
export interface NearestLantern {
  readonly letter: CorridorLetter;
  /** Position in the corridor's hop list, 0-based. */
  readonly index: number;
  /** Metres. */
  readonly distance: number;
}

const BADGE: Readonly<Record<'LIVE_STREAM' | 'CACHED_SNAPSHOT' | 'HISTORICAL_GHOST', HudBadge>> = {
  LIVE_STREAM: 'LIVE',
  CACHED_SNAPSHOT: 'CACHED',
  HISTORICAL_GHOST: 'HISTORICAL_GHOST',
};

export function badgeLabel(b: keyof typeof BADGE): HudBadge {
  return BADGE[b];
}

export class Floor1Controller {
  private _phase: Floor1Phase = 'loading';
  private _result: Floor1Result | null = null;
  private _chosen: CorridorLetter | null = null;
  private _score: Score | null = null;
  private selected: Target = DEFAULT_TARGET;
  private requested: Target = DEFAULT_TARGET;
  private token = 0;
  private abort: AbortController | null = null;
  private disposed = false;
  private mounted = false;
  private cardKey: string | null = null;
  private readonly seenHops = new Set<string>();
  private readonly shown = new Set<string>();
  private tour: TourRunner | null = null;
  private _tourPose: { x: number; z: number } | null = null;
  private poseBuf: { x: number; z: number } | null = null;
  private loadStartMs = 0;
  private loadFallbackStarted = false;

  constructor(
    private readonly deps: Floor1Deps,
    private readonly visuals: Floor1VisualsPort,
  ) {}

  get phase(): Floor1Phase {
    return this._phase;
  }
  get models(): readonly CorridorModel[] {
    return this._result?.models ?? [];
  }
  get result(): Floor1Result | null {
    return this._result;
  }
  get chosen(): CorridorLetter | null {
    return this._chosen;
  }
  get score(): Score | null {
    return this._score;
  }
  /** A slower corridor is a pass, not a mistake. */
  get mistakes(): 0 {
    return 0;
  }
  get selectedTarget(): Target {
    return this.selected;
  }
  /** Judge Tour only: where the camera should be now, or null when no tour flight is running. */
  get tourPose(): { readonly x: number; readonly z: number } | null {
    return this._tourPose;
  }

  /**
   * Per frame, with the injected monotonic clock. Drives the Judge Tour: the loading timeout and the camera flight.
   * Does nothing outside the tour.
   */
  tick(nowMs: number): void {
    if (this.disposed || !this.mounted || !this.deps.judgeTour()) return;
    if (this._phase === 'loading') {
      const limitMs = FLOOR1_CONFIG.tour.loadingTimeoutSeconds * 1000;
      if (!this.loadFallbackStarted && nowMs - this.loadStartMs >= limitMs) {
        this.loadFallbackStarted = true;
        this.startBundledFallback(this.requested);
      }
      return;
    }
    const tour = this.tour;
    if (tour === null) {
      this._tourPose = null;
      return;
    }
    const f = tour.frame(nowMs);
    if (f.stage === 'done') {
      this._tourPose = null;
      return;
    }
    // One pose object, rewritten each frame.
    const pose = (this.poseBuf ??= { x: f.x, z: f.z });
    pose.x = f.x;
    pose.z = f.z;
    this._tourPose = pose;
  }

  /** Starts the default Target request. */
  mount(): void {
    if (this.mounted || this.disposed) return;
    this.mounted = true;
    this.visuals.setMotion({ reducedMotion: this.deps.reducedMotion(), flashMode: this.deps.flashMode() });
    this.visuals.openArchways(false);
    this.begin(DEFAULT_TARGET);
  }

  pickTarget(t: unknown): PickResult {
    if (this.disposed || !isTarget(t)) return 'rejected';
    if (this._phase !== 'hall') return 'rejected';
    if (t === this.selected) return 'same';
    if (!this.go('pickTarget')) return 'rejected';
    this._result = null;
    this.begin(t);
    // The click that picked the target is still active, so this also re-locks the pointer.
    this.deps.engine.resumeInput();
    return 'started';
  }

  enterCorridor(letter: CorridorLetter): boolean {
    if (this.disposed || !this.models.some((m) => m.letter === letter)) return false;
    if (!this.go('enterCorridor')) return false;
    this._chosen = letter;
    this.visuals.setDoorLocked(letter, false);
    return true;
  }

  leaveCorridor(): boolean {
    if (this.disposed) return false;
    const letter = this._chosen;
    if (!this.go('leaveCorridor')) return false;
    if (letter !== null) this.visuals.setDoorLocked(letter, true);
    this._chosen = null;
    this.setCard(null);
    return true;
  }

  /** The player entered `target-zone-{letter}`. Scores the floor and shows the closing line. */
  reachDoor(letter: CorridorLetter): boolean {
    if (this.disposed || this._phase !== 'corridor' || this._chosen !== letter) return false;
    if (!this.go('reachDoor')) return false;
    const result = this._result;
    const chosen = this.models.find((m) => m.letter === letter);
    if (!result || !chosen) return false;
    this._score = score(this.models, letter);
    this.setCard(null);

    const fastest = fastestCorridors(this.models);
    const best = fastest[0];
    if (best === undefined) {
      // No corridor has a Final_RTT: every corridor passes and the Doctor names no fastest probe.
      this.say(FLOOR1_LINES.silentDestination, {});
    } else if (this._score === 'full' && chosen.finalRttMs !== null) {
      this.say(FLOOR1_LINES.full, {
        finalRtt: chosen.finalRttMs.toFixed(1),
        target: result.dataTarget,
        asnPath: asnPath(chosen.hops),
      });
    } else if (best.finalRttMs !== null) {
      this.say(FLOOR1_LINES.pass, { fastestProbe: best.probeNetwork, fastestRtt: best.finalRttMs.toFixed(1) });
    }
    return true;
  }

  /**
   * The lantern nearest to the player, or null when none is. Shows the hop card inside `hopCard.showDistance`
   * and the first-time Doctor lines inside `doctor.nearDistance`.
   */
  setNearest(near: NearestLantern | null): void {
    if (this.disposed || (this._phase !== 'hall' && this._phase !== 'corridor')) return;
    const model = near === null ? undefined : this.models.find((m) => m.letter === near.letter);
    const card = near === null || model === undefined ? undefined : model.cards[near.index];
    if (near === null || model === undefined || card === undefined || near.distance > FLOOR1_CONFIG.hopCard.showDistance) {
      this.setCard(null);
    } else {
      this.setCard(card, `${near.letter}-${near.index}`);
    }
    if (near === null || model === undefined || near.distance > FLOOR1_CONFIG.doctor.nearDistance) return;
    this.hopLine(model, near.index);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.token++;
    this.abort?.abort();
    this.abort = null;
    // After the floor ended, the closing line stays on the bar through the exit fade.
    if (this._phase !== 'done') this.deps.subtitles.clear();
    this.deps.engine.resumeInput();
    // Removes every HUD element of this floor: badge, target buttons, notice, hop card and dialogs.
    this.cardKey = null;
    this.deps.ui.dispose();
  }

  // ---- internals ----

  private go(request: PhaseRequest): boolean {
    const next = nextPhase(this._phase, request);
    if (next === null) return false;
    this._phase = next;
    return true;
  }

  private stale(token: number): boolean {
    return this.disposed || token !== this.token;
  }

  /** Starts a request for `target`. The phase is already `loading`. */
  private begin(target: Target): void {
    this.requested = target;
    this.selected = target;
    this.abort?.abort();
    const ac = new AbortController();
    this.abort = ac;
    const token = ++this.token;
    this.loadStartMs = this.deps.now();
    this.loadFallbackStarted = false;
    this.tour = null;
    this._tourPose = null;
    this.deps.ui.hideUnavailable();
    this.visuals.openArchways(false);
    this.setCard(null);
    this.deps.ui.setHud(this.loadingHud(target));
    this.deps.ui.setTargetChoice(target, false, (t) => this.pickTarget(t));
    void this.load(target, token, ac.signal);
  }

  private loadingHud(target: Target): Floor1HudView {
    return { badge: null, target, capturedAt: null, notice: null, loadingText: `Measuring the roads to ${target}` };
  }

  private async requestRoads(target: Target, signal: AbortSignal): Promise<TracerouteResult | null> {
    try {
      return await this.deps.traceroute.get(TRACEROUTE_QUERY(target), signal);
    } catch {
      return null; // a throwing port is a failed request, never a crash
    }
  }

  private async load(target: Target, token: number, signal: AbortSignal): Promise<void> {
    const first = await this.requestRoads(target, signal);
    if (this.stale(token)) return;
    const direct = first && first.ok ? this.toResult(first, target, target) : null;
    if (direct) {
      this.apply(direct);
      return;
    }
    // Failure. A non-default Target may fall back to the default one, never relabeled as the picked Target.
    if (target !== DEFAULT_TARGET) {
      const second = await this.requestRoads(DEFAULT_TARGET, signal);
      if (this.stale(token)) return;
      const sub = second && second.ok ? this.toResult(second, DEFAULT_TARGET, target) : null;
      if (sub) {
        this.apply(sub);
        return;
      }
    }
    this.unavailable(target);
  }

  /** Judge Tour: the live request took too long. Continue with the Bundled_Snapshot (badge CACHED), or show the unavailable state. */
  private startBundledFallback(target: Target): void {
    this.abort?.abort();
    const ac = new AbortController();
    this.abort = ac;
    const token = ++this.token;
    void (async () => {
      let r: TracerouteResult | null = null;
      try {
        r = (await this.deps.traceroute.bundled?.(target, ac.signal)) ?? null;
      } catch {
        r = null;
      }
      if (this.stale(token)) return;
      const result = r && r.ok ? this.toResult(r, target, target) : null;
      if (result) this.apply(result);
      else this.unavailable(target);
    })();
  }

  /** Builds the result of a successful adapter call. Null when no corridor can be built. */
  private toResult(r: Extract<TracerouteResult, { ok: true }>, asked: Target, requested: Target): Floor1Result | null {
    const m: TracerouteMeasurement = r.telemetry.value;
    const models = buildCorridorModels(m);
    if (models.length === 0) return null;
    // The corridors belong to the Target of the measurement itself.
    const dataTarget: Target = isTarget(m.target) ? m.target : asked;
    const substituted = dataTarget !== requested;
    return {
      dataTarget,
      requestedTarget: requested,
      // Provenance is always the adapter's own. A substitution is shown by the data Target and the notice,
      // so data measured for another Target is never presented as the picked Target.
      badge: r.telemetry.provenance.badge,
      capturedAt: r.telemetry.provenance.capturedAt,
      models,
      substituted,
    };
  }

  private apply(result: Floor1Result): void {
    if (!this.go('resultReady')) return;
    this._result = result;
    this._score = null;
    this._chosen = null;
    this.seenHops.clear();
    this.selected = result.dataTarget;
    this.visuals.buildCorridors(result.models, result.dataTarget);
    this.visuals.openArchways(true);
    this.deps.ui.setHud({
      badge: BADGE[result.badge],
      target: result.dataTarget,
      capturedAt: result.badge === 'LIVE_STREAM' ? null : result.capturedAt,
      notice: result.substituted
        ? `Could not get the roads to ${result.requestedTarget}. Showing ${result.dataTarget}.`
        : null,
      loadingText: null,
    });
    this.deps.ui.setTargetChoice(this.selected, true, (t) => this.pickTarget(t));
    this.arrival(result);
    if (this.deps.judgeTour()) {
      // First Fastest_Corridor in `results` order. When none is ranked, the first corridor.
      const letter = (fastestCorridors(result.models)[0] ?? result.models[0])?.letter;
      if (letter !== undefined) this.tour = new TourRunner(FLOOR1_CONFIG.tour, letter, this.deps.now());
    }
  }

  private arrival(result: Floor1Result): void {
    const count = result.models.length;
    const measured = Date.parse(result.capturedAt);
    const secondsAgo = Number.isFinite(measured) ? Math.max(0, Math.round((this.deps.wallNow() - measured) / 1000)) : null;
    this.say(arrivalLine(count), {
      corridorCount: corridorCountWord(count),
      target: result.dataTarget,
      secondsAgo,
    });
  }

  private unavailable(target: Target): void {
    this._result = null;
    this.deps.ui.setHud({ badge: null, target, capturedAt: null, notice: null, loadingText: null });
    this.deps.engine.suspendInput();
    this.deps.ui.showUnavailable({
      onTryAgain: () => {
        if (this.disposed || this._phase !== 'loading') return;
        this.deps.engine.resumeInput();
        this.begin(this.requested);
      },
      onTitle: () => {
        if (!this.disposed) this.deps.navigation.returnToTitle();
      },
    });
  }

  /** Doctor lines of one lantern, once per hop and once per run for each kind. */
  private hopLine(model: CorridorModel, index: number): void {
    const key = `${model.letter}-${index}`;
    if (this.seenHops.has(key)) return;
    this.seenHops.add(key);
    const hop = model.hops[index];
    const card = model.cards[index];
    if (hop === undefined || card === undefined) return;

    if (card.state === 'strobe' && !this.shown.has(FLOOR1_LINES.strobe.id)) {
      this.say(FLOOR1_LINES.strobe, { rtt: hop.rttAvgMs === null ? null : Math.round(hop.rttAvgMs), hop: hop.index });
      return;
    }
    if (card.state === 'dark' && !this.shown.has(FLOOR1_LINES.dark.id)) {
      this.say(FLOOR1_LINES.dark, {});
      return;
    }
    if (hop.rttAvgMs !== null && !hop.timedOut && !this.shown.has(FLOOR1_LINES.lower.id)) {
      const earlier = nearestEarlierRtt(model, index);
      if (earlier !== null && hop.rttAvgMs < earlier) this.say(FLOOR1_LINES.lower, {});
    }
  }

  private setCard(card: HopCard | null, key: string | null = null): void {
    const k = card === null ? null : key;
    if (k === this.cardKey) return;
    this.cardKey = k;
    this.deps.ui.showHopCard(card);
    if (card !== null) {
      this.deps.ui.announce(`Hop ${card.hop}, ${card.address}, ${card.asnText}, ${card.rttText}. ${card.stateText}.`);
    }
  }

  /** Shows a Doctor line through the subtitle bar and the aria-live region. A line the Token_Guard drops shows nowhere. */
  private say(line: Floor1DoctorLine, tokens: Readonly<Record<string, Floor1TokenValue>>): void {
    const text = fillLine(line, tokens);
    if (text === null) return;
    this.shown.add(line.id);
    void this.deps.subtitles.show({ text }).catch(() => undefined);
    this.deps.ui.announce(text);
  }
}

/** RTT of the nearest earlier hop that has one, or null. */
function nearestEarlierRtt(model: CorridorModel, index: number): number | null {
  for (let i = index - 1; i >= 0; i--) {
    const h = model.hops[i];
    if (h !== undefined && !h.timedOut && h.rttAvgMs !== null) return h.rttAvgMs;
  }
  return null;
}
