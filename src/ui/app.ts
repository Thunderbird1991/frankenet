import type { InspectPort } from '../possessed/deps';
import type { FinaleDeps } from '../floors/finale/deps';
import type { FinaleSession } from '../floors/finale/session';
import type { Floor1Deps } from '../floors/floor1/deps';
import type { Floor2Deps } from '../floors/floor2/deps';
import type { PrologueDeps } from '../floors/prologue/deps';
import type { FloorId } from '../floors/types';
import type { FloorModule } from '../engine/floorContext';
import { getAudio, playSfx, preloadSounds, setAmbience, unlockOnFirstGesture } from '../audio';
import { BrightnessStore } from '../engine/brightness';
import { SensitivityStore } from '../engine/sensitivity';
import { safeLocalStorage } from '../engine/storage';
import { PreloadCounter, bootAssetList, preloadAssets, probePlate } from './assets';
import { hasSeenReveal, skipBootScreen } from './bootPlan';
import { BootScreen } from './screens/bootScreen';
import { setPlateImage } from './clayButton';
import { ClaySmear } from './claySmear';
import { DataModeMonitor, defaultProbe } from './dataMode';
import { AppFlow, type Ports } from './flow';
import { EngineGameHost, type GameHost } from './gameHost';
import { initialState, parsePossessedParam, parseTourParam, type ScreenId, type ScreenState } from './screenState';
import { SettingsStore } from './settings';
import { LOADING } from './strings';
import { applyTheme } from './theme';
import { FarewellScreen } from './screens/farewellScreen';
import { GameOverlay } from './screens/gameOverlay';
import { LoadingScreen, type UiScreen } from './screens/loadingScreen';
import { SettingsPanel } from './screens/settingsPanel';
import { TitleScreen } from './screens/titleScreen';
import type { SubtitleBar } from './subtitleBar';
import type { buildFinaleDeps } from './finaleDeps';
import type { buildFloor1Deps } from './floor1Deps';
import type { buildFloor2Deps } from './floor2Deps';
import type { buildPrologueDeps } from './prologueDeps';
import type { PossessedScreen } from './possessed/possessedScreen';

interface PossessedModules {
  Screen: typeof PossessedScreen;
  port: InspectPort;
}

/** Floors in play order. The App loads each floor's chunk before the engine mounts it. */
const FLOOR_IDS: readonly FloorId[] = ['prologue', 'floor1', 'floor2', 'finale'];

export interface AppOptions {
  canvas: HTMLCanvasElement;
  floors?: Partial<Record<FloorId, () => FloorModule>>;
  doc?: Document;
  win?: Window;
  /** Replaceable in tests and by the intro cutscene spec. */
  host?: GameHost;
}

/**
 * The app shell. Builds the UI root, the stores, the flow and the screens. All logic lives in
 * the pure modules: this class only turns flow state into DOM and wires the engine in.
 */
export class App {
  readonly flow: AppFlow;
  readonly settings: SettingsStore;
  readonly sensitivity: SensitivityStore;
  /** The one Brightness store, shared with the Engine (exposure) and the settings panel (slider). */
  readonly brightness: BrightnessStore;
  readonly smear: ClaySmear;
  readonly monitor: DataModeMonitor;
  readonly host: GameHost;
  /** The page's AudioManager. Its settings sit next to the Brightness slider. */
  private readonly audio: ReturnType<typeof getAudio>;

  private readonly doc: Document;
  private readonly win: Window;
  private readonly root: HTMLElement;
  private screen: UiScreen | null = null;
  private screenId: ScreenId | null = null;
  private overlay: GameOverlay | null = null;
  private panel: SettingsPanel | null = null;
  private lockOff: (() => void) | null = null;
  private bootScreen: LoadingScreen | null = null;
  /** The black boot screen with the reveal video. Null with ?tour=1, which shows the plain loading screen. */
  private bootView: BootScreen | null = null;
  private storage: ReturnType<typeof safeLocalStorage> = null;
  private readonly offs: Array<() => void> = [];
  /** One session for the whole run: it survives a retry (the floor is remounted) and is reset on the way to the title. */
  private finaleSession: FinaleSession | null = null;
  private finaleDepsCache: FinaleDeps | null = null;
  private prologueDepsCache: PrologueDeps | null = null;
  private floor1DepsCache: Floor1Deps | null = null;
  private floor2DepsCache: Floor2Deps | null = null;
  /** Floor factories whose chunks have loaded. Filled by `loadFloor`. */
  private readonly floorReady = new Map<FloorId, () => FloorModule>();
  private readonly floorLoading = new Map<FloorId, Promise<void>>();
  private readonly floorOverrides: Partial<Record<FloorId, () => FloorModule>>;
  /** The Possessed screen class and its port, once the Possessed chunk has loaded. */
  private possessed: PossessedModules | null = null;
  private possessedLoading: Promise<void> | null = null;

  constructor(opts: AppOptions) {
    this.doc = opts.doc ?? document;
    this.win = opts.win ?? window;

    const existing = this.doc.getElementById('ui-root');
    this.root = existing ?? this.doc.createElement('div');
    this.root.id = 'ui-root';
    this.root.classList.add('fn-ui');
    if (!existing) this.doc.body.appendChild(this.root);

    const html = this.doc.documentElement;
    html.lang = 'en';
    applyTheme(html);

    const storage = safeLocalStorage();
    this.storage = storage;
    const reduced = typeof this.win.matchMedia === 'function' && this.win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.settings = new SettingsStore(storage, reduced);
    this.sensitivity = new SensitivityStore(storage); // the one store, shared with the Engine
    this.brightness = new BrightnessStore(storage);
    const applyFlashing = (): void => {
      html.classList.toggle('fn-reduce-flashing', this.settings.get().reduceFlashing);
    };
    applyFlashing();
    this.offs.push(this.settings.subscribe(applyFlashing));

    // Audio: nothing plays before the first click. Every button press plays ui-click.
    this.audio = getAudio();
    this.offs.push(unlockOnFirstGesture(this.doc));
    const onButtonClick = (e: Event): void => {
      const button = (e.target as Element | null)?.closest?.('button');
      if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
      playSfx('ui-click');
    };
    this.doc.addEventListener('click', onButtonClick, true);
    this.offs.push(() => this.doc.removeEventListener('click', onButtonClick, true));

    this.smear = new ClaySmear(this.doc);
    this.monitor = new DataModeMonitor(defaultProbe());
    this.floorOverrides = opts.floors ?? {};
    // Every floor has a factory from the start. It works once the chunk of that floor has loaded (`prepareFloor`).
    const floors: Partial<Record<FloorId, () => FloorModule>> = {};
    for (const id of FLOOR_IDS) {
      floors[id] =
        this.floorOverrides[id] ??
        ((): FloorModule => {
          const make = this.floorReady.get(id);
          if (!make) throw new Error(`floor not loaded: ${id}`);
          return make();
        });
    }
    this.host =
      opts.host ??
      new EngineGameHost({
        canvas: opts.canvas,
        sensitivity: this.sensitivity,
        brightness: this.brightness,
        // The clay wipe between floors, with its whoosh.
        fader: {
          fadeOut: (seconds) => {
            playSfx('transition-whoosh');
            return this.smear.fadeOut(seconds);
          },
          fadeIn: (seconds) => this.smear.fadeIn(seconds),
        },
        floors,
        prepareFloor: (id) => this.prepareFloor(id),
      });

    const ports: Ports = {
      showScreen: (id, state) => this.show(id, state),
      smear: { cover: () => this.smear.cover(), reveal: () => this.smear.reveal() },
      game: {
        start: (o) => this.host.start(o),
        returnToTitle: () => {
          this.host.returnToTitle();
          this.finaleSession?.reset(); // a new run starts clean; `lastBundledCause` is kept by reset()
        },
      },
      wait: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
    };
    this.flow = new AppFlow(
      ports,
      initialState({
        judgeTour: parseTourParam(this.win.location.search),
        possessedQuery: parsePossessedParam(this.win.location.search),
      }),
    );
    this.offs.push(this.flow.subscribe((s) => this.onState(s)));
  }

  get state(): ScreenState {
    return this.flow.state;
  }

  /** The subtitle bar of the running game, for the Doctor's lines. Null outside the game. */
  get subtitles(): SubtitleBar | null {
    return this.overlay?.subtitles ?? null;
  }

  /** Shows the loading screen, preloads the assets, then shows the title. */
  async boot(): Promise<void> {
    const list = bootAssetList(this.win.innerWidth);
    const counter = new PreloadCounter(list);
    let covered = false;
    void preloadSounds('title'); // the title loop and ui-click only. Each floor loads its own sounds with its chunk.
    await this.flow.boot(async () => {
      this.bootScreen?.setProgress(counter.settled, counter.total);
      const plate = probePlate().then(setPlateImage); // optional art, never counted
      await preloadAssets(list, counter, undefined, () => this.bootScreen?.setProgress(counter.settled, counter.total));
      await plate;
      const boot = this.bootView;
      if (boot) {
        // Wait for "Click to enter" (the click also unlocks audio), then the clay smear to the title.
        boot.setAssetsDone();
        await boot.whenEntered();
        covered = true;
        await this.smear.cover();
      }
    });
    if (covered) await this.smear.reveal();
  }

  dispose(): void {
    this.monitor.stop();
    this.panel?.dispose();
    this.dropScreen();
    this.overlay?.dispose();
    this.lockOff?.();
    this.smear.dispose();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }

  /**
   * Loads the chunks of floor `id` (once) before the engine mounts it, then starts loading the next floor in the
   * background so the following transition does not wait. A failed load is forgotten, so the next try starts again.
   */
  private async prepareFloor(id: FloorId): Promise<void> {
    await this.loadFloor(id);
    const next = FLOOR_IDS[FLOOR_IDS.indexOf(id) + 1];
    if (next) void this.loadFloor(next).catch(() => undefined);
  }

  private loadFloor(id: FloorId): Promise<void> {
    if (this.floorOverrides[id] || this.floorReady.has(id)) return Promise.resolve();
    let p = this.floorLoading.get(id);
    if (!p) {
      p = this.importFloor(id).finally(() => this.floorLoading.delete(id));
      this.floorLoading.set(id, p);
    }
    return p;
  }

  private async importFloor(id: FloorId): Promise<void> {
    void preloadSounds(id); // this floor's sounds load next to its code chunk. A missing file is skipped.
    switch (id) {
      case 'prologue': {
        const [floor, deps, f1] = await Promise.all([import('../floors/prologue'), import('./prologueDeps'), import('./floor1Deps')]);
        this.floorReady.set(id, () => floor.createPrologue(this.prologueDeps(deps.buildPrologueDeps, f1.floor1Prefetch)));
        return;
      }
      case 'floor1': {
        const [floor, deps] = await Promise.all([import('../floors/floor1'), import('./floor1Deps')]);
        this.floorReady.set(id, () => floor.createFloor1(this.floor1Deps(deps.buildFloor1Deps)));
        return;
      }
      case 'floor2': {
        const [floor, deps] = await Promise.all([import('../floors/floor2'), import('./floor2Deps')]);
        this.floorReady.set(id, () => floor.createFloor2(this.floor2Deps(deps.buildFloor2Deps)));
        return;
      }
      case 'finale': {
        const [floor, deps, session] = await Promise.all([
          import('../floors/finale'),
          import('./finaleDeps'),
          import('../floors/finale/session'),
        ]);
        this.finaleSession ??= session.createFinaleSession();
        this.floorReady.set(id, () => floor.createFinale(this.finaleDeps(deps.buildFinaleDeps)));
        return;
      }
    }
  }

  /** Loads the Possessed chunk once. */
  private loadPossessed(): Promise<void> {
    if (this.possessed) return Promise.resolve();
    this.possessedLoading ??= Promise.all([import('./possessed/possessedScreen'), import('./possessedDeps')])
      .then(([screen, deps]) => {
        this.possessed = { Screen: screen.PossessedScreen, port: deps.buildInspectPort() };
      })
      .finally(() => {
        this.possessedLoading = null;
      });
    return this.possessedLoading;
  }

  private makePossessed(state: ScreenState): UiScreen {
    const p = this.possessed as PossessedModules;
    return new p.Screen(
      {
        inspect: p.port,
        onBack: () => void this.flow.back(),
        initialQuery: state.possessedQuery,
        location: this.win.location,
      },
      this.doc,
    );
  }

  /** Shows the loading screen while the Possessed chunk loads, then swaps in the real screen. */
  private swapInPossessed(): void {
    void this.loadPossessed().then(
      () => {
        if (this.screenId !== 'possessed') return; // the player went elsewhere meanwhile
        this.dropScreen();
        this.mount(this.makePossessed(this.flow.state));
      },
      () => void this.flow.back(),
    );
  }

  private mount(screen: UiScreen): void {
    this.screen = screen;
    this.root.appendChild(screen.element);
    screen.activate();
  }

  /** The Prologue ports, built on first use and shared by every mount of the Prologue. */
  private prologueDeps(build: typeof buildPrologueDeps, floor1Prefetch: () => void): PrologueDeps {
    this.prologueDepsCache ??= build({
      doc: this.doc,
      host: () => this.host,
      settings: () => this.settings.get(),
      overlay: () => this.overlay?.element ?? null,
      subtitles: () => this.subtitles,
      prefersReducedMotion: () =>
        typeof this.win.matchMedia === 'function' && this.win.matchMedia('(prefers-reduced-motion: reduce)').matches,
      floor1Prefetch,
    });
    return this.prologueDepsCache;
  }

  /** The Floor 1 ports, built on first use and shared by every mount of Floor 1. */
  private floor1Deps(build: typeof buildFloor1Deps): Floor1Deps {
    this.floor1DepsCache ??= build({
      doc: this.doc,
      host: () => this.host,
      settings: () => this.settings.get(),
      overlay: () => this.overlay?.element ?? null,
      subtitles: () => this.subtitles,
      prefersReducedMotion: () =>
        typeof this.win.matchMedia === 'function' && this.win.matchMedia('(prefers-reduced-motion: reduce)').matches,
      navigation: { returnToTitle: () => void this.flow.returnToTitle() },
    });
    return this.floor1DepsCache;
  }

  /** The Floor 2 ports, built on first use and shared by every mount of Floor 2. */
  private floor2Deps(build: typeof buildFloor2Deps): Floor2Deps {
    this.floor2DepsCache ??= build({
      doc: this.doc,
      host: () => this.host,
      settings: () => this.settings.get(),
      overlay: () => this.overlay?.element ?? null,
      subtitles: () => this.subtitles,
      prefersReducedMotion: () =>
        typeof this.win.matchMedia === 'function' && this.win.matchMedia('(prefers-reduced-motion: reduce)').matches,
      navigation: { returnToTitle: () => void this.flow.returnToTitle() },
    });
    return this.floor2DepsCache;
  }

  /** The Finale ports, built on first use and shared by every mount of the Finale (a retry remounts it). */
  private finaleDeps(build: typeof buildFinaleDeps): FinaleDeps {
    const session = this.finaleSession;
    if (!session) throw new Error('finale session not loaded');
    this.finaleDepsCache ??= build({
      doc: this.doc,
      session,
      host: () => this.host,
      settings: () => this.settings.get(),
      overlay: () => this.overlay?.element ?? null,
      subtitles: () => this.subtitles,
      prefersReducedMotion: () =>
        typeof this.win.matchMedia === 'function' && this.win.matchMedia('(prefers-reduced-motion: reduce)').matches,
      navigation: {
        returnToTitle: () => void this.flow.returnToTitle(),
        openPossessed: () => void this.flow.openPossessedFromGame(),
      },
    });
    return this.finaleDepsCache;
  }

  private onState(s: ScreenState): void {
    if (this.screenId === 'title' && this.screen instanceof TitleScreen) this.screen.update(s);
    this.syncSettings(s);
  }

  private syncSettings(s: ScreenState): void {
    if (s.settingsOpen && !this.panel) {
      const opener = this.doc.activeElement as HTMLElement | null;
      this.panel = new SettingsPanel(
        { settings: this.settings, sensitivity: this.sensitivity, brightness: this.brightness, audio: this.audio.settings, onClose: () => this.flow.dispatch({ type: 'close-settings' }) },
        this.doc,
      );
      this.root.appendChild(this.panel.element);
      this.panel.activate(opener);
    } else if (!s.settingsOpen && this.panel) {
      this.panel.dispose();
      this.panel = null;
    }
  }

  /** Swaps the DOM for screen `id`. The `game` state shows no screen, only the overlay. */
  private show(id: ScreenId, state: ScreenState): void {
    if (this.screenId === 'title' && id !== 'title') this.monitor.stop();
    this.dropScreen();
    this.screenId = id;
    // The title loop plays on the boot, title and intro screens. In the game, the floor sets its own loop.
    if (id !== 'game') setAmbience('title');

    if (id === 'game') {
      this.mountOverlay();
      return;
    }
    this.dropOverlay();

    let screen: UiScreen;
    switch (id) {
      case 'boot': {
        if (skipBootScreen(this.win.location.search)) {
          // ?tour=1: no boot screen, no reveal, no "Click to enter". The plain loading screen shows while assets load.
          const s = new LoadingScreen(this.doc, LOADING.boot(0, bootAssetList(this.win.innerWidth).length));
          this.bootScreen = s;
          screen = s;
        } else {
          const coarse = typeof this.win.matchMedia === 'function' && this.win.matchMedia('(pointer: coarse)').matches;
          const b = new BootScreen(
            { storage: this.storage, touch: coarse, reduceFlashing: this.settings.get().reduceFlashing },
            this.doc,
            hasSeenReveal(this.storage),
          );
          this.bootView = b;
          screen = b;
        }
        break;
      }
      case 'loading-game':
        screen = new LoadingScreen(this.doc, LOADING.game);
        break;
      case 'title':
        screen = new TitleScreen(
          {
            onStart: () => void this.flow.startExorcism(),
            onPossessed: () => void this.flow.openPossessed(),
            onQuit: () => void this.flow.quit(),
            onToggleTour: () => this.flow.dispatch({ type: 'toggle-tour' }),
            onSettings: () => this.flow.dispatch({ type: 'open-settings' }),
          },
          this.monitor,
          state,
          this.doc,
          this.settings,
        );
        this.monitor.start();
        // The title is up: load the first floor and Possessed mode in the background, so START and POSSESSED are quick.
        void this.loadFloor('prologue').catch(() => undefined);
        void this.loadPossessed().catch(() => undefined);
        break;
      case 'possessed':
        if (this.possessed) screen = this.makePossessed(state);
        else {
          // The chunk is still loading (the title prefetches it, but the player may be faster).
          screen = new LoadingScreen(this.doc, LOADING.game);
          this.swapInPossessed();
        }
        break;
      case 'farewell':
        screen = new FarewellScreen(this.doc);
        break;
    }
    this.screen = screen;
    this.root.appendChild(screen.element);
    screen.activate();
  }

  private mountOverlay(): void {
    this.dropOverlay();
    const overlay = new GameOverlay(this.settings, () => this.flow.dispatch({ type: 'open-settings' }), this.doc);
    this.overlay = overlay;
    this.root.appendChild(overlay.element);
    // The SETTINGS button shows only while pointer lock is off. The engine owns pointer lock.
    const controller = this.host.engine?.controller ?? null;
    overlay.setLocked(controller?.isLocked ?? false);
    this.lockOff = controller ? controller.onLockChange((locked) => overlay.setLocked(locked)) : null;
  }

  private dropOverlay(): void {
    this.lockOff?.();
    this.lockOff = null;
    this.overlay?.dispose();
    this.overlay = null;
  }

  private dropScreen(): void {
    this.screen?.dispose();
    this.screen = null;
    this.bootScreen = null;
    this.bootView = null;
  }
}

