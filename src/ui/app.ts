import { FLOORS } from '../floors';
import type { InspectPort } from '../possessed/deps';
import { createFinale } from '../floors/finale';
import type { FinaleDeps } from '../floors/finale/deps';
import { createFinaleSession } from '../floors/finale/session';
import { createFloor1 } from '../floors/floor1';
import type { Floor1Deps } from '../floors/floor1/deps';
import { createFloor2 } from '../floors/floor2';
import type { Floor2Deps } from '../floors/floor2/deps';
import { createPrologue } from '../floors/prologue';
import type { PrologueDeps } from '../floors/prologue/deps';
import type { FloorId } from '../floors/types';
import type { FloorModule } from '../engine/floorContext';
import { SensitivityStore } from '../engine/sensitivity';
import { safeLocalStorage } from '../engine/storage';
import { PreloadCounter, bootAssetList, preloadAssets, probePlate } from './assets';
import { hasSeenReveal, skipBootScreen } from './bootPlan';
import { BootScreen } from './screens/bootScreen';
import { setPlateImage } from './clayButton';
import { ClaySmear } from './claySmear';
import { DataModeMonitor, defaultProbe } from './dataMode';
import { buildFinaleDeps } from './finaleDeps';
import { buildFloor1Deps, floor1Prefetch } from './floor1Deps';
import { buildFloor2Deps } from './floor2Deps';
import { buildPrologueDeps } from './prologueDeps';
import { AppFlow, type Ports } from './flow';
import { EngineGameHost, type GameHost } from './gameHost';
import { initialState, parsePossessedParam, parseTourParam, type ScreenId, type ScreenState } from './screenState';
import { SettingsStore } from './settings';
import { LOADING } from './strings';
import { applyTheme } from './theme';
import { FarewellScreen } from './screens/farewellScreen';
import { GameOverlay } from './screens/gameOverlay';
import { LoadingScreen, type UiScreen } from './screens/loadingScreen';
import { buildInspectPort } from './possessedDeps';
import { PossessedScreen } from './possessed/possessedScreen';
import { SettingsPanel } from './screens/settingsPanel';
import { TitleScreen } from './screens/titleScreen';
import type { SubtitleBar } from './subtitleBar';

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
  readonly smear: ClaySmear;
  readonly monitor: DataModeMonitor;
  readonly host: GameHost;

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
  private readonly finaleSession = createFinaleSession();
  private finaleDepsCache: FinaleDeps | null = null;
  private prologueDepsCache: PrologueDeps | null = null;
  private floor1DepsCache: Floor1Deps | null = null;
  private floor2DepsCache: Floor2Deps | null = null;
  private inspectPortCache: InspectPort | null = null;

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
    const applyFlashing = (): void => {
      html.classList.toggle('fn-reduce-flashing', this.settings.get().reduceFlashing);
    };
    applyFlashing();
    this.offs.push(this.settings.subscribe(applyFlashing));

    this.smear = new ClaySmear(this.doc);
    this.monitor = new DataModeMonitor(defaultProbe());
    this.host =
      opts.host ??
      new EngineGameHost({
        canvas: opts.canvas,
        sensitivity: this.sensitivity,
        fader: this.smear,
        floors: {
          ...(opts.floors ?? FLOORS),
          ...(opts.floors?.prologue ? {} : { prologue: () => createPrologue(this.prologueDeps()) }),
          ...(opts.floors?.floor1 ? {} : { floor1: () => createFloor1(this.floor1Deps()) }),
          ...(opts.floors?.floor2 ? {} : { floor2: () => createFloor2(this.floor2Deps()) }),
          ...(opts.floors?.finale ? {} : { finale: () => createFinale(this.finaleDeps()) }),
        },
      });

    const ports: Ports = {
      showScreen: (id, state) => this.show(id, state),
      smear: { cover: () => this.smear.cover(), reveal: () => this.smear.reveal() },
      game: {
        start: (o) => this.host.start(o),
        returnToTitle: () => {
          this.host.returnToTitle();
          this.finaleSession.reset(); // a new run starts clean; `lastBundledCause` is kept by reset()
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

  /** The Possessed Mode port over the data-layer adapters, built on first use. */
  private inspectPort(): InspectPort {
    this.inspectPortCache ??= buildInspectPort();
    return this.inspectPortCache;
  }

  /** The Prologue ports, built on first use and shared by every mount of the Prologue. */
  private prologueDeps(): PrologueDeps {
    this.prologueDepsCache ??= buildPrologueDeps({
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
  private floor1Deps(): Floor1Deps {
    this.floor1DepsCache ??= buildFloor1Deps({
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
  private floor2Deps(): Floor2Deps {
    this.floor2DepsCache ??= buildFloor2Deps({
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
  private finaleDeps(): FinaleDeps {
    this.finaleDepsCache ??= buildFinaleDeps({
      doc: this.doc,
      session: this.finaleSession,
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
        { settings: this.settings, sensitivity: this.sensitivity, onClose: () => this.flow.dispatch({ type: 'close-settings' }) },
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
        break;
      case 'possessed':
        screen = new PossessedScreen(
          {
            inspect: this.inspectPort(),
            onBack: () => void this.flow.back(),
            initialQuery: state.possessedQuery,
            location: this.win.location,
          },
          this.doc,
        );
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
