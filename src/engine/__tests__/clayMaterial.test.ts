import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { generateBumpBytes } from '../bumpMap';
import { CONFIG } from '../config';
import {
  createClayMaterial,
  disposeClayMaterials,
  disposeSharedBumpMap,
  isClayMaterial,
  peekSharedBumpMap,
} from '../clayMaterial';
import { FloorScope } from '../floorScope';
import { PALETTE } from '../palette';

describe('bump map bytes', () => {
  // Feature: engine-and-greybox, Property 18: Bump map determinism
  it('Property 18: same seed and size give identical bytes of length size * size', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), fc.integer({ min: 1, max: 48 }), (seed, size) => {
        const a = generateBumpBytes(seed, size);
        const b = generateBumpBytes(seed, size);
        expect(a.length).toBe(size * size);
        expect(Array.from(a)).toEqual(Array.from(b));
      }),
      { numRuns: 200 },
    );
  });
});

describe('createClayMaterial', () => {
  afterEach(() => disposeSharedBumpMap());

  it('100 calls share one bump map instance', () => {
    const maps = new Set<THREE.Texture | null>();
    for (let i = 0; i < 100; i++) maps.add(createClayMaterial().bumpMap);
    expect(maps.size).toBe(1);
    expect([...maps][0]).toBe(peekSharedBumpMap());
  });

  it('takes roughness and metalness from the config', () => {
    const m = createClayMaterial();
    expect(m.roughness).toBe(CONFIG.clay.roughness);
    expect(m.metalness).toBe(CONFIG.clay.metalness);
  });

  it('defaults to bone and accepts colour, map and emissive', () => {
    expect(createClayMaterial().color.getHex()).toBe(PALETTE.bone);
    const tex = new THREE.Texture();
    const m = createClayMaterial({ color: PALETTE.driedBlood, map: tex, emissive: PALETTE.amberCandle });
    expect(m.color.getHex()).toBe(PALETTE.driedBlood);
    expect(m.map).toBe(tex);
    expect(m.emissive.getHex()).toBe(PALETTE.amberCandle);
    expect(isClayMaterial(m)).toBe(true);
    expect(isClayMaterial(new THREE.MeshBasicMaterial())).toBe(false);
  });

  it('disposeClayMaterials leaves the bump map alive and disposeSharedBumpMap releases it', () => {
    const mats = [createClayMaterial(), createClayMaterial()];
    const bump = peekSharedBumpMap() as THREE.DataTexture;
    let bumpDisposed = 0;
    bump.addEventListener('dispose', () => bumpDisposed++);
    let matDisposed = 0;
    for (const m of mats) m.addEventListener('dispose', () => matDisposed++);

    disposeClayMaterials(mats);
    expect(matDisposed).toBe(2);
    expect(bumpDisposed).toBe(0);
    expect(peekSharedBumpMap()).toBe(bump);

    disposeSharedBumpMap();
    expect(bumpDisposed).toBe(1);
    expect(peekSharedBumpMap()).toBeNull();
  });

  it('a FloorScope never disposes the shared bump map', () => {
    const scope = new FloorScope(new THREE.Scene());
    const m = scope.material(createClayMaterial());
    const bump = scope.texture(m.bumpMap as THREE.Texture);
    let disposed = 0;
    bump.addEventListener('dispose', () => disposed++);
    scope.disposeAll();
    expect(disposed).toBe(0);
  });
});
