import * as THREE from 'three';
import { createClayMaterial, isClayMaterial } from './clayMaterial';
import { CONFIG } from './config';
import type { GlbLike, PlaceholderRef } from './floorContext';
import { isSharedTexture } from './floorScope';
import type { Registry } from './registry';

/** True when the bytes start with the glTF binary magic "glTF" (0x46546C67, little endian). */
export function isGlb(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 4) return false;
  const v = new Uint8Array(bytes, 0, 4);
  return v[0] === 0x67 && v[1] === 0x6c && v[2] === 0x54 && v[3] === 0x46;
}

export interface GltfParserLike {
  parse(data: ArrayBuffer, path: string): Promise<{ scene: THREE.Object3D }>;
  /** Releases decoder workers. Optional. */
  dispose?(): void;
}

export interface ResponseLike {
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface GlbDeps {
  fetch: (url: string, init?: { signal?: AbortSignal }) => Promise<ResponseLike>;
  /** Called on the first parse only, so the DRACOLoader is not created at Engine start. */
  makeParser: () => GltfParserLike;
  warn: (msg: string) => void;
  /** When given, interactables pointing at a replaced placeholder are re-pointed at the model. */
  registry?: Registry;
  propsPath?: string;
  maxConcurrent?: number;
}

type TextureHolder = Record<string, unknown>;

function disposeTextures(material: THREE.Material): void {
  for (const value of Object.values(material as unknown as TextureHolder)) {
    if (value instanceof THREE.Texture && !isSharedTexture(value)) value.dispose();
  }
}

/** Disposes geometries, materials and textures under `root`. Never touches the shared bump map. */
export function disposeModel(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      disposeTextures(m);
      m.dispose();
    }
  });
}

interface Job {
  ref: PlaceholderRef;
}

/**
 * Loads optional `.glb` props for the mounted floor and swaps them in for the grey blocks.
 * A missing or bad file keeps the block and logs one warning. Never throws.
 */
export class GlbLoader implements GlbLike {
  private refs = new Map<string, PlaceholderRef>();
  private queue: Job[] = [];
  private active = 0;
  private parser: GltfParserLike | null = null;
  private controller = new AbortController();
  /** Bumped by cancelAll. A result from an older generation is disposed and ignored. */
  private generation = 0;
  private models: THREE.Object3D[] = [];
  private readonly warned = new Set<string>();
  private idleResolvers: Array<() => void> = [];

  constructor(private readonly deps: GlbDeps) {}

  /** Floors register each placeholder while mounting. */
  register(ref: PlaceholderRef): void {
    this.refs.set(ref.name, ref);
  }

  /** Queues a request for every registered placeholder of the mounted floor. */
  loadFloor(): void {
    for (const ref of this.refs.values()) this.queue.push({ ref });
    this.pump();
  }

  /**
   * Replaces the placeholder with `model` at the same rotation, scaled uniformly to fit inside the
   * placeholder's bounding box, centred horizontally, with its bottom on the placeholder's bottom. Returns false when no such placeholder is registered.
   */
  swap(propName: string, model: THREE.Object3D): boolean {
    const ref = this.refs.get(propName);
    if (!ref) return false;
    const placeholder = ref.object;

    placeholder.updateWorldMatrix(true, false);
    const phBox = new THREE.Box3().setFromObject(placeholder);
    const phSize = phBox.getSize(new THREE.Vector3());
    const phCenter = phBox.getCenter(new THREE.Vector3());

    this.applyClay(model, ref.hero);

    // Fit: uniform scale so the model's box fits inside the placeholder's box.
    model.updateMatrixWorld(true);
    const mSize = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const ratios = [phSize.x / mSize.x, phSize.y / mSize.y, phSize.z / mSize.z].filter(
      (r) => Number.isFinite(r) && r > 0,
    );
    if (ratios.length > 0) model.scale.multiplyScalar(Math.min(...ratios));
    model.quaternion.copy(placeholder.quaternion);
    model.updateMatrixWorld(true);
    // Centre on the placeholder horizontally and stand the model on the placeholder's bottom face.
    const mBox = new THREE.Box3().setFromObject(model);
    const mCenter = mBox.getCenter(new THREE.Vector3());
    model.position.x += phCenter.x - mCenter.x;
    model.position.z += phCenter.z - mCenter.z;
    model.position.y += phBox.min.y - mBox.min.y;
    model.updateMatrixWorld(true);
    model.name = propName;

    const parent = placeholder.parent;
    if (parent) parent.add(model);
    parent?.remove(placeholder);
    const mesh = placeholder as THREE.Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();

    // Keep registry entries interactive: re-point them at the model.
    if (this.deps.registry) {
      for (const it of this.deps.registry.interactables) {
        if (it.object === placeholder) it.object = model;
      }
    }
    ref.object = model;
    this.models.push(model);
    ref.onSwap?.(model);
    return true;
  }

  /** Aborts requests, drops the queue and disposes every model of the floor. Idempotent. */
  cancelAll(): void {
    this.generation++;
    this.controller.abort();
    this.controller = new AbortController();
    this.queue = [];
    this.refs = new Map();
    for (const m of this.models) {
      m.parent?.remove(m);
      disposeModel(m);
    }
    this.models = [];
    this.warned.clear();
  }

  private pump(): void {
    const max = this.deps.maxConcurrent ?? CONFIG.glb.maxConcurrent;
    while (this.active < max && this.queue.length > 0) {
      const job = this.queue.shift() as Job;
      this.active++;
      void this.run(job, this.generation, this.controller.signal).finally(() => {
        this.active--;
        this.pump();
        if (this.active === 0 && this.queue.length === 0) {
          const waiters = this.idleResolvers;
          this.idleResolvers = [];
          for (const r of waiters) r();
        }
      });
    }
  }

  /** Engine shutdown: cancels everything and releases the decoder. */
  dispose(): void {
    this.cancelAll();
    this.parser?.dispose?.();
    this.parser = null;
  }

  /** Resolves when no request is running or queued. Used by tests. */
  whenIdle(): Promise<void> {
    if (this.active === 0 && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleResolvers.push(resolve));
  }

  private async run(job: Job, gen: number, signal: AbortSignal): Promise<void> {
    const { name } = job.ref;
    const path = this.deps.propsPath ?? CONFIG.glb.propsPath;
    try {
      const res = await this.deps.fetch(`${path}${name}.glb`, { signal });
      if (gen !== this.generation) return;
      if (!res.ok) return this.fail(name, `HTTP ${res.status}`, gen);
      const bytes = await res.arrayBuffer();
      if (gen !== this.generation) return;
      // The dev server answers a missing path with an HTML page and status 200.
      if (!isGlb(bytes)) return this.fail(name, 'not a glb file', gen);

      this.parser ??= this.deps.makeParser();
      const gltf = await this.parser.parse(bytes, path);
      if (gen !== this.generation) {
        disposeModel(gltf.scene); // late result: never added to the scene
        return;
      }
      this.swap(name, gltf.scene);
    } catch (err) {
      if (gen !== this.generation) return; // aborted by cancelAll, not a failure
      this.fail(name, err instanceof Error ? err.message : String(err), gen);
    }
  }

  private fail(name: string, reason: string, gen: number): void {
    if (gen !== this.generation || this.warned.has(name)) return;
    this.warned.add(name);
    this.deps.warn(`[frankenet] prop "${name}": ${reason}, keeping the placeholder block`);
  }

  /** Replaces non-clay materials by clay materials that keep the base colour map. */
  private applyClay(root: THREE.Object3D, hero: boolean): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = hero;
      mesh.receiveShadow = true;
      const replace = (m: THREE.Material): THREE.Material => {
        if (isClayMaterial(m)) return m;
        const old = m as THREE.MeshStandardMaterial;
        const map = old.map ?? null;
        const clay = createClayMaterial({ map, color: map ? 0xffffff : (old.color ?? CONFIG.clay.defaultColor) });
        m.dispose(); // the old material only. Its map now belongs to the clay material.
        return clay;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(replace) : replace(mesh.material);
    });
  }
}
