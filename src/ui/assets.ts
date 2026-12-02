import { UI_CONFIG } from './config';

/** Asset paths, from public/assets/ASSETS.md. Hover, pressed and disabled are CSS only: one image per button. */
export const ASSETS = Object.freeze({
  buttons: {
    start: '/assets/ui/btn-start.webp',
    possessed: '/assets/ui/btn-possessed.webp',
    quit: '/assets/ui/btn-quit.webp',
  },
  logo: '/assets/ui/sign-frankenet.webp',
  judgeTourSign: '/assets/ui/sign-judge-tour.webp',
  badges: {
    live: '/assets/ui/badge-live.webp',
    cached: '/assets/ui/badge-cached.webp',
    ghost: '/assets/ui/badge-ghost.webp',
  },
  /** Optional. Not in the repo yet. When it loads, plate buttons use it as a border-image, otherwise CSS draws the plate. */
  plate: '/assets/ui/btn-plate-blank.png',
  cursor: '/assets/ui/cursor-hand.png',
  video: {
    bootReveal: { webm: '/assets/bg/boot-reveal.webm', mp4: '/assets/bg/boot-reveal.mp4' },
    /** Optional. Looped after the reveal while loading, only when the file exists. */
    bootHeartbeat: { webm: '/assets/bg/boot-heartbeat.webm', mp4: '/assets/bg/boot-heartbeat.mp4' },
    titleStorm: { webm: '/assets/bg/title-storm-loop.webm', mp4: '/assets/bg/title-storm-loop.mp4' },
    titlePoster: '/assets/bg/title-storm-poster.jpg',
  },
  backdrops: {
    title: { narrow: '/assets/bg/title-mansion-1280.jpg', wide: '/assets/bg/title-mansion-1920.jpg' },
    loading: { narrow: '/assets/bg/loading-mansion-1280.jpg', wide: '/assets/bg/loading-mansion-1920.jpg' },
  },
  /**
   * Art for overlays, the good ending and the Tarot cards. All WebP, under 300 KB. None of these are in the boot list:
   * the browser fetches each one only when the overlay that shows it is first drawn.
   */
  art: {
    endingDawn: '/assets/bg/ending-dawn-mansion.webp',
    autopsy: '/assets/bg/autopsy-clipboard.webp',
    grimoire: '/assets/bg/grimoire-pages.webp',
    scroll: '/assets/bg/scroll-parchment.webp',
    tarot: {
      'power-cut': '/assets/sprites/tarot-power-cut.webp',
      firewall: '/assets/sprites/tarot-firewall.webp',
      'broken-route': '/assets/sprites/tarot-broken-route.webp',
    },
  },
} as const);

export type BackdropName = keyof typeof ASSETS.backdrops;

/** The 1280 file below the breakpoint, the 1920 file otherwise. NaN and Infinity give the 1920 file. */
export function pickBackdrop(widthPx: number, name: BackdropName): string {
  const b = ASSETS.backdrops[name];
  return Number.isFinite(widthPx) && widthPx < UI_CONFIG.breakpointPx ? b.narrow : b.wide;
}

/** Both files and the media query for a `<picture>`, so the browser downloads one file. */
export function backdropSources(name: BackdropName): { narrow: string; wide: string; narrowMedia: string } {
  const b = ASSETS.backdrops[name];
  return { narrow: b.narrow, wide: b.wide, narrowMedia: `(max-width: ${UI_CONFIG.breakpointPx - 1}px)` };
}

/** An asset path as a CSS `url()` value. */
export function cssUrl(path: string): string {
  return `url(${path})`;
}

/** CSS `cursor` value for the hand cursor, with the fingertip hotspot. */
export function cursorCss(): string {
  const { hotspotX, hotspotY } = UI_CONFIG.cursor;
  return `url(${ASSETS.cursor}) ${hotspotX} ${hotspotY}, auto`;
}

/** The files to preload at boot, loading backdrop first. */
export function bootAssetList(widthPx: number): string[] {
  return [
    ASSETS.video.titlePoster,
    pickBackdrop(widthPx, 'loading'),
    ASSETS.logo,
    ...Object.values(ASSETS.buttons),
    ASSETS.judgeTourSign,
    ...Object.values(ASSETS.badges),
    ASSETS.cursor,
  ];
}

/** Counts settled assets. A failed asset counts as settled. Each id counts once. */
export class PreloadCounter {
  private readonly ids: ReadonlySet<string>;
  private readonly settledIds = new Set<string>();
  private readonly failedIds: string[] = [];

  constructor(ids: readonly string[]) {
    this.ids = new Set(ids);
  }

  settle(id: string, ok: boolean): void {
    if (!this.ids.has(id) || this.settledIds.has(id)) return;
    this.settledIds.add(id);
    if (!ok) this.failedIds.push(id);
  }

  get total(): number {
    return this.ids.size;
  }

  get settled(): number {
    return this.settledIds.size;
  }

  /** 0 to 1. An empty list counts as done. */
  get progress(): number {
    return this.ids.size === 0 ? 1 : this.settledIds.size / this.ids.size;
  }

  get done(): boolean {
    return this.settledIds.size === this.ids.size;
  }

  get failed(): readonly string[] {
    return this.failedIds;
  }
}

/** Loads one image through the browser. Rejects on error. Only called at runtime. */
export function defaultLoadImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = url;
  });
}

/**
 * Preloads `urls`, the first one before the rest. Never rejects: a failure settles the
 * asset, logs one warning naming it, and loading continues.
 */
export async function preloadAssets(
  urls: readonly string[],
  counter: PreloadCounter,
  loadImage: (url: string) => Promise<void> = defaultLoadImage,
  onSettle?: () => void,
): Promise<void> {
  const one = async (url: string): Promise<void> => {
    try {
      await loadImage(url);
      counter.settle(url, true);
    } catch {
      console.warn(`[frankenet] asset not loaded: ${url}`);
      counter.settle(url, false);
    }
    onSettle?.();
  };
  const [first, ...rest] = urls;
  if (first !== undefined) await one(first);
  await Promise.all(rest.map(one));
}

/** Probes the optional plate image once. Resolves to its url, or null when it does not load. */
export async function probePlate(loadImage: (url: string) => Promise<void> = defaultLoadImage): Promise<string | null> {
  try {
    await loadImage(ASSETS.plate);
    return ASSETS.plate;
  } catch {
    return null;
  }
}
