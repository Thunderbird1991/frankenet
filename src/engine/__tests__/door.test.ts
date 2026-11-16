import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../config';
import { Door, doorOpenSeconds, isUnlockFlagSet, type DoorOptions } from '../door';
import type { Collider, Interactable } from '../registry';

function make(over: Partial<DoorOptions> = {}) {
  const mesh = new THREE.Mesh();
  mesh.position.y = 1;
  const collider: Collider = { id: 'door', enabled: true, minX: 0, maxX: 1, minZ: 0, maxZ: 0.2 };
  const interactable: Interactable = {
    name: 'door',
    object: mesh,
    prompt: '',
    lockedPrompt: 'sealed',
    locked: true,
    enabled: true,
  };
  const onOpened = vi.fn();
  const door = new Door({
    name: 'door',
    collider,
    locked: true,
    exit: true,
    zone: 'zone',
    mesh,
    drop: 2,
    interactable,
    onOpened,
    ...over,
  });
  return { door, collider, mesh, interactable, onOpened };
}

describe('Door', () => {
  it('starts locked and blocking', () => {
    const { door, collider, interactable } = make();
    expect(door.isLocked()).toBe(true);
    expect(collider.enabled).toBe(true);
    expect(interactable.locked).toBe(true);
    expect(interactable.enabled).toBe(true);
  });

  it('unlock makes isLocked false and hides the prompt', () => {
    const { door, interactable } = make();
    door.unlock();
    expect(door.isLocked()).toBe(false);
    expect(interactable.enabled).toBe(false);
    expect(interactable.locked).toBe(false);
  });

  it('lock after unlock before the animation starts restores the locked state', () => {
    const { door, interactable } = make();
    door.unlock();
    door.lock();
    expect(door.isLocked()).toBe(true);
    expect(interactable.enabled).toBe(true);
  });

  it('opening duration comes from the config and lies within 0.5 to 1.5 seconds', () => {
    const d = doorOpenSeconds(false);
    expect(d).toBe(CONFIG.door.openSeconds);
    expect(d).toBeGreaterThanOrEqual(0.5);
    expect(d).toBeLessThanOrEqual(1.5);
    expect(make().door.openSeconds).toBe(d);
  });

  it('reduced motion gives the short duration', () => {
    expect(doorOpenSeconds(true)).toBe(CONFIG.door.openSecondsReducedMotion);
    expect(make({ reducedMotion: true }).door.openSeconds).toBe(CONFIG.door.openSecondsReducedMotion);
    expect(CONFIG.door.openSecondsReducedMotion).toBeLessThan(CONFIG.door.openSeconds);
  });

  it('removes the blocking collider only at the end of the animation', () => {
    const { door, collider, mesh, onOpened } = make();
    door.unlock();
    const t0 = 5;
    door.update(t0);
    expect(collider.enabled).toBe(true);
    door.update(t0 + door.openSeconds / 2);
    expect(collider.enabled).toBe(true);
    expect(mesh.position.y).toBeLessThan(1);
    expect(onOpened).not.toHaveBeenCalled();
    door.update(t0 + door.openSeconds);
    expect(collider.enabled).toBe(false);
    expect(door.isOpen).toBe(true);
    expect(onOpened).toHaveBeenCalledTimes(1);
    door.update(t0 + door.openSeconds * 3);
    expect(onOpened).toHaveBeenCalledTimes(1);
  });

  it('a door that starts unlocked still animates before opening', () => {
    const { door, collider } = make({ locked: false });
    door.update(2);
    expect(collider.enabled).toBe(true);
    door.update(2 + door.openSeconds);
    expect(collider.enabled).toBe(false);
  });

  it('the unlock flag is honoured only in development builds', () => {
    expect(isUnlockFlagSet('?unlock=1', true)).toBe(true);
    expect(isUnlockFlagSet('?unlock=1', false)).toBe(false);
    expect(isUnlockFlagSet('?unlock=0', true)).toBe(false);
    expect(isUnlockFlagSet('', true)).toBe(false);
  });
});
