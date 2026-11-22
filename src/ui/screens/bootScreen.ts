import { ASSETS } from '../assets';
import { enterPrompt, holdingFrame, initialBoot, markRevealSeen, promptVisible, reduceBoot, type BootEvent, type BootState } from '../bootPlan';
import type { StorageLike } from '../../engine/sensitivity';
import { TITLE } from '../strings';
import { unlockAudio } from '../uiAudio';
import type { UiScreen } from './loadingScreen';

export interface BootScreenOptions {
  /** localStorage, or null when blocked. Used to remember that the reveal played. */
  storage: StorageLike | null;
  /** True on touch devices: the prompt says "Tap to enter". */
  touch: boolean;
  /** True when the reveal is not played because of the reduce flashing setting. */
  reduceFlashing: boolean;
}

function addSources(doc: Document, video: HTMLVideoElement, files: { webm: string; mp4: string }): void {
  const webm = doc.createElement('source');
  webm.src = files.webm;
  webm.type = 'video/webm';
  const mp4 = doc.createElement('source');
  mp4.src = files.mp4;
  mp4.type = 'video/mp4';
  video.append(webm, mp4);
}

/**
 * The boot screen: pure black, the clay emblem reveal video in the middle, then "Click to enter"
 * once loading is done. The reveal plays once (first visit). Any click or key skips it. The last
 * frame stays on screen while assets load. The state logic lives in bootPlan.ts.
 */
export class BootScreen implements UiScreen {
  readonly element: HTMLElement;
  private state: BootState;
  private readonly video: HTMLVideoElement;
  private heartbeat: HTMLVideoElement | null = null;
  private readonly prompt: HTMLParagraphElement;
  private readonly entered: Promise<void>;
  private resolveEntered: () => void = () => undefined;
  private readonly removers: Array<() => void> = [];
  private disposed = false;

  constructor(
    private readonly opts: BootScreenOptions,
    private readonly doc: Document = document,
    revealSeen: boolean = false,
  ) {
    this.state = initialBoot({ revealSeen: revealSeen || opts.reduceFlashing });
    this.entered = new Promise((resolve) => {
      this.resolveEntered = resolve;
    });

    const el = doc.createElement('section');
    el.className = 'fn-screen fn-boot';
    el.setAttribute('aria-label', TITLE.name);
    el.setAttribute('aria-busy', 'true');

    const video = doc.createElement('video');
    video.className = 'fn-boot-video';
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.preload = 'auto';
    video.setAttribute('aria-hidden', 'true');
    addSources(doc, video, ASSETS.video.bootReveal);
    this.video = video;

    this.prompt = doc.createElement('p');
    this.prompt.className = 'fn-boot-prompt';
    this.prompt.setAttribute('role', 'status');
    this.prompt.textContent = enterPrompt(opts.touch);

    el.append(video, this.prompt);
    this.element = el;

    this.listen(video, 'ended', () => this.dispatch({ type: 'reveal-ended' }, true));
    // A <source> failing fires `error` on the source and does not bubble, so listen in the capture phase.
    // The webm failing is not a failure yet: the mp4 fallback is tried next. Only the last source counts.
    this.listen(
      video,
      'error',
      (e) => {
        if (e.target === video || e.target === video.lastElementChild) this.dispatch({ type: 'reveal-ended' });
      },
      true,
    );
    this.listen(video, 'loadedmetadata', () => {
      if (this.state.revealDone) this.showLastFrame();
    });
    this.listen(el, 'click', () => this.press());
    this.listen(doc, 'keydown', () => this.press());
    this.render();
  }

  /** Starts the reveal (first visit) and probes the optional heartbeat loop. */
  activate(): void {
    if (!this.state.revealDone) {
      const playing = this.video.play();
      if (playing && typeof playing.catch === 'function') {
        // Autoplay blocked or decode failure: no reveal, go straight to the prompt when loaded.
        playing.catch(() => this.dispatch({ type: 'reveal-ended' }));
      }
    } else {
      this.showLastFrame();
    }
    this.probeHeartbeat();
  }

  /** Called when every boot asset has settled. */
  setAssetsDone(): void {
    this.dispatch({ type: 'assets-done' });
  }

  /** Resolves when the player presses "Click to enter". */
  whenEntered(): Promise<void> {
    return this.entered;
  }

  get bootState(): Readonly<BootState> {
    return this.state;
  }

  dispose(): void {
    this.disposed = true;
    for (const r of this.removers) r();
    this.removers.length = 0;
    for (const v of [this.video, this.heartbeat]) {
      if (!v) continue;
      v.pause();
      v.querySelectorAll('source').forEach((s) => s.remove());
      v.removeAttribute('src');
      v.load(); // releases the decoder
    }
    this.element.remove();
  }

  private press(): void {
    unlockAudio(); // inside the user gesture
    const wasRevealing = !this.state.revealDone;
    this.dispatch({ type: 'press' }, wasRevealing);
  }

  private dispatch(e: BootEvent, markSeen = false): void {
    if (this.disposed) return;
    const before = this.state;
    this.state = reduceBoot(before, e);
    if (this.state === before) return;
    if (!before.revealDone && this.state.revealDone) {
      this.video.pause();
      this.showLastFrame();
      if (markSeen) markRevealSeen(this.opts.storage);
    }
    this.render();
    if (!before.entered && this.state.entered) this.resolveEntered();
  }

  /** Holds the last frame of the reveal. Without a known duration the video simply stays where it is. */
  private showLastFrame(): void {
    const d = this.video.duration;
    if (Number.isFinite(d) && d > 0) {
      try {
        this.video.currentTime = d;
      } catch {
        // Keep the current frame.
      }
    }
  }

  private render(): void {
    const s = this.state;
    const visible = promptVisible(s);
    this.prompt.classList.toggle('is-visible', visible);
    this.element.setAttribute('aria-busy', String(!s.assetsDone));
    this.element.dataset['phase'] = visible ? 'ready' : holdingFrame(s) ? 'loading' : s.entered ? 'entered' : 'reveal';
    if (holdingFrame(s)) this.startHeartbeat();
    else this.stopHeartbeat();
  }

  /** The heartbeat loop is optional: it is used only when the file exists and can play. */
  private heartbeatOk = false;

  private probeHeartbeat(): void {
    const probe = this.doc.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    addSources(this.doc, probe, ASSETS.video.bootHeartbeat);
    const done = (ok: boolean): void => {
      probe.removeEventListener('loadedmetadata', onOk);
      probe.removeEventListener('error', onErr, true);
      probe.querySelectorAll('source').forEach((s) => s.remove());
      probe.removeAttribute('src');
      probe.load();
      if (ok && !this.disposed) {
        this.heartbeatOk = true;
        this.render();
      }
    };
    const onOk = (): void => done(true);
    const onErr = (e: Event): void => {
      if (e.target === probe || e.target === probe.lastElementChild) done(false); // the mp4 is tried after the webm
    };
    probe.addEventListener('loadedmetadata', onOk);
    probe.addEventListener('error', onErr, true); // `error` on a <source> does not bubble
    probe.load();
  }

  private startHeartbeat(): void {
    if (!this.heartbeatOk || this.heartbeat || this.disposed) return;
    const v = this.doc.createElement('video');
    v.className = 'fn-boot-video fn-boot-heartbeat';
    v.muted = true;
    v.defaultMuted = true;
    v.loop = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('aria-hidden', 'true');
    addSources(this.doc, v, ASSETS.video.bootHeartbeat);
    this.element.insertBefore(v, this.prompt);
    this.heartbeat = v;
    this.video.hidden = true;
    const p = v.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => this.stopHeartbeat()); // back to the held last frame
    }
  }

  private stopHeartbeat(): void {
    const v = this.heartbeat;
    if (!v) return;
    this.heartbeat = null;
    v.pause();
    v.querySelectorAll('source').forEach((s) => s.remove());
    v.removeAttribute('src');
    v.load();
    v.remove();
    this.video.hidden = false;
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void, capture = false): void {
    target.addEventListener(type, fn, capture);
    this.removers.push(() => target.removeEventListener(type, fn, capture));
  }
}
