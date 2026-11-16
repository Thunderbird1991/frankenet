import type * as THREE from 'three';

/**
 * Textures that outlive any floor (the shared clay bump map). FloorScope never disposes these.
 * The clay material module registers its bump map here.
 */
const sharedTextures = new WeakSet<THREE.Texture>();

export function markSharedTexture(t: THREE.Texture): void {
  sharedTextures.add(t);
}

export function isSharedTexture(t: THREE.Texture): boolean {
  return sharedTextures.has(t);
}

interface ListenerEntry {
  target: EventTarget;
  type: string;
  fn: EventListener;
}

/**
 * Per-floor tracker. A floor creates GPU resources only through its scope,
 * so `disposeAll()` frees everything the floor made.
 */
export class FloorScope {
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();
  private readonly objects = new Set<THREE.Object3D>();
  private listeners: ListenerEntry[] = [];

  /** `parent` receives tracked objects (normally the scene). */
  constructor(private readonly parent: THREE.Object3D) {}

  geometry<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.add(g);
    return g;
  }

  material<T extends THREE.Material>(m: T): T {
    this.materials.add(m);
    return m;
  }

  texture<T extends THREE.Texture>(t: T): T {
    this.textures.add(t);
    return t;
  }

  /** Adds `o` to the parent and tracks it for removal. */
  object<T extends THREE.Object3D>(o: T): T {
    this.parent.add(o);
    this.objects.add(o);
    return o;
  }

  listener(target: EventTarget, type: string, fn: EventListener): void {
    target.addEventListener(type, fn);
    this.listeners.push({ target, type, fn });
  }

  /** Idempotent. Order: listeners, objects, geometries, materials, textures. */
  disposeAll(): void {
    for (const l of this.listeners) l.target.removeEventListener(l.type, l.fn);
    this.listeners = [];

    for (const o of this.objects) {
      o.parent?.remove(o);
      // Frees the instanceMatrix buffer. Geometry and material are disposed separately.
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    }
    this.objects.clear();

    for (const g of this.geometries) g.dispose();
    this.geometries.clear();

    for (const m of this.materials) m.dispose();
    this.materials.clear();

    for (const t of this.textures) {
      if (!isSharedTexture(t)) t.dispose();
    }
    this.textures.clear();
  }

  /** Live tracked counts, for tests and the debug overlay. */
  counts(): { geometries: number; materials: number; textures: number; objects: number; listeners: number } {
    return {
      geometries: this.geometries.size,
      materials: this.materials.size,
      textures: this.textures.size,
      objects: this.objects.size,
      listeners: this.listeners.length,
    };
  }
}
