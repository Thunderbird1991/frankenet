import { CONFIG } from './config';
import type { RegistryCounts } from './registry';

/** Average frames per second over the last N frames. Fixed ring, no allocation per frame. */
export class FpsAverager {
  private readonly ring: Float64Array;
  private count = 0;
  private next = 0;
  private sum = 0;

  constructor(private readonly size: number = CONFIG.debug.fpsWindow) {
    this.ring = new Float64Array(Math.max(1, size));
  }

  push(dtSeconds: number): void {
    if (!(dtSeconds > 0) || !Number.isFinite(dtSeconds)) return;
    if (this.count === this.ring.length) this.sum -= this.ring[this.next] as number;
    else this.count++;
    this.ring[this.next] = dtSeconds;
    this.sum += dtSeconds;
    this.next = (this.next + 1) % this.ring.length;
  }

  get frames(): number {
    return this.count;
  }

  /** 0 until the first frame is pushed. */
  get fps(): number {
    return this.count === 0 || this.sum <= 0 ? 0 : this.count / this.sum;
  }
}

export interface DebugStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface DebugView extends DebugStats {
  fps: number;
  floorId: string | null;
  counts: RegistryCounts;
}

/** Engine statistics only. No telemetry values and no provenance badges. */
export function formatStats(v: DebugView): string {
  const low = v.fps > 0 && v.fps < CONFIG.debug.lowFps ? ' LOW' : '';
  return [
    `FPS ${Math.round(v.fps)}${low}`,
    `draw calls ${v.calls}`,
    `triangles ${v.triangles}`,
    `geometries ${v.geometries}`,
    `textures ${v.textures}`,
    `floor ${v.floorId ?? 'none'}`,
    `colliders ${v.counts.colliders}  interactables ${v.counts.interactables}  zones ${v.counts.zones}`,
  ].join('\n');
}

export interface DebugSink {
  setVisible(visible: boolean): void;
  setText(text: string): void;
}

export interface DebugDeps {
  stats(): DebugStats;
  floorId(): string | null;
  counts(): RegistryCounts;
  /** Replaceable for tests. */
  format?: (view: DebugView) => string;
}

/** F3 overlay logic. The DOM lives in a DebugSink, so this class runs in node tests. */
export class DebugOverlay {
  private shown = false;
  private readonly fps = new FpsAverager();
  private lastWriteMs = Number.NEGATIVE_INFINITY;
  private readonly format: (view: DebugView) => string;

  constructor(
    private readonly deps: DebugDeps,
    private readonly sink: DebugSink,
  ) {
    this.format = deps.format ?? formatStats;
    this.sink.setVisible(false); // hidden at start
  }

  get visible(): boolean {
    return this.shown;
  }

  toggle(): void {
    this.shown = !this.shown;
    this.sink.setVisible(this.shown);
    // Show fresh numbers at once when opened.
    this.lastWriteMs = Number.NEGATIVE_INFINITY;
  }

  /** Called last in the frame. Does nothing while hidden. */
  update(dtRaw: number, nowMs: number): void {
    if (!this.shown) return;
    this.fps.push(dtRaw);
    if (nowMs - this.lastWriteMs < 1000 / CONFIG.debug.updateHz) return;
    this.lastWriteMs = nowMs;
    this.sink.setText(
      this.format({
        ...this.deps.stats(),
        fps: this.fps.fps,
        floorId: this.deps.floorId(),
        counts: this.deps.counts(),
      }),
    );
  }
}

export interface DomDebugOptions {
  floors: readonly string[];
  onGoTo(id: string): void;
  onUnlockAll(): void;
}

/** DOM for the overlay. Buttons exist only in development builds. */
export class DomDebugSink implements DebugSink {
  private readonly root: HTMLDivElement;
  private readonly text: HTMLPreElement;
  private readonly removers: Array<() => void> = [];

  constructor(
    private readonly doc: Document,
    opts: DomDebugOptions,
    dev: boolean = Boolean(import.meta.env?.DEV),
  ) {
    this.root = doc.createElement('div');
    this.root.style.cssText =
      'position:fixed;left:8px;top:8px;z-index:30;display:none;font:13px/1.35 monospace;color:#d9cfb8;';
    this.text = doc.createElement('pre');
    // The text must never block clicks on the canvas.
    this.text.style.cssText =
      'margin:0;padding:6px 8px;background:rgba(59,42,74,0.8);pointer-events:none;white-space:pre;';
    this.root.appendChild(this.text);

    if (dev) {
      const bar = doc.createElement('div');
      bar.style.cssText = 'display:flex;gap:4px;margin-top:4px;pointer-events:auto;';
      for (const id of opts.floors) bar.appendChild(this.button(id, () => opts.onGoTo(id)));
      bar.appendChild(this.button('unlock doors', () => opts.onUnlockAll()));
      this.root.appendChild(bar);
    }
    doc.body.appendChild(this.root);
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
    // Screens that cannot keep their top-left corner free (Possessed) read this class and step aside.
    this.doc.body.classList.toggle('fn-debug-on', visible);
  }

  setText(text: string): void {
    this.text.textContent = text;
  }

  dispose(): void {
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.doc.body.classList.remove('fn-debug-on');
    this.root.remove();
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = this.doc.createElement('button');
    b.textContent = label;
    b.style.cssText = 'font:12px monospace;cursor:pointer;';
    b.addEventListener('click', onClick);
    this.removers.push(() => b.removeEventListener('click', onClick));
    return b;
  }
}

/** F3 toggles the overlay. The default browser action is prevented and pointer lock is untouched. */
export function attachF3(doc: Document, overlay: DebugOverlay): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'F3' && e.key !== 'F3') return;
    e.preventDefault();
    if (!e.repeat) overlay.toggle();
  };
  doc.addEventListener('keydown', onKey);
  return () => doc.removeEventListener('keydown', onKey);
}
