import * as THREE from 'three';
import type { FloorLayout, FloorId } from '../../../floors/types';
import { EngineEvents } from '../../events';
import type { FloorContext, FloorModule } from '../../floorContext';
import { Registry } from '../../registry';
import { FLOOR_ORDER, SceneManager } from '../../sceneManager';
import { StopMotionClock } from '../../stopMotion';

export interface Recipe {
  geometries: number;
  materials: number;
  textures: number;
  objects: number;
  listeners: number;
}

/** EventTarget that counts live listeners. */
export class CountingTarget extends EventTarget {
  live = 0;
  override addEventListener(type: string, cb: EventListenerOrEventListenerObject | null, o?: AddEventListenerOptions | boolean): void {
    this.live++;
    super.addEventListener(type, cb, o);
  }
  override removeEventListener(type: string, cb: EventListenerOrEventListenerObject | null, o?: EventListenerOptions | boolean): void {
    this.live--;
    super.removeEventListener(type, cb, o);
  }
}

/** Counts `dispose` events per tracked resource. */
export class ResourceTracker {
  readonly disposeCounts = new Map<object, number>();
  created = 0;

  track<T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(r: T): T {
    this.created++;
    this.disposeCounts.set(r, 0);
    r.addEventListener('dispose', () => {
      this.disposeCounts.set(r, (this.disposeCounts.get(r) ?? 0) + 1);
    });
    return r;
  }

  allDisposedExactlyOnce(): boolean {
    for (const n of this.disposeCounts.values()) if (n !== 1) return false;
    return true;
  }
}

export const DEFAULT_LAYOUT = (id: FloorId): FloorLayout => ({
  id,
  room: { width: 10, depth: 8, height: 3 },
  spawn: { position: [1, 0, 2], yaw: 0.5 },
  props: [],
  colliders: [],
  zones: [],
  candles: [],
  instanced: [],
});

/** A floor that allocates `recipe` resources through its scope. */
export function stubFloor(
  id: FloorId,
  recipe: Recipe,
  tracker: ResourceTracker,
  target: CountingTarget,
  hooks: { onMount?: (ctx: FloorContext) => void; throwOnMount?: boolean } = {},
): FloorModule & { disposeCalls: number } {
  let scope: FloorContext['scope'] | null = null;
  const floor = {
    layout: DEFAULT_LAYOUT(id),
    disposeCalls: 0,
    mount(scene: THREE.Scene, ctx: FloorContext): void {
      scope = ctx.scope;
      for (let i = 0; i < recipe.geometries; i++) ctx.scope.geometry(tracker.track(new THREE.BoxGeometry()));
      for (let i = 0; i < recipe.materials; i++) ctx.scope.material(tracker.track(new THREE.MeshBasicMaterial()));
      for (let i = 0; i < recipe.textures; i++) ctx.scope.texture(tracker.track(new THREE.Texture()));
      for (let i = 0; i < recipe.objects; i++) ctx.scope.object(new THREE.Object3D());
      for (let i = 0; i < recipe.listeners; i++) ctx.scope.listener(target, 'x', () => {});
      ctx.registry.addCollider({ id: `${id}-wall`, enabled: true, minX: 0, maxX: 1, minZ: 0, maxZ: 1 });
      hooks.onMount?.(ctx);
      if (hooks.throwOnMount) throw new Error('mount failed');
      void scene;
    },
    dispose(): void {
      floor.disposeCalls++;
      scope?.disposeAll();
    },
  };
  return floor;
}

export interface Rig {
  manager: SceneManager;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  registry: Registry;
  events: EngineEvents;
  tracker: ResourceTracker;
  target: CountingTarget;
  floors: Record<FloorId, ReturnType<typeof stubFloor>[]>;
}

export function makeRig(recipes: Record<FloorId, Recipe>): Rig {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const registry = new Registry();
  const events = new EngineEvents();
  const tracker = new ResourceTracker();
  const target = new CountingTarget();
  const floors: Rig['floors'] = { prologue: [], floor1: [], floor2: [], finale: [] };
  const factory = (id: FloorId) => () => {
    const f = stubFloor(id, recipes[id], tracker, target);
    floors[id].push(f);
    return f;
  };
  const manager = new SceneManager({
    scene,
    camera,
    clock: new StopMotionClock(),
    registry,
    events,
    dev: false,
    floors: {
      prologue: factory('prologue'),
      floor1: factory('floor1'),
      floor2: factory('floor2'),
      finale: factory('finale'),
    },
  });
  return { manager, scene, camera, registry, events, tracker, target, floors };
}

export const ids = FLOOR_ORDER;
