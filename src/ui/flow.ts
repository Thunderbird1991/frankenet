import { UI_CONFIG } from './config';
import { initialState, reduce, type Action, type ScreenId, type ScreenState } from './screenState';
import { ERRORS } from './strings';

export type StartResult = { ok: true } | { ok: false; reason: string };

/** Everything the flow needs from the outside. Fakes in tests, the DOM and the engine in the app. */
export interface Ports {
  /** Swaps the DOM for `id`, or hides the UI screens for 'game'. */
  showScreen(id: ScreenId, state: ScreenState): void;
  smear: { cover(): Promise<void>; reveal(): Promise<void> };
  game: {
    start(opts: { judgeTour: boolean }): Promise<StartResult>;
    /** Parks the game behind the title screen. */
    returnToTitle(): void;
  };
  wait(seconds: number): Promise<void>;
}

type Listener = (s: ScreenState) => void;

/** Runs the screen sequences in order. Never touches the DOM. */
export class AppFlow {
  private current: ScreenState;
  private readonly listeners = new Set<Listener>();

  constructor(
    private readonly ports: Ports,
    initial: ScreenState = initialState(),
  ) {
    this.current = initial;
  }

  get state(): ScreenState {
    return this.current;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Direct actions: tour toggle, settings. The reducer decides whether they apply. */
  dispatch(a: Action): void {
    const next = reduce(this.current, a);
    if (next === this.current) return;
    this.current = next;
    for (const fn of [...this.listeners]) fn(next);
  }

  /** Shows the boot screen, waits for `preload`, then shows the title. No smear: the page has just opened. */
  async boot(preload: () => Promise<void>): Promise<void> {
    this.dispatch({ type: 'set-busy', busy: true });
    try {
      this.ports.showScreen('boot', this.current);
      try {
        await preload();
      } catch {
        // The title still opens. Failed assets have their own fallbacks.
      }
      this.dispatch({ type: 'boot-done' });
      this.ports.showScreen(this.current.screen, this.current);
    } finally {
      this.dispatch({ type: 'set-busy', busy: false });
    }
  }

  /** START EXORCISM: cover, loading screen, start the game, reveal the game or the title. */
  async startExorcism(): Promise<void> {
    if (!this.begin({ type: 'start' })) return;
    try {
      await this.ports.smear.cover();
      this.ports.showScreen('loading-game', this.current);

      let result: StartResult;
      try {
        result = await this.ports.game.start({ judgeTour: this.current.judgeTour });
      } catch {
        result = { ok: false, reason: ERRORS.startFailed };
      }

      if (result.ok) {
        this.dispatch({ type: 'game-ready' });
        this.ports.showScreen('game', this.current);
      } else {
        this.dispatch({ type: 'game-failed', reason: result.reason });
        this.ports.showScreen('title', this.current);
      }
      await this.ports.smear.reveal();
    } catch {
      // A port failed. Never leave the player on the loading screen.
      this.dispatch({ type: 'game-failed', reason: ERRORS.startFailed });
    } finally {
      this.end();
    }
  }

  /** IS YOUR NETWORK POSSESSED?: wipe to the placeholder screen. */
  openPossessed(): Promise<void> {
    return this.simple({ type: 'open-possessed' }, 'possessed-placeholder');
  }

  /** From the game: cover, park the game, show the title, reveal. */
  async returnToTitle(): Promise<void> {
    if (!this.begin({ type: 'return-to-title' })) return;
    try {
      await this.ports.smear.cover();
      this.ports.game.returnToTitle();
      this.ports.showScreen('title', this.current);
      await this.ports.smear.reveal();
    } catch {
      // Stay on the screen the state names.
    } finally {
      this.end();
    }
  }

  /** From the game: cover, park the game, show the placeholder, reveal. */
  async openPossessedFromGame(): Promise<void> {
    if (!this.begin({ type: 'open-possessed' })) return;
    try {
      await this.ports.smear.cover();
      this.ports.game.returnToTitle();
      this.ports.showScreen('possessed-placeholder', this.current);
      await this.ports.smear.reveal();
    } catch {
      // Stay on the screen the state names.
    } finally {
      this.end();
    }
  }

  /** BACK: wipe to the title. */
  back(): Promise<void> {
    return this.simple({ type: 'back' }, 'title');
  }

  /** QUIT: farewell text on black, hold, then back to the title. */
  async quit(): Promise<void> {
    if (!this.begin({ type: 'quit' })) return;
    try {
      await this.ports.smear.cover();
      this.ports.showScreen('farewell', this.current);
      await this.ports.smear.reveal();
      await this.ports.wait(UI_CONFIG.quit.holdSeconds);
      this.dispatch({ type: 'farewell-done' });
      await this.ports.smear.cover();
      this.ports.showScreen('title', this.current);
      await this.ports.smear.reveal();
    } catch {
      this.dispatch({ type: 'farewell-done' });
    } finally {
      this.end();
    }
  }

  private async simple(a: Action, target: ScreenId): Promise<void> {
    if (!this.begin(a)) return;
    try {
      await this.ports.smear.cover();
      this.ports.showScreen(target, this.current);
      await this.ports.smear.reveal();
    } catch {
      // Stay on the screen the state names.
    } finally {
      this.end();
    }
  }

  /** Applies a user action and marks the flow busy. False when the action is not allowed now. */
  private begin(a: Action): boolean {
    const next = reduce(this.current, a);
    if (next === this.current) return false;
    this.current = next;
    this.dispatch({ type: 'set-busy', busy: true }); // notifies with the new screen and busy together
    return true;
  }

  private end(): void {
    this.dispatch({ type: 'set-busy', busy: false });
  }
}
