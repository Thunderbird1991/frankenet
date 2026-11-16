import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EngineEvents } from '../../engine/events';
import { Registry } from '../../engine/registry';
import { SceneManager } from '../../engine/sceneManager';
import { StopMotionClock } from '../../engine/stopMotion';
import { createFinale } from '../finale';

async function mounted() {
  const scene = new THREE.Scene();
  const events = new EngineEvents();
  const registry = new Registry();
  const manager = new SceneManager({
    scene,
    camera: new THREE.PerspectiveCamera(),
    clock: new StopMotionClock(),
    registry,
    events,
    dev: false,
    floors: { finale: createFinale },
  });
  expect((await manager.goTo('finale')).ok).toBe(true);
  return { manager, events, registry, scene };
}

describe('exorcism-lever stub', () => {
  it('is registered as an interactable named exorcism-lever', async () => {
    const { registry } = await mounted();
    const lever = registry.interactables.find((i) => i.name === 'exorcism-lever');
    expect(lever).toBeDefined();
    expect(lever?.enabled).toBe(true);
    expect(lever?.locked).toBe(false);
  });

  it('activating the lever calls completeGame once', async () => {
    const { manager, events } = await mounted();
    const spy = vi.spyOn(manager, 'completeGame');
    events.emit('interact', { name: 'exorcism-lever' });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('other interactables do not complete the game', async () => {
    const { events } = await mounted();
    const done = vi.fn();
    events.on('game-complete', done);
    events.emit('interact', { name: 'grimoire' });
    events.emit('interact', { name: 'monster' });
    expect(done).not.toHaveBeenCalled();
  });

  it('emits game-complete through the scene manager and never calls goTo', async () => {
    const { manager, events } = await mounted();
    const goTo = vi.spyOn(manager, 'goTo');
    const done = vi.fn();
    events.on('game-complete', done);
    events.emit('interact', { name: 'exorcism-lever' });
    expect(done).toHaveBeenCalledTimes(1);
    expect(goTo).not.toHaveBeenCalled();
    expect(manager.current).toBe('finale');
  });

  it('stops listening once the floor is disposed', async () => {
    const { manager, events } = await mounted();
    const done = vi.fn();
    events.on('game-complete', done);
    manager.disposeCurrent();
    events.emit('interact', { name: 'exorcism-lever' });
    expect(done).not.toHaveBeenCalled();
  });
});
