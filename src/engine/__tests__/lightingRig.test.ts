import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { flickerFactor, tickOf } from '../flicker';
import { LightingRig } from '../lightingRig';
import type { Vec3 } from '../../floors/types';

const room = { width: 10, depth: 8, height: 3 };
const spawn: Vec3 = [0, 0, 3];
const candlesAt = (n: number): Vec3[] =>
  Array.from({ length: n }, (_, i) => [(i % 5) - 2, 1, -(Math.floor(i / 5) + 1)] as Vec3);

function build(n: number, shadowCandle = false) {
  const scene = new THREE.Scene();
  const rig = new LightingRig(scene);
  const result = rig.build({ candles: candlesAt(n), spawn, room, shadowCandle });
  return { scene, rig, result };
}

const ofType = <T extends THREE.Light>(rig: LightingRig, ctor: new (...a: never[]) => T): T[] =>
  rig.ownedLights.filter((l): l is T => l instanceof ctor);

describe('LightingRig', () => {
  it('keeps ambient light at or below the configured cap', () => {
    const { rig } = build(6);
    const [hemi] = ofType(rig, THREE.HemisphereLight);
    expect(hemi).toBeDefined();
    expect(hemi?.intensity).toBeLessThanOrEqual(CONFIG.lighting.ambientMax);
  });

  it('makes the cold rim light dimmer than the combined candle intensity', () => {
    for (const n of [1, 3, 6, 12]) {
      const { rig } = build(n);
      const candles = ofType(rig, THREE.PointLight);
      const [rim] = ofType(rig, THREE.SpotLight);
      const combined = candles.reduce((s, l) => s + l.intensity, 0);
      expect(rim?.intensity).toBeLessThan(combined);
    }
  });

  it('gives only the nearest max candles real lights, and the rest emissive flames', () => {
    const n = CONFIG.lighting.maxPointLights + 4;
    const { rig, result } = build(n);
    expect(ofType(rig, THREE.PointLight).length).toBe(CONFIG.lighting.maxPointLights);
    expect(result.lit.length).toBe(CONFIG.lighting.maxPointLights);
    expect(result.emissiveOnly.length).toBe(4);
    expect(rig.emissiveFlames?.count).toBe(4);
  });

  it('has no emissive flames when every candle is lit', () => {
    const { rig } = build(3);
    expect(rig.emissiveFlames).toBeNull();
  });

  it('keeps shadow casters within the configured limit and map size', () => {
    for (const shadowCandle of [false, true]) {
      const { rig } = build(6, shadowCandle);
      const casters = rig.ownedLights.filter((l) => l.castShadow);
      expect(casters.length).toBeLessThanOrEqual(CONFIG.lighting.maxShadowLights);
      for (const c of casters) {
        const s = (c as THREE.PointLight | THREE.SpotLight).shadow;
        expect(s.mapSize.x).toBe(CONFIG.lighting.shadowMapSize);
        expect(s.mapSize.y).toBe(CONFIG.lighting.shadowMapSize);
      }
    }
  });

  it('flickers candles inside the configured range, stepped by the clock', () => {
    const { rig } = build(3);
    const candles = ofType(rig, THREE.PointLight);
    rig.update(1);
    const first = candles.map((l) => l.intensity);
    for (const [i, l] of candles.entries()) {
      expect(l.intensity).toBe(CONFIG.lighting.candleIntensity * flickerFactor(tickOf(1), i));
      expect(l.intensity / CONFIG.lighting.candleIntensity).toBeGreaterThanOrEqual(CONFIG.flicker.min);
      expect(l.intensity / CONFIG.lighting.candleIntensity).toBeLessThanOrEqual(CONFIG.flicker.max);
    }
    rig.update(1); // same step, same values
    expect(candles.map((l) => l.intensity)).toEqual(first);
  });

  it('supports setMood("calm")', () => {
    const { rig } = build(1);
    rig.setMood('calm');
    expect(rig.currentMood).toBe('calm');
  });

  it('dispose removes every light, target and flame, and is idempotent', () => {
    const { scene, rig } = build(CONFIG.lighting.maxPointLights + 2, true);
    expect(scene.children.length).toBeGreaterThan(0);
    rig.dispose();
    expect(scene.children.length).toBe(0);
    expect(rig.ownedLights.length).toBe(0);
    expect(() => rig.dispose()).not.toThrow();
    expect(() => rig.update(2)).not.toThrow();
  });
});
