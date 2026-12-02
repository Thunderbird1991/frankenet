import { playSfx } from '../../audio';
import { buildBoardView, strandLabel, type BoardView } from './boardViewModel';
import { PROLOGUE_CONFIG } from './config';
import { CrimpHold } from './crimpHold';
import type { BoardHandlers, PrologueDeps, PrologueVisualsPort } from './deps';
import { fillTemplate, formatPinList } from './format';
import { judgeT568B, type StrandId } from './judge';
import { PhaseMachine, type ProloguePhase } from './phase';
import { initialState, isFull, place, returnToTray, type PlacementState } from './placement';
import { shuffleStrands } from './shuffle';
import { DOCTOR_LINES, PROLOGUE_TEXT } from './strings';
import { TourRunner, type TourActions } from './tourScript';

/**
 * The puzzle state machine of the Prologue. No DOM and no Three.js: everything outside goes through
 * `deps` and `visuals`, and every timed thing reads the injected clock from `tick(nowMs)`.
 */
export class PrologueController {
  private readonly machine = new PhaseMachine();
  private readonly hold = new CrimpHold(PROLOGUE_CONFIG.crimp.holdSeconds);
  private state: PlacementState | null = null;
  private selection: StrandId | null = null;
  private wrongPins: readonly number[] = [];
  private mistakeCount = 0;
  private holdPercent: number | null = null;
  private inZone = false;
  private boardShownOnce = false;
  private doorIsUnlocked = false;
  private doorLineShown = false;
  private solvedLine: Promise<void> = Promise.resolve();
  private tour: TourRunner | null = null;
  private disposed = false;
  private mounted = false;
  private lastNow = 0;

  private readonly handlers: BoardHandlers = {
    onSelect: (id) => this.select(id),
    onPlace: (id, slot) => void this.placeStrand(id, slot),
    onReturnToTray: (id) => void this.returnToTray(id),
    onClearSelection: () => this.clearSelection(),
    onCrimpPress: () => this.pressCrimp(),
    onCrimpRelease: () => this.releaseCrimp(),
    onClose: () => void this.closeBoard(),
  };

  constructor(
    private readonly deps: PrologueDeps,
    private readonly visuals: PrologueVisualsPort,
  ) {}

  get phase(): ProloguePhase {
    return this.machine.phase;
  }

  /** Exposed for the later Autopsy wiring. */
  get mistakes(): number {
    return this.mistakeCount;
  }

  get doorUnlocked(): boolean {
    return this.doorIsUnlocked;
  }

  mount(): void {
    if (this.disposed || this.mounted) return;
    this.mounted = true;
    this.lastNow = this.deps.now();
    this.say(fillTemplate(DOCTOR_LINES.intro));
    if (this.deps.judgeTour()) this.tour = new TourRunner(PROLOGUE_CONFIG.tour, this.lastNow);
  }

  setInZone(inZone: boolean): void {
    if (!this.disposed) this.inZone = inZone;
  }

  tick(nowMs: number): void {
    if (this.disposed || !this.mounted) return;
    this.lastNow = nowMs;
    this.tour?.step(nowMs, this.tourActions);

    if (this.machine.phase !== 'crimping') return;
    const status = this.hold.step(nowMs);
    if (status.state === 'holding') {
      if (status.percent !== this.holdPercent) {
        this.holdPercent = status.percent;
        this.refresh();
      }
    } else if (status.state === 'complete') {
      this.completeCrimp();
    }
  }

  interactHeart(): boolean {
    if (this.disposed || this.machine.phase !== 'walking') return false;
    if (!this.inZone && this.tour === null) return false;
    if (!this.machine.request('board')) return false;
    this.deps.engine.suspendInput();
    this.state ??= initialState(shuffleStrands(this.deps.seed()));
    this.deps.ui.openBoard(this.view(), this.handlers);
    if (!this.boardShownOnce) {
      this.boardShownOnce = true;
      this.say(fillTemplate(DOCTOR_LINES.board));
    }
    return true;
  }

  /** From `failed` it passes through `board`. Rejected while crimping or solved. */
  closeBoard(): boolean {
    if (this.disposed) return false;
    const p = this.machine.phase;
    if (p !== 'board' && p !== 'failed') return false;
    if (p === 'failed') this.machine.request('board');
    if (!this.machine.request('walking')) return false;
    this.wrongPins = [];
    this.selection = null;
    this.holdPercent = null;
    this.hold.cancel();
    this.deps.ui.closeBoard();
    this.deps.engine.resumeInput();
    return true;
  }

  select(id: StrandId): void {
    if (this.disposed || this.state === null) return;
    const p = this.machine.phase;
    if (p !== 'board' && p !== 'failed') return;
    this.selection = this.selection === id ? null : id;
    this.refresh();
  }

  clearSelection(): void {
    if (this.disposed || this.selection === null) return;
    this.selection = null;
    this.refresh();
  }

  placeStrand(id: StrandId, slot: number): boolean {
    if (!this.canEdit() || this.state === null) return false;
    const next = place(this.state, id, slot);
    if (next === this.state) return false;
    this.applyChange(next);
    playSfx('strand-drop');
    this.deps.ui.announce(PROLOGUE_TEXT.placed(strandLabel(id), slot));
    return true;
  }

  returnToTray(id: StrandId): boolean {
    if (!this.canEdit() || this.state === null) return false;
    const next = returnToTray(this.state, id);
    if (next === this.state) return false;
    this.applyChange(next);
    this.deps.ui.announce(PROLOGUE_TEXT.returned(strandLabel(id)));
    return true;
  }

  pressCrimp(nowMs: number = this.deps.now()): void {
    if (this.disposed || this.state === null || this.machine.phase !== 'board' || !isFull(this.state)) return;
    this.hold.press(nowMs);
    if (!this.machine.request('crimping')) {
      this.hold.cancel();
      return;
    }
    this.holdPercent = 0;
    this.refresh();
  }

  releaseCrimp(): void {
    if (this.disposed) return;
    this.hold.release();
    if (this.machine.phase === 'crimping' && this.machine.request('board')) {
      this.holdPercent = null;
      this.refresh();
    }
  }

  /** The floor forwards `Door.isOpen` once. Shows the door line after the solved line has finished. */
  onDoorOpened(): void {
    if (this.disposed || this.machine.phase !== 'solved' || this.doorLineShown) return;
    this.doorLineShown = true;
    const line = fillTemplate(DOCTOR_LINES.doorOpen);
    void this.solvedLine.then(() => {
      if (!this.disposed) this.say(line);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    const boardOpen = ['board', 'crimping', 'failed'].includes(this.machine.phase);
    this.disposed = true;
    this.hold.cancel();
    this.tour = null;
    this.deps.ui.dispose();
    this.deps.subtitles.clear();
    if (boardOpen) this.deps.engine.resumeInput();
  }

  // ---- internals ----

  private readonly tourActions: TourActions = {
    interactHeart: () => void this.interactHeart(),
    placeStrand: (id, slot) => void this.placeStrand(id, slot),
    pressCrimp: () => this.pressCrimp(this.lastNow),
    goToFloor1: () => this.deps.engine.goToFloor1(),
  };

  /** Strands can change in `board`, `failed` and `crimping`. Never in `walking` or `solved`. */
  private canEdit(): boolean {
    if (this.disposed) return false;
    const p = this.machine.phase;
    return p === 'board' || p === 'failed' || p === 'crimping';
  }

  private applyChange(next: PlacementState): void {
    this.hold.cancel();
    this.holdPercent = null;
    const p = this.machine.phase;
    if (p === 'crimping' || p === 'failed') this.machine.request('board');
    this.wrongPins = [];
    this.selection = null;
    this.state = next;
    this.refresh();
  }

  private view(): BoardView {
    return buildBoardView({
      state: this.state ?? initialState([]),
      selection: this.selection,
      wrongPins: this.wrongPins,
      phase: this.machine.phase,
      holdPercent: this.holdPercent,
      flashMode: this.deps.flashMode(),
      reducedMotion: this.deps.reducedMotion(),
    });
  }

  private refresh(): void {
    this.deps.ui.updateBoard(this.view());
  }

  /** Shows a line through the subtitles and the aria-live region. A null line is not shown at all. */
  private say(text: string | null): Promise<void> {
    if (text === null || this.disposed) return Promise.resolve();
    this.deps.ui.announce(text);
    return this.deps.subtitles.show({ text });
  }

  private completeCrimp(): void {
    if (this.state === null) return;
    const result = judgeT568B(this.state.slots);
    if (!result.ok) {
      // Cannot happen with a full board. Go back to the board and count nothing.
      this.hold.release();
      this.holdPercent = null;
      this.machine.request('board');
      this.refresh();
      return;
    }
    this.holdPercent = null;
    if (result.correct) {
      if (!this.machine.request('solved')) return;
      playSfx('crimp');
      playSfx('heart-thump'); // the heart wakes
      this.tour?.solvedAt(this.lastNow);
      this.wrongPins = [];
      this.selection = null;
      const reduced = this.deps.reducedMotion();
      this.visuals.playSuccess({ reducedMotion: reduced });
      this.visuals.setLinkLed(true);
      this.deps.ui.setLinkHud(PROLOGUE_TEXT.linkUp);
      this.solvedLine = this.say(fillTemplate(DOCTOR_LINES.solved));
      this.deps.ui.closeBoard();
      this.deps.engine.resumeInput();
      this.doorIsUnlocked = true;
      if (reduced) this.visuals.showDoorOpen();
      else this.visuals.unlockDoor();
      return;
    }

    if (!this.machine.request('failed')) return;
    playSfx('crimp');
    playSfx('wire-wrong');
    playSfx('spark-crackle'); // sparks fly from the heart machine
    if (this.tour === null) this.mistakeCount += 1;
    this.wrongPins = result.wrongPins;
    this.selection = null;
    this.visuals.playFailure({ reducedMotion: this.deps.reducedMotion(), flashMode: this.deps.flashMode() });
    this.refresh();
    const line =
      this.mistakeCount >= 2
        ? fillTemplate(DOCTOR_LINES.fail2)
        : fillTemplate(DOCTOR_LINES.fail1, { wrongPins: formatPinList(result.wrongPins) });
    void this.say(line);
  }
}
