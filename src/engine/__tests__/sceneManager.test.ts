import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../config';
import { EngineEvents } from '../events';
import { Registry } from '../registry';
import { FLOOR_ORDER, SceneManager } from '../sceneManager';
import { StopMotionClock } from '../stopMotion';
import type { FloorId } from '../../floors/types';
import { CountingTarget, ResourceTracker, stubFloor, type Recipe } from './helpers/stubFloors';

const recipe: Recipe = { geometries: 1, materials: 1, textures: 1, objects: 1, listeners: 1 };

function build(opts: { throwOn?: FloorId; mountLog?: string[] } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const events = new EngineEvents();
  const tracker = new ResourceTracker();
  const target = new CountingTarget();
  const make = (id: FloorId) => () =>
    stubFloor(id, recipe, tracker, target, {
      throwOnMount: opts.throwOn === id,
      onMount: () => opts.mountLog?.push(id),
    });
  const manager = new SceneManager({
    scene,
    camera,
    clock: new StopMotionClock(),
    registry: new Registry(),
    events,
    dev: false,
    floors: { prologue: make('prologue'), floor1: make('floor1'), floor2: make('floor2'), finale: make('finale') },
  });
  return { manager, scene, camera, events, target };
}

describe('SceneManager', () => {
  it('an unknown id returns an error and keeps the current floor', async () => {
    const { manager, scene } = build();
    await manager.goTo('prologue');
    const children = scene.children.length;
    const r = await manager.goTo('basement');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('basement');
    expect(manager.current).toBe('prologue');
    expect(scene.children.length).toBe(children);
  });

  it('a throwing mount remounts the previous floor, leaks nothing and keeps its id', async () => {
    const { manager, scene, target } = build({ throwOn: 'floor1' });
    await manager.goTo('prologue');
    const children = scene.children.length;
    const live = target.live;
    const r = await manager.goTo('floor1');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe('mount failed');
      expect(r.current).toBe('prologue');
    }
    expect(manager.current).toBe('prologue');
    // The previous floor is mounted again, with exactly one floor's resources.
    expect(scene.children.length).toBe(children);
    expect(target.live).toBe(live);
    // The manager still works afterwards.
    expect((await manager.goTo('floor2')).ok).toBe(true);
    expect(manager.current).toBe('floor2');
  });

  it('if remounting the previous floor also fails, current becomes null and both errors are reported', async () => {
    const scene = new THREE.Scene();
    const tracker = new ResourceTracker();
    const target = new CountingTarget();
    const changes: Array<FloorId | null> = [];
    let prologueMounts = 0;
    const manager = new SceneManager({
      scene,
      camera: new THREE.PerspectiveCamera(),
      clock: new StopMotionClock(),
      registry: new Registry(),
      events: new EngineEvents(),
      dev: false,
      onFloorChange: (id) => changes.push(id),
      floors: {
        // Mounts once, then throws on every later mount.
        prologue: () =>
          stubFloor('prologue', recipe, tracker, target, { throwOnMount: ++prologueMounts > 1 }),
        floor1: () => stubFloor('floor1', recipe, tracker, target, { throwOnMount: true }),
      },
    });
    expect((await manager.goTo('prologue')).ok).toBe(true);
    const r = await manager.goTo('floor1');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.current).toBeNull();
      expect(r.error).toContain('mount failed');
      expect(r.error).toContain('remounting prologue also failed');
    }
    expect(manager.current).toBeNull();
    expect(changes[changes.length - 1]).toBeNull();
    expect(scene.children.length).toBe(0);
    expect(target.live).toBe(0);
    expect(tracker.allDisposedExactlyOnce()).toBe(true);
  });

  it('a failed first mount leaves current null', async () => {
    const { manager, scene } = build({ throwOn: 'prologue' });
    const r = await manager.goTo('prologue');
    expect(r.ok).toBe(false);
    expect(manager.current).toBeNull();
    expect(scene.children.length).toBe(0);
  });

  it('overlapping goTo calls run in order', async () => {
    const mountLog: string[] = [];
    const { manager } = build({ mountLog });
    const results = await Promise.all([manager.goTo('floor2'), manager.goTo('prologue'), manager.goTo('finale')]);
    expect(mountLog).toEqual(['floor2', 'prologue', 'finale']);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(manager.current).toBe('finale');
  });

  it('places the camera at the layout spawn at eye height', async () => {
    const { manager, camera } = build();
    await manager.goTo('floor1');
    expect(camera.position.x).toBe(1);
    expect(camera.position.z).toBe(2);
    expect(camera.position.y).toBe(CONFIG.player.eyeHeight);
    expect(camera.rotation.y).toBeCloseTo(0.5, 9);
  });

  it('nextFloor follows FLOOR_ORDER and ends at the finale', () => {
    const { manager } = build();
    expect(manager.nextFloor('prologue')).toBe('floor1');
    expect(manager.nextFloor('floor2')).toBe('finale');
    expect(manager.nextFloor('finale')).toBeNull();
    expect(FLOOR_ORDER).toEqual(['prologue', 'floor1', 'floor2', 'finale']);
  });

  it('completeGame emits game-complete and never calls goTo', async () => {
    const { manager, events } = build();
    await manager.goTo('finale');
    const spy = vi.spyOn(manager, 'goTo');
    const seen = vi.fn();
    events.on('game-complete', seen);
    manager.completeGame();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
    expect(manager.current).toBe('finale');
  });

  it('entering the zone of an unlocked exit door fades, goes to the next floor and fades back in', async () => {
    const log: string[] = [];
    const events = new EngineEvents();
    const tracker = new ResourceTracker();
    const target = new CountingTarget();
    const camera = new THREE.PerspectiveCamera();
    const manager = new SceneManager({
      scene: new THREE.Scene(),
      camera,
      clock: new StopMotionClock(),
      registry: new Registry(),
      events,
      dev: true,
      fader: {
        fadeOut: async (s) => void log.push(`out:${s}`),
        fadeIn: async (s) => void log.push(`in:${s}`),
      },
      setInputEnabled: (e) => log.push(`input:${e}`),
      floors: {
        floor1: () =>
          stubFloor('floor1', recipe, tracker, target, {
            onMount: (ctx) => {
              ctx.registry.addZone({ name: 'target-zone-a', minX: -1, maxX: 1, minZ: -1, maxZ: 1, inside: false });
              ctx.registry.addDoor({
                name: 'target-door-a',
                exit: true,
                zone: 'target-zone-a',
                isLocked: () => false,
                lock() {},
                unlock() {},
                update() {},
              });
            },
          }),
        floor2: () => stubFloor('floor2', recipe, tracker, target),
      },
    });
    await manager.goTo('floor1');
    camera.position.set(0, 1.6, 0);
    manager.update(); // player is inside the zone
    expect(manager.isTransitioning).toBe(true);
    await vi.waitUntil(() => manager.current === 'floor2' && !manager.isTransitioning);
    expect(log).toEqual([
      'input:false',
      `out:${CONFIG.door.fadeSeconds}`,
      `in:${CONFIG.door.fadeSeconds}`,
      'input:true',
    ]);
  });

  it('precompiles the new floor after the mount and before the fade-in', async () => {
    const log: string[] = [];
    const tracker = new ResourceTracker();
    const target = new CountingTarget();
    const manager = new SceneManager({
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      clock: new StopMotionClock(),
      registry: new Registry(),
      events: new EngineEvents(),
      dev: false,
      precompile: () => log.push('compile'),
      fader: {
        fadeOut: async () => void log.push('out'),
        fadeIn: async () => void log.push('in'),
      },
      floors: {
        floor1: () => stubFloor('floor1', recipe, tracker, target, { onMount: () => log.push('mount') }),
        floor2: () => stubFloor('floor2', recipe, tracker, target, { onMount: () => log.push('mount') }),
      },
    });
    await manager.goTo('floor1');
    log.length = 0;
    await manager.startExitTransition();
    expect(log).toEqual(['out', 'mount', 'compile', 'in']);
  });

  it('starts glb loading after a mount and cancels it before the floor is disposed', async () => {
    const log: string[] = [];
    const tracker = new ResourceTracker();
    const target = new CountingTarget();
    const manager = new SceneManager({
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      clock: new StopMotionClock(),
      registry: new Registry(),
      events: new EngineEvents(),
      dev: false,
      glb: {
        register: () => log.push('register'),
        loadFloor: () => log.push('load'),
        cancelAll: () => log.push('cancel'),
      },
      floors: {
        prologue: () => stubFloor('prologue', recipe, tracker, target, { onMount: (ctx) => ctx.glb.register({ name: 'x', object: new THREE.Object3D(), hero: false }) }),
        floor1: () => stubFloor('floor1', recipe, tracker, target),
        floor2: () =>
          stubFloor('floor2', recipe, tracker, target, { throwOnMount: true }),
      },
    });
    await manager.goTo('prologue');
    expect(log).toEqual(['cancel', 'register', 'load']); // the first cancel is the dispose of "nothing"
    log.length = 0;
    await manager.goTo('floor1');
    expect(log).toEqual(['cancel', 'load']);
    log.length = 0;
    await manager.goTo('floor2'); // mount throws, floor1 is remounted
    expect(log.filter((l) => l === 'load').length).toBe(1);
    expect(log[0]).toBe('cancel');
  });

  it('a failing precompile does not fail the mount', async () => {
    const tracker = new ResourceTracker();
    const target = new CountingTarget();
    const logged: string[] = [];
    const manager = new SceneManager({
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      clock: new StopMotionClock(),
      registry: new Registry(),
      events: new EngineEvents(),
      dev: false,
      log: (m) => logged.push(m),
      precompile: () => {
        throw new Error('no gl');
      },
      floors: { prologue: () => stubFloor('prologue', recipe, tracker, target) },
    });
    expect((await manager.goTo('prologue')).ok).toBe(true);
    expect(manager.current).toBe('prologue');
    expect(logged.some((m) => m.includes('no gl'))).toBe(true);
  });

  it('a locked exit door does not start a transition, and the finale has no next floor', async () => {
    const { manager } = build();
    await manager.goTo('finale');
    expect(await manager.startExitTransition()).toBeNull();
    expect(manager.current).toBe('finale');
  });

  it('unlockAllDoors unlocks every door in development builds only', async () => {
    for (const dev of [true, false]) {
      const unlocked = vi.fn();
      const tracker = new ResourceTracker();
      const target = new CountingTarget();
      const manager = new SceneManager({
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
        clock: new StopMotionClock(),
        registry: new Registry(),
        events: new EngineEvents(),
        dev,
        floors: {
          prologue: () =>
            stubFloor('prologue', recipe, tracker, target, {
              onMount: (ctx) =>
                ctx.registry.addDoor({
                  name: 'd',
                  exit: false,
                  zone: undefined,
                  isLocked: () => true,
                  lock() {},
                  unlock: unlocked,
                  update() {},
                }),
            }),
        },
      });
      await manager.goTo('prologue');
      manager.unlockAllDoors();
      expect(unlocked).toHaveBeenCalledTimes(dev ? 1 : 0);
    }
  });

  it('ctx.completeGame reaches the same emitter', async () => {
    const events = new EngineEvents();
    const seen = vi.fn();
    events.on('game-complete', seen);
    const tracker = new ResourceTracker();
    const target = new CountingTarget();
    const manager = new SceneManager({
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      clock: new StopMotionClock(),
      registry: new Registry(),
      events,
      dev: false,
      floors: {
        finale: () => stubFloor('finale', recipe, tracker, target, { onMount: (ctx) => ctx.completeGame() }),
      },
    });
    await manager.goTo('finale');
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
