import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../engine/config';
import {
  CORRIDORS,
  CORRIDOR_X,
  FLOOR1_LAYOUT as L,
  LANTERNS_PER_CORRIDOR,
  LANTERN_NAMES,
  lanternName,
} from '../floor1/layout';
import { allColliders, circleOverlapsBox, zoneBounds } from '../shared/layoutColliders';

const R = CONFIG.player.radius;

describe('Floor 1 layout', () => {
  it('has a 10 x 8 entrance hall', () => {
    expect(L.id).toBe('floor1');
    expect(L.room.width).toBe(10);
    expect(L.room.depth).toBe(8);
  });

  it('has three corridors 2.5 m wide and 18 m long', () => {
    for (const c of CORRIDORS) {
      const p = L.props.find((x) => x.name === `corridor-${c}`);
      expect(p).toBeDefined();
      expect(p?.size[2]).toBe(18);
    }
    const x = CORRIDORS.map((c) => CORRIDOR_X[c]);
    expect(x[1]! - x[0]!).toBeGreaterThanOrEqual(2.5);
    expect(x[2]! - x[1]!).toBeGreaterThanOrEqual(2.5);
  });

  it('has route signs, a floating hero packet ghost and target doors with zones', () => {
    for (const c of CORRIDORS) {
      expect(L.props.some((p) => p.name === `route-sign-${c}`)).toBe(true);
      expect(L.zones.some((z) => z.name === `target-zone-${c}`)).toBe(true);
    }
    const ghost = L.props.find((p) => p.name === 'packet-ghost');
    expect(ghost?.hero).toBe(true);
    expect(ghost?.position[1]).toBe(1.4);
  });

  it('has 24 unique lantern names, 8 per corridor, numbered from 1', () => {
    expect(LANTERN_NAMES.length).toBe(CORRIDORS.length * LANTERNS_PER_CORRIDOR);
    expect(new Set(LANTERN_NAMES).size).toBe(24);
    expect(LANTERN_NAMES[0]).toBe(lanternName('a', 1));
    expect(LANTERN_NAMES[23]).toBe(lanternName('c', 8));
    const group = L.instanced.find((g) => g.name === 'lanterns');
    expect(group?.items.length).toBe(LANTERN_NAMES.length);
  });

  it('has equally spaced lanterns along each corridor', () => {
    const items = L.instanced.find((g) => g.name === 'lanterns')?.items ?? [];
    for (let c = 0; c < 3; c++) {
      const zs = items.slice(c * 8, c * 8 + 8).map((i) => i.position[2]);
      const gaps = zs.slice(1).map((z, i) => zs[i]! - z);
      for (const g of gaps) expect(g).toBeCloseTo(gaps[0]!, 9);
    }
  });

  it('has unlocked exit doors', () => {
    for (const c of CORRIDORS) {
      const d = L.props.find((p) => p.name === `target-door-${c}`);
      expect(d?.kind).toBe('door');
      expect(d?.locked).toBe(false);
    }
  });

  it('spawns in the hall facing the archways, outside every expanded collider', () => {
    const [sx, , sz] = L.spawn.position;
    expect(Math.abs(sx)).toBeLessThan(L.room.width / 2);
    expect(Math.abs(sz)).toBeLessThan(L.room.depth / 2);
    expect(L.spawn.yaw).toBe(0); // yaw 0 faces -Z, where the north wall archways are
    for (const c of allColliders(L)) expect(circleOverlapsBox(sx, sz, R, c)).toBe(false);
    for (const z of L.zones) {
      const b = zoneBounds(z);
      expect(sx >= b.minX && sx <= b.maxX && sz >= b.minZ && sz <= b.maxZ).toBe(false);
    }
  });

  it('keeps every archway open and every target zone reachable', () => {
    const NORTH_Z = -L.room.depth / 2;
    for (const c of CORRIDORS) {
      const cx = CORRIDOR_X[c];
      // Walk the corridor centre line from the hall to the zone: nothing blocks the player circle.
      const zone = L.zones.find((z) => z.name === `target-zone-${c}`)!;
      const zb = zoneBounds(zone);
      for (let z = 2; z >= zb.maxZ; z -= 0.05) {
        for (const col of allColliders(L)) {
          expect(circleOverlapsBox(cx, z, R, col)).toBe(false);
        }
      }
      // The archway line itself: the full passage (width minus radius on both sides) is free.
      for (let x = cx - 1.25 + R + 0.001; x <= cx + 1.25 - R - 0.001; x += 0.05) {
        for (const col of L.colliders) expect(circleOverlapsBox(x, NORTH_Z - 0.15, R, col)).toBe(false);
      }
    }
  });

  it('seals each corridor so it can only be entered through its archway', () => {
    // A point just inside corridor b but beside the corridor wall must be blocked.
    const b = CORRIDOR_X.b;
    const blocked = (x: number, z: number) => L.colliders.some((c) => circleOverlapsBox(x, z, R, c));
    expect(blocked(b - 1.25 - 0.01, -10)).toBe(true);
    expect(blocked(b + 1.25 + 0.01, -10)).toBe(true);
    expect(blocked(b, -22.1)).toBe(true);
  });
});
