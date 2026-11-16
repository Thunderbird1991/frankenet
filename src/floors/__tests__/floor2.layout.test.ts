import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../engine/config';
import { EngineEvents } from '../../engine/events';
import { Registry } from '../../engine/registry';
import { SceneManager } from '../../engine/sceneManager';
import { StopMotionClock } from '../../engine/stopMotion';
import { PROMPTS } from '../../engine/strings';
import { createFloor2, setFlameHeight } from '../floor2';
import {
  FLAME_MAX_HEIGHT,
  FLOOR2_LAYOUT as L,
  SIGNAL_CANDLE_NAMES,
  clampNormalised,
  flameHeightMetres,
} from '../floor2/layout';
import { allColliders, circleOverlapsBox, zoneBounds } from '../shared/layoutColliders';

const byName = (n: string) => L.props.find((p) => p.name === n);

describe('Floor 2 layout', () => {
  it('is a 12 x 10 room with a 3.6 m ceiling', () => {
    expect(L.id).toBe('floor2');
    expect(L.room).toEqual({ width: 12, depth: 10, height: 3.6 });
  });

  it('has a hero ouija table with a 3 x 2 top and a collider, and a hero planchette on it', () => {
    const t = byName('ouija-table');
    const p = byName('planchette');
    expect(t?.hero).toBe(true);
    expect(t?.solid).toBe(true);
    expect(t?.size[0]).toBe(3);
    expect(t?.size[2]).toBe(2);
    expect(p?.hero).toBe(true);
    expect(p && t && p.position[1]).toBeGreaterThanOrEqual((t?.position[1] ?? 0) + (t?.size[1] ?? 0) / 2);
  });

  it('has a solid side table and three tarot cards with the card names as prompts', () => {
    expect(byName('side-table')?.solid).toBe(true);
    expect(byName('tarot-power')?.prompt).toBe(PROMPTS.tarotPower);
    expect(byName('tarot-firewall')?.prompt).toBe(PROMPTS.tarotFirewall);
    expect(byName('tarot-bgp')?.prompt).toBe(PROMPTS.tarotBgp);
    expect(PROMPTS.tarotPower).toBe('The Power Cut');
    expect(PROMPTS.tarotFirewall).toBe('The Firewall');
    expect(PROMPTS.tarotBgp).toBe('The Broken Route');
  });

  it('has three signal candles', () => {
    expect([...SIGNAL_CANDLE_NAMES]).toEqual(['candle-bgp', 'candle-probing', 'candle-telescope']);
    for (const n of SIGNAL_CANDLE_NAMES) expect(byName(n)).toBeDefined();
  });

  it('has an ouija zone extending 1.2 m beyond the table', () => {
    const t = byName('ouija-table')!;
    const z = L.zones.find((x) => x.name === 'ouija-zone')!;
    const b = zoneBounds(z);
    expect(b.maxX - (t.position[0] + t.size[0] / 2)).toBeCloseTo(1.2, 9);
    expect(b.maxZ - (t.position[2] + t.size[2] / 2)).toBeCloseTo(1.2, 9);
  });

  it('has a locked finale door with the sealed prompt', () => {
    const d = byName('finale-door');
    expect(d?.kind).toBe('door');
    expect(d?.locked).toBe(true);
    expect(d?.solid).toBe(true);
    expect(d?.lockedPrompt).toBe(PROMPTS.finaleDoorLocked);
  });

  it('spawns at the entrance facing the table, outside every expanded collider and the zone', () => {
    const [sx, , sz] = L.spawn.position;
    expect(L.spawn.yaw).toBe(0);
    expect(sz).toBeGreaterThan(0);
    for (const c of allColliders(L)) expect(circleOverlapsBox(sx, sz, CONFIG.player.radius, c)).toBe(false);
    for (const z of L.zones) {
      const zb = zoneBounds(z);
      expect(sx >= zb.minX && sx <= zb.maxX && sz >= zb.minZ && sz <= zb.maxZ).toBe(false);
    }
  });
});

describe('setFlameHeight', () => {
  it('clamps the normalised value to 0..1', () => {
    expect(clampNormalised(-3)).toBe(0);
    expect(clampNormalised(7)).toBe(1);
    expect(clampNormalised(0.4)).toBe(0.4);
    expect(clampNormalised(Number.NaN)).toBe(0);
    expect(flameHeightMetres(99)).toBe(FLAME_MAX_HEIGHT);
    expect(flameHeightMetres(-99)).toBe(flameHeightMetres(0));
    expect(flameHeightMetres(0.5)).toBeLessThan(flameHeightMetres(1));
  });

  it('does nothing when Floor 2 is not mounted', () => {
    expect(() => setFlameHeight('candle-bgp', 0.5)).not.toThrow();
  });

  it('scales the mounted flame, clamps out-of-range input, and keeps the point light count within the limit', async () => {
    const scene = new THREE.Scene();
    const manager = new SceneManager({
      scene,
      camera: new THREE.PerspectiveCamera(),
      clock: new StopMotionClock(),
      registry: new Registry(),
      events: new EngineEvents(),
      dev: false,
      floors: { floor2: createFloor2 },
    });
    expect((await manager.goTo('floor2')).ok).toBe(true);

    const flame = scene.getObjectByName('flame-bgp') as THREE.Mesh;
    expect(flame).toBeDefined();
    setFlameHeight('candle-bgp', 0.5);
    expect(flame.scale.y).toBeCloseTo(flameHeightMetres(0.5), 9);
    setFlameHeight('candle-bgp', 42);
    expect(flame.scale.y).toBe(FLAME_MAX_HEIGHT);
    setFlameHeight('candle-bgp', -42);
    expect(flame.scale.y).toBe(flameHeightMetres(0));

    let points = 0;
    scene.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight) points++;
    });
    expect(points).toBeLessThanOrEqual(CONFIG.lighting.maxPointLights);
    expect(points).toBeGreaterThanOrEqual(SIGNAL_CANDLE_NAMES.length);

    manager.disposeCurrent();
    expect(() => setFlameHeight('candle-bgp', 1)).not.toThrow();
    expect(scene.children.length).toBe(0);
  });
});
