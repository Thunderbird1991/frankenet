import * as THREE from 'three';
import { CONFIG } from './config';
import { UI } from './strings';

/** Pixel ratio never exceeds the configured maximum. Bad input gives 1. */
export function clampPixelRatio(dpr: number): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(dpr, CONFIG.renderer.maxPixelRatio);
}

/** Writes the "WebGL is required" text into the page. Safe when there is no document. */
export function showWebglMessage(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc || !doc.body) return;
  const el = doc.createElement('div');
  el.id = 'webgl-required';
  el.setAttribute('role', 'alert');
  el.textContent = UI.webglRequired;
  el.style.cssText =
    'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
    'padding:2rem;text-align:center;font:24px/1.4 serif;color:#d9cfb8;background:#3b2a4a;z-index:10;';
  doc.body.appendChild(el);
}

export type RendererFactory = (canvas: HTMLCanvasElement) => THREE.WebGLRenderer;

const defaultFactory: RendererFactory = (canvas) => new THREE.WebGLRenderer({ canvas, antialias: true });

/**
 * Creates the WebGL renderer. If creation throws, shows the message and returns null.
 * Never throws.
 */
export function createWebGLRenderer(
  canvas: HTMLCanvasElement,
  factory: RendererFactory = defaultFactory,
  showMessage: () => void = showWebglMessage,
): THREE.WebGLRenderer | null {
  try {
    return factory(canvas);
  } catch {
    try {
      showMessage();
    } catch {
      // Nothing more to do.
    }
    return null;
  }
}

export interface RendererHooks {
  /** Context lost: pause the loop. */
  onPause(): void;
  /** Context restored: resume the loop. */
  onResume(): void;
}

export class Renderer {
  private readonly removers: Array<() => void> = [];

  constructor(
    readonly gl: THREE.WebGLRenderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: RendererHooks,
  ) {
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    // Linear tone mapping only scales the colour by the exposure, so exposure 1 is exactly the old look. The engine sets
    // the exposure per floor and from the Brightness setting (see Engine.applyExposure).
    gl.toneMapping = THREE.LinearToneMapping;
    gl.toneMappingExposure = 1;

    const lost = (e: Event): void => {
      e.preventDefault();
      this.hooks.onPause();
    };
    const restored = (): void => this.hooks.onResume();
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    this.removers.push(
      () => canvas.removeEventListener('webglcontextlost', lost),
      () => canvas.removeEventListener('webglcontextrestored', restored),
    );
  }

  /** Updates size, camera aspect and pixel ratio together. */
  resize(width: number, height: number, dpr: number, camera: THREE.PerspectiveCamera): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.gl.setPixelRatio(clampPixelRatio(dpr));
    this.gl.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /** Resizes now and on every window resize. Returns nothing, dispose() removes the listener. */
  autoResize(win: Window, camera: THREE.PerspectiveCamera): void {
    const apply = (): void => this.resize(win.innerWidth, win.innerHeight, win.devicePixelRatio, camera);
    win.addEventListener('resize', apply);
    this.removers.push(() => win.removeEventListener('resize', apply));
    apply();
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.gl.render(scene, camera);
  }

  dispose(): void {
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.gl.dispose();
  }
}
