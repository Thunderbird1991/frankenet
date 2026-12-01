import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EngineEvents } from '../events';
import { Registry } from '../registry';
import { SceneManager } from '../sceneManager';
import { StopMotionClock } from '../stopMotion';
import { CountingTarget, ResourceTracker, stubFloor } from './helpers/stubFloors';

const RECIPE = { geometries: 0, materials: 0, textures: 0, objects: 0, listeners: 0 };

function make(prepareFloor: (id: string) => Promise<void>) {
  const tracker = new ResourceTracker();
  const target = new CountingTarget();
  const manager = new SceneManager({
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    clock: new StopMotionClock(),
    registry: new Registry(),
    events: new EngineEvents(),
    dev: false,
    prepareFloor,
    floors: {
      prologue: () => stubFloor('prologue', RECIPE, tracker, target),
      floor1: () => stubFloor('floor1', RECIPE, tracker, target),
    },
  });
  return manager;
}

describe('SceneManager prepareFloor', () => {
  it('waits for the floor code before it mounts the floor', async () => {
    const order: string[] = [];
    const m = make(async (id) => {
      await Promise.resolve();
      order.push(`prepare:${id}`);
    });
    const r = await m.goTo('prologue');
    order.push(`mounted:${m.current}`);
    expect(r.ok).toBe(true);
    expect(order).toEqual(['prepare:prologue', 'mounted:prologue']);
  });

  it('keeps the current floor and reports the error when the code cannot load', async () => {
    let fail = false;
    const m = make(async () => {
      if (fail) throw new Error('network down');
    });
    expect((await m.goTo('prologue')).ok).toBe(true);
    fail = true;
    const r = await m.goTo('floor1');
    expect(r).toEqual({ ok: false, error: 'could not load floor floor1: network down', current: 'prologue' });
    expect(m.current).toBe('prologue');
    fail = false;
    expect((await m.goTo('floor1')).ok).toBe(true);
  });
});
