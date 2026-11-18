import { HoldTracker } from '../../engine/hold';
import type { HoldEvent } from '../../engine/hold';
import { FINALE_CONFIG } from './config';
import type { CauseChoice } from './possession';

const T = FINALE_CONFIG.tour;

/** Times are seconds from the start of the possession. */
export const TOUR_SCRIPT = Object.freeze([
  { at: 0, step: 'possession' }, // done by the controller when the snapshot has loaded
  { at: T.grimoireAt, step: 'open-grimoire' },
  { at: T.chooseAt, step: 'choose-cause' },
  { at: T.closeAt, step: 'close-grimoire' },
  { at: T.holdAt, step: 'hold' },
] as const);

/** The controller methods a player reaches. The runner calls only these. */
export interface TourControls {
  openGrimoire(): void;
  chooseCause(choice: CauseChoice): void;
  closeGrimoire(): void;
  /** One hold event with its progress (0 to 1). `complete` is the same entry as a real lever pull. */
  scriptedHold(event: HoldEvent, progress: number): void;
}

/** Runs TOUR_SCRIPT on the injected clock. No timers of its own. */
export class TourRunner {
  private next = 0;
  private cancelled = false;
  private holding = false;
  private finished = false;
  private readonly hold = new HoldTracker();

  constructor(
    private readonly startMs: number,
    private readonly ctl: TourControls,
    private readonly choice: CauseChoice,
  ) {}

  get done(): boolean {
    return this.finished;
  }

  /** Fires every event whose time has come, in order, then steps the hold. */
  tick(nowMs: number, dtSeconds: number): void {
    if (this.cancelled || this.finished) return;
    const elapsed = (nowMs - this.startMs) / 1000;
    while (this.next < TOUR_SCRIPT.length) {
      const ev = TOUR_SCRIPT[this.next];
      if (ev === undefined || elapsed < ev.at) break;
      this.next += 1;
      if (this.cancelled) return;
      switch (ev.step) {
        case 'open-grimoire':
          this.ctl.openGrimoire();
          break;
        case 'choose-cause':
          this.ctl.chooseCause(this.choice);
          break;
        case 'close-grimoire':
          this.ctl.closeGrimoire();
          break;
        case 'hold':
          this.holding = true;
          break;
        default:
          break; // 'possession' belongs to the controller
      }
    }
    if (this.holding && !this.cancelled) this.stepHold(dtSeconds);
  }

  private stepHold(dtSeconds: number): void {
    const e = this.hold.step({
      dt: dtSeconds,
      pressed: true,
      keyHeld: true,
      targeted: true,
      allowed: true,
      holdSeconds: FINALE_CONFIG.lever.holdSeconds,
    });
    if (e === 'none') return;
    const progress = e === 'complete' ? 1 : this.hold.progress;
    this.ctl.scriptedHold(e, progress);
    if (e === 'complete' || e === 'cancel') {
      this.holding = false;
      this.finished = true;
    }
  }

  /** Escape or SKIP: no pending event can fire after this. */
  cancel(): void {
    this.cancelled = true;
    this.holding = false;
    this.hold.reset();
  }
}
