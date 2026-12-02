// Floor 2 controller: phases, event selection with a request token, card choice, Mistakes, Doctor lines and the Judge Tour.
// No DOM and no Three.js. Every network call goes through the injected ports (src/adapters/). The verdict comes from rules.ts.
import type { ProvenanceBadge } from '../../adapters/types';
import { playSfx } from '../../audio';
import { FLOOR2_CONFIG } from './config';
import type { SelectionConfig } from './selection';
import type {
  CandleReading,
  CardId,
  CardView,
  Floor2Deps,
  Floor2HudView,
  Floor2VisualsPort,
  HudBadge,
  OutageCase,
} from './deps';
import { CARD_IDS } from './deps';
import {
  correctLine,
  facebookLessonLine,
  hintLine,
  mapLabel,
  planchetteLine,
  readingLine,
  wrongCardLine,
} from './doctor';
import { FLOOR2_LAYOUT } from './layout';
import { nextPhase, type Floor2Phase, type PhaseRequest } from './phase';
import { chooseCase } from './selection';
import { CARD_DESCRIPTION, CARD_TITLE, FLOOR2_LINES } from './strings';
import { slideProgress, tourStep, walkPose } from './tourScript';

const BADGE: Readonly<Record<ProvenanceBadge, HudBadge>> = {
  LIVE_STREAM: 'LIVE',
  CACHED_SNAPSHOT: 'CACHED',
  HISTORICAL_GHOST: 'HISTORICAL_GHOST',
};

const LOADING_TEXT = 'The planchette is listening';

export type ChoiceResult = 'correct' | 'wrong' | 'rejected';

export class Floor2Controller {
  private _phase: Floor2Phase = 'loading';
  private _case: OutageCase | null = null;
  private _mistakes = 0;
  private readonly burned = new Set<CardId>();
  private token = 0;
  private abort: AbortController | null = null;
  private liveTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private mounted = false;
  private cardsOpen = false;
  /** Monotonic ms when the sliding or the tour started. */
  private startMs = 0;
  private tourDone = new Set<string>();
  private poseBuf: { x: number; z: number } | null = null;
  private _tourPose: { x: number; z: number } | null = null;

  constructor(
    private readonly deps: Floor2Deps,
    private readonly visuals: Floor2VisualsPort,
    private readonly cfg: typeof FLOOR2_CONFIG = FLOOR2_CONFIG,
  ) {}

  get phase(): Floor2Phase {
    return this._phase;
  }
  get outageCase(): OutageCase | null {
    return this._case;
  }
  get mistakes(): number {
    return this._mistakes;
  }
  get burnedCards(): readonly CardId[] {
    return [...this.burned];
  }
  /** Judge Tour only: where the camera should be now, or null. */
  get tourPose(): { readonly x: number; readonly z: number } | null {
    return this._tourPose;
  }

  mount(): void {
    if (this.mounted || this.disposed) return;
    this.mounted = true;
    this.visuals.setMotion(this.deps.reducedMotion());
    this.begin();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.token++;
    this.abort?.abort();
    this.abort = null;
    this.clearTimer();
    if (this.cardsOpen) this.deps.engine.resumeInput();
    this.cardsOpen = false;
    this.deps.subtitles.clear();
    this.deps.ui.dispose();
  }

  /** Per frame, with the injected monotonic clock. Drives the slide (normal play) and the Judge Tour. */
  tick(nowMs: number): void {
    if (this.disposed || !this.mounted) return;
    const tour = this.deps.judgeTour();
    if (this._phase === 'sliding' && !tour) {
      const p = (nowMs - this.startMs) / (this.cfg.slide.seconds * 1000);
      this.visuals.setSlide(Math.min(1, Math.max(0, p)));
      if (p >= 1) this.startReading();
      return;
    }
    if (!tour || this._phase === 'loading') {
      this._tourPose = null;
      return;
    }
    this.tourTick((nowMs - this.startMs) / 1000);
  }

  /** The player places a card. Rejected outside the `choosing` phase or for a burned card. */
  chooseCard(id: CardId): ChoiceResult {
    const c = this._case;
    if (this.disposed || this._phase !== 'choosing' || c === null || c.decision === null) return 'rejected';
    if (!CARD_IDS.includes(id) || this.burned.has(id)) return 'rejected';

    if (id === c.decision.verdict) {
      this.go('correctCard');
      this.visuals.placeCard(id);
      this.visuals.relight();
      this.visuals.unlockDoor();
      this.closeCards();
      this.pushHud();
      const line = correctLine(c, id);
      if (line !== null) void this.speak([line]);
      this.deps.ui.announce('Door to the Finale unlocked.');
      return 'correct';
    }

    this.burned.add(id);
    this._mistakes++;
    playSfx('card-burn');
    this.visuals.burnCard(id);
    this.pushHud();
    this.showCards();
    const line = wrongCardLine(id, c, this.cfg);
    if (line !== null) void this.speak([line]);
    return 'wrong';
  }

  /** Escape on the card overlay. Only while choosing; the cards stay available through `reopenCards`. */
  dismissCards(): void {
    if (this.disposed || this._phase !== 'choosing' || !this.cardsOpen) return;
    this.closeCards();
    this.deps.ui.announce('Cards closed. Press E at the side table to reopen.');
  }

  /** E at the side table. Does nothing outside `choosing`, while the cards are open, or during the Judge Tour. */
  reopenCards(): void {
    if (this.disposed || this._phase !== 'choosing' || this.cardsOpen || this.deps.judgeTour()) return;
    this.showCards();
  }

  /** "Try again" on the unavailable dialog. */
  retry(): void {
    if (this.disposed || nextPhase(this._phase, 'retry') === null) return;
    this.deps.ui.hideUnavailable();
    this.go('retry');
    this.begin();
  }

  // ---- internals ----

  private go(req: PhaseRequest): boolean {
    const n = nextPhase(this._phase, req);
    if (n === null) return false;
    this._phase = n;
    return true;
  }

  private clearTimer(): void {
    if (this.liveTimer !== null) clearTimeout(this.liveTimer);
    this.liveTimer = null;
  }

  private begin(): void {
    const myToken = ++this.token;
    this.abort?.abort();
    this.clearTimer();
    const all = new AbortController();
    const live = new AbortController();
    this.abort = all;
    this._case = null;
    this._mistakes = 0;
    this.burned.clear();
    this.tourDone.clear();
    this._tourPose = null;
    this.visuals.setFlames(null, null, null);
    this.visuals.setSlide(0);
    this.pushHud();
    // The live attempt has its own time limit. After it, the ghosts still get their turn.
    this.liveTimer = setTimeout(() => live.abort(), this.cfg.selection.timeoutSeconds * 1000);
    void chooseCase(
      { signals: this.deps.signals, ghosts: this.deps.ghosts },
      this.cfg as SelectionConfig,
      Math.floor(this.deps.wallNow() / 1000),
      live.signal,
      all.signal,
    )
      .catch(() => null)
      .then((c) => {
        // A stale answer (new request, or disposed) is ignored.
        if (this.disposed || myToken !== this.token) return;
        this.clearTimer();
        this.apply(c);
      });
  }

  private apply(c: OutageCase | null): void {
    this.startMs = this.deps.now();
    if (c === null) {
      this.go('noCase');
      this.pushHud();
      this.visuals.unlockDoor(); // the game stays playable (Requirement 4.8)
      this.deps.ui.showUnavailable({ onTryAgain: () => this.retry(), onTitle: () => this.deps.navigation.returnToTitle() });
      void this.speak([FLOOR2_LINES.unavailable.text]);
      return;
    }
    this._case = c;
    this.visuals.setCase(mapLabel(c), `${c.entityType}/${c.entityCode}`);

    if (c.unscoredLesson) {
      // No card choice, no Mistake. The Doctor tells the lesson and the door unlocks.
      this.go('lessonReady');
      this.visuals.setFlames(null, null, null);
      this.visuals.setSlide(1);
      this.visuals.unlockDoor();
      this.pushHud();
      const first = planchetteLine(c, this.nowS());
      void this.speak([...(first === null ? [] : [first]), facebookLessonLine()]);
      return;
    }

    this.go('caseReady');
    const d = c.decision;
    if (d !== null) {
      this.visuals.setFlames(d.bgp === null ? null : d.bgp.pct / 100, d.probing === null ? null : d.probing.pct / 100, d.telescope === null ? null : d.telescope.pct / 100);
    }
    this.pushHud();
  }

  private nowS(): number {
    return Math.floor(this.deps.wallNow() / 1000);
  }

  private startReading(): void {
    const c = this._case;
    if (c === null || !this.go('slideDone')) return;
    this.visuals.setSlide(1);
    const lines: string[] = [];
    const a = planchetteLine(c, this.nowS());
    const b = readingLine(c);
    if (a !== null) lines.push(a);
    if (b !== null) lines.push(b);
    void this.speak(lines);
    this.goChoosing();
  }

  private goChoosing(): void {
    const c = this._case;
    if (c === null || c.decision === null || !this.go('readDone')) return;
    void this.speak([hintLine(c.decision)]);
    if (!this.deps.judgeTour()) this.showCards();
  }

  private cardViews(): CardView[] {
    return CARD_IDS.map((id) => ({
      id,
      title: CARD_TITLE[id],
      description: CARD_DESCRIPTION[id],
      burned: this.burned.has(id),
    }));
  }

  private showCards(): void {
    if (!this.cardsOpen) this.deps.engine.suspendInput();
    this.cardsOpen = true;
    this.deps.ui.showCards(
      this.cardViews(),
      (id) => void this.chooseCard(id),
      () => this.dismissCards(),
    );
  }

  private closeCards(): void {
    this.deps.ui.hideCards();
    if (this.cardsOpen) this.deps.engine.resumeInput();
    this.cardsOpen = false;
  }

  /** Doctor lines one after the other. A newer phase or a dispose stops the rest. */
  private async speak(lines: readonly string[]): Promise<void> {
    const t = this.token;
    for (const text of lines) {
      if (this.disposed || t !== this.token) return;
      await this.deps.subtitles.show({ text });
    }
  }

  private pushHud(): void {
    const c = this._case;
    const d = c?.decision ?? null;
    const candles: CandleReading[] = [
      { name: 'BGP', pct: d?.bgp?.pct ?? null },
      { name: 'Active Probing', pct: d?.probing?.pct ?? null },
      { name: 'Telescope', pct: d?.telescope?.pct ?? null },
    ];
    const view: Floor2HudView = {
      badge: c === null ? null : BADGE[c.provenance.badge],
      label: c === null ? null : mapLabel(c),
      capturedAt: c !== null && c.provenance.badge !== 'LIVE_STREAM' ? c.provenance.capturedAt : null,
      candles: c === null || c.unscoredLesson ? [] : candles,
      loadingText: this._phase === 'loading' ? LOADING_TEXT : null,
      mistakes: this._mistakes,
    };
    this.deps.ui.setHud(view);
  }

  /** Judge Tour: slide, read, card, correct. About 12 seconds. */
  private tourTick(elapsedS: number): void {
    const t = this.cfg.tour;
    const step = tourStep(elapsedS, t);
    const once = (key: string, fn: () => void): void => {
      if (this.tourDone.has(key)) return;
      this.tourDone.add(key);
      fn();
    };
    const c = this._case;

    if (this._phase === 'sliding' && step === 'slide') this.visuals.setSlide(slideProgress(elapsedS, t));
    if (step === 'read' || step === 'card' || step === 'correct' || step === 'done') {
      if (this._phase === 'sliding') once('read', () => this.startReading());
    }
    if (c !== null && c.decision !== null && this._phase === 'choosing' && (step === 'card' || step === 'correct' || step === 'done')) {
      const verdict = c.decision.verdict;
      if (verdict !== 'inconclusive') {
        once('card', () => this.visuals.placeCard(verdict));
        if (step === 'correct' || step === 'done') once('correct', () => void this.chooseCard(verdict));
      }
    }

    // The camera walks to the Finale door once the door is unlocking, so the tour carries on by itself.
    const spawn = FLOOR2_LAYOUT.spawn.position;
    const zone = FLOOR2_LAYOUT.zones.find((z) => z.name === 'finale-door-zone');
    const unlocked = this._phase === 'solved' || this._phase === 'lesson' || this._phase === 'unavailable';
    if (!unlocked || zone === undefined) {
      this._tourPose = null;
      return;
    }
    const pose = walkPose(elapsedS, t, { x: spawn[0], z: spawn[2] }, { x: zone.center[0], z: zone.center[2] });
    if (pose === null) {
      this._tourPose = null;
      return;
    }
    const buf = (this.poseBuf ??= { x: pose.x, z: pose.z });
    buf.x = pose.x;
    buf.z = pose.z;
    this._tourPose = buf;
  }
}
