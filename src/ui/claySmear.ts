import type { Fader } from '../engine/fader';
import { SMEAR_HALF_SECONDS, UI_CONFIG } from './config';
import { smearFrame, smearPolygon, smearRimPolygon, toClipPath, type Phase } from './smear';

export interface ClaySmearOptions {
  now?: () => number; // milliseconds
  requestFrame?: (fn: () => void) => number;
  cancelFrame?: (id: number) => void;
  reducedMotion?: () => boolean;
}

/**
 * The full-screen clay wipe. Two halves (cover, reveal) of 0.4 s, in steps of 1/12 s.
 * It is also the engine's Fader, so floor-to-floor transitions use the same wipe.
 * No animation loop runs while it is idle, and the DOM is written only when the step changes.
 */
export class ClaySmear implements Fader {
  private readonly el: HTMLDivElement;
  private readonly rim: HTMLDivElement;
  private readonly clay: HTMLDivElement;
  private readonly now: () => number;
  private readonly requestFrame: (fn: () => void) => number;
  private readonly cancelFrame: (id: number) => void;
  private readonly reducedMotion: () => boolean;
  private chain: Promise<void> = Promise.resolve();
  private frameId: number | null = null;
  private active = false;
  private disposed = false;
  private readonly blockKeys = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
  };

  constructor(
    private readonly doc: Document = document,
    opts: ClaySmearOptions = {},
  ) {
    this.now = opts.now ?? (() => performance.now());
    this.requestFrame = opts.requestFrame ?? ((fn) => requestAnimationFrame(fn));
    this.cancelFrame = opts.cancelFrame ?? ((id) => cancelAnimationFrame(id));
    this.reducedMotion =
      opts.reducedMotion ??
      (() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

    this.el = doc.createElement('div');
    this.el.className = 'fn-smear';
    this.el.setAttribute('aria-hidden', 'true');
    this.rim = doc.createElement('div');
    this.rim.className = 'fn-smear-rim';
    this.clay = doc.createElement('div');
    this.clay.className = 'fn-smear-clay';
    this.el.append(this.rim, this.clay);
    doc.body.appendChild(this.el);
  }

  /** Covers the screen with clay. Resolves when the screen is fully covered. */
  cover(halfSeconds?: number): Promise<void> {
    return this.enqueue(() => this.runHalf('cover', halfSeconds));
  }

  /** Clears the clay away. Resolves when the screen is fully visible again. */
  reveal(halfSeconds?: number): Promise<void> {
    return this.enqueue(() => this.runHalf('reveal', halfSeconds));
  }

  fadeOut(seconds: number): Promise<void> {
    return this.cover(seconds);
  }

  fadeIn(seconds: number): Promise<void> {
    return this.reveal(seconds);
  }

  /** Cover, swap the screen while covered, reveal. */
  async run(swap: () => void | Promise<void>): Promise<void> {
    await this.cover();
    await swap();
    await this.reveal();
  }

  dispose(): void {
    this.disposed = true;
    if (this.frameId !== null) this.cancelFrame(this.frameId);
    this.frameId = null;
    this.hide();
    this.el.remove();
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    // Two smears never overlap: each waits for the one before it.
    const run = this.chain.then(task);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private halfFor(requested: number | undefined): number {
    if (this.reducedMotion()) return UI_CONFIG.smear.reducedMotionHalfSeconds;
    return requested !== undefined && requested > 0 ? requested : SMEAR_HALF_SECONDS;
  }

  private runHalf(phase: Phase, requested: number | undefined): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const half = this.halfFor(requested);
    this.show();
    return new Promise((resolve) => {
      const start = this.now();
      let lastStep = -1;
      const tick = (): void => {
        this.frameId = null;
        if (this.disposed) return resolve();
        const elapsed = (this.now() - start) / 1000;
        const frame = smearFrame(elapsed, half);
        // Write only when the stop-motion step changed (at most 12 times a second).
        if (frame.step !== lastStep) {
          lastStep = frame.step;
          this.draw(frame.progress, frame.step, phase);
        }
        if (elapsed >= half) {
          this.draw(1, frame.step, phase);
          if (phase === 'reveal') this.hide();
          return resolve();
        }
        this.frameId = this.requestFrame(tick);
      };
      // The first frame is drawn at once, so the wipe never starts with a gap.
      tick();
    });
  }

  private draw(progress: number, step: number, phase: Phase): void {
    this.clay.style.clipPath = toClipPath(smearPolygon(progress, step, phase));
    this.rim.style.clipPath = toClipPath(smearRimPolygon(progress, step, phase));
  }

  private show(): void {
    if (this.active) return;
    this.active = true;
    this.el.classList.add('is-active'); // pointer events are blocked from now on
    const focused = this.doc.activeElement as HTMLElement | null;
    focused?.blur?.(); // keys must not reach the buttons below
    this.doc.addEventListener('keydown', this.blockKeys, true);
    this.doc.addEventListener('keyup', this.blockKeys, true);
  }

  private hide(): void {
    if (!this.active) return;
    this.active = false;
    this.el.classList.remove('is-active');
    this.doc.removeEventListener('keydown', this.blockKeys, true);
    this.doc.removeEventListener('keyup', this.blockKeys, true);
  }
}
