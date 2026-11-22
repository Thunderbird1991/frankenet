import { ASSETS } from '../assets';
import { UI_CONFIG } from '../config';
import { shouldPlayTitleVideo, titleBackdropMode, type TitleBackdropMode } from '../titleBackdropPlan';

/**
 * The title backdrop: the looping storm video (muted, autoplay, loop, playsinline) with the poster
 * behind it. The poster alone shows when reduce flashing is on or the video fails. The video is
 * paused whenever the title is hidden and released on dispose. The decision logic is in titleBackdropPlan.ts.
 */
export class TitleBackdrop {
  readonly element: HTMLDivElement;
  private readonly video: HTMLVideoElement;
  private readonly posterWrap: HTMLDivElement;
  private reduceFlashing: boolean;
  private videoFailed = false;
  private titleVisible = true;
  private disposed = false;
  private readonly removers: Array<() => void> = [];

  constructor(
    private readonly doc: Document,
    reduceFlashing: boolean,
  ) {
    this.reduceFlashing = reduceFlashing;

    const root = doc.createElement('div');
    root.className = 'fn-backdrop fn-title-backdrop';

    // Poster layer: also the picture shown when the video cannot play. A slow stepped 2% zoom.
    const posterWrap = doc.createElement('div');
    posterWrap.className = 'fn-backdrop fn-zoom fn-title-poster';
    const z = UI_CONFIG.titleZoom;
    posterWrap.style.setProperty('--fn-zoom-from', String(z.from));
    posterWrap.style.setProperty('--fn-zoom-to', String(z.to));
    posterWrap.style.setProperty('--fn-zoom-seconds', `${z.seconds}s`);
    posterWrap.style.setProperty('--fn-zoom-steps', String(Math.round(z.seconds * 12))); // 12 FPS steps
    const img = doc.createElement('img');
    img.alt = ''; // decorative
    img.decoding = 'async';
    img.draggable = false;
    img.src = ASSETS.video.titlePoster;
    this.listen(img, 'error', () => posterWrap.classList.add('is-missing'));
    posterWrap.appendChild(img);
    this.posterWrap = posterWrap;

    const video = doc.createElement('video');
    video.className = 'fn-title-video';
    video.muted = true;
    video.defaultMuted = true;
    video.autoplay = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.preload = 'auto';
    video.poster = ASSETS.video.titlePoster;
    video.setAttribute('aria-hidden', 'true');
    const webm = doc.createElement('source');
    webm.src = ASSETS.video.titleStorm.webm;
    webm.type = 'video/webm';
    const mp4 = doc.createElement('source');
    mp4.src = ASSETS.video.titleStorm.mp4;
    mp4.type = 'video/mp4';
    video.append(webm, mp4);
    this.video = video;
    // `error` on a <source> does not bubble. The webm failing is not a failure yet, the mp4 is tried next.
    this.listen(
      video,
      'error',
      (e) => {
        if (e.target === video || e.target === video.lastElementChild) this.fail();
      },
      true,
    );

    root.append(posterWrap, video);
    this.element = root;

    // A hidden tab pauses the storm.
    this.listen(doc, 'visibilitychange', () => this.setVisible(doc.visibilityState !== 'hidden'));
    this.apply();
  }

  get mode(): TitleBackdropMode {
    return titleBackdropMode({ reduceFlashing: this.reduceFlashing, videoFailed: this.videoFailed });
  }

  setReduceFlashing(value: boolean): void {
    if (value === this.reduceFlashing) return;
    this.reduceFlashing = value;
    this.apply();
  }

  /** False pauses the video (title hidden). */
  setVisible(visible: boolean): void {
    if (visible === this.titleVisible) return;
    this.titleVisible = visible;
    this.apply();
  }

  dispose(): void {
    this.disposed = true;
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.video.pause();
    this.video.querySelectorAll('source').forEach((s) => s.remove());
    this.video.removeAttribute('src');
    this.video.load(); // releases the decoder
    this.element.remove();
  }

  private fail(): void {
    if (this.videoFailed) return;
    this.videoFailed = true;
    this.apply();
  }

  private apply(): void {
    if (this.disposed) return;
    const mode = this.mode;
    this.element.dataset['mode'] = mode;
    this.video.hidden = mode === 'poster';
    if (shouldPlayTitleVideo({ mode, titleVisible: this.titleVisible })) {
      const p = this.video.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: unknown) => {
          // A pause() right after play() rejects with AbortError. That is not a failure.
          if (!(err instanceof Error && err.name === 'AbortError')) this.fail();
        });
      }
    } else {
      this.video.pause();
    }
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void, capture = false): void {
    target.addEventListener(type, fn, capture);
    this.removers.push(() => target.removeEventListener(type, fn, capture));
  }
}
