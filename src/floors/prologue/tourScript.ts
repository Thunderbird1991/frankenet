import type { PrologueTourConfig } from './config';
import type { StrandId } from './judge';

export interface TourActions {
  interactHeart(): void;
  placeStrand(id: StrandId, slot: number): void;
  pressCrimp(): void;
  goToFloor1(): void;
}

const ms = (seconds: number): number => Math.round(seconds * 1000);

/**
 * The Judge Tour script. Stepped by the controller tick with the injected clock only. Uses the same
 * controller actions as the player. Each action runs at most once.
 */
export class TourRunner {
  private boardDone = false;
  private placed = 0;
  private crimpDone = false;
  private solvedAtMs: number | null = null;
  private floorDone = false;

  constructor(
    private readonly cfg: PrologueTourConfig,
    private readonly startMs: number,
  ) {}

  /** The controller calls it when the crimp was judged correct, to schedule the transition. */
  solvedAt(nowMs: number): void {
    if (this.solvedAtMs === null) this.solvedAtMs = nowMs;
  }

  private snapAt(k: number): number {
    return this.startMs + ms(this.cfg.firstSnapAtSeconds) + (k - 1) * ms(this.cfg.snapSeconds);
  }

  /** Runs every action whose time has come, in order. */
  step(nowMs: number, a: TourActions): void {
    if (!this.boardDone) {
      if (nowMs < this.startMs + ms(this.cfg.boardAtSeconds)) return;
      this.boardDone = true;
      a.interactHeart();
    }
    while (this.placed < 8 && nowMs >= this.snapAt(this.placed + 1)) {
      this.placed += 1;
      a.placeStrand(this.placed as StrandId, this.placed);
    }
    if (this.placed < 8) return;
    if (!this.crimpDone && nowMs >= this.snapAt(8) + ms(this.cfg.crimpPauseSeconds)) {
      this.crimpDone = true;
      a.pressCrimp();
    }
    if (!this.floorDone && this.solvedAtMs !== null && nowMs >= this.solvedAtMs + ms(this.cfg.afterSolvedSeconds)) {
      this.floorDone = true;
      a.goToFloor1();
    }
  }
}
