import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../engine/config';
import { PROMPTS } from '../../engine/strings';
import { PROLOGUE_LAYOUT as L } from '../prologue/layout';
import { allColliders, circleOverlapsBox, zoneBounds } from '../shared/layoutColliders';

const byName = (n: string) => L.props.find((p) => p.name === n);

describe('Prologue layout', () => {
  it('is a 10 x 8 room with a 3.2 m ceiling', () => {
    expect(L.id).toBe('prologue');
    expect(L.room).toEqual({ width: 10, depth: 8, height: 3.2 });
  });

  it('has the heart machine at the centre as an interactable hero prop', () => {
    const m = byName('heart-machine');
    expect(m).toBeDefined();
    expect(m?.hero).toBe(true);
    expect(m?.solid).toBe(true);
    expect(m?.prompt).toBe(PROMPTS.rewireHeart);
    expect(m?.position[0]).toBe(0);
    expect(m?.position[2]).toBe(0);
  });

  it('has a zone extending 1.5 m beyond the machine footprint', () => {
    const m = byName('heart-machine');
    const zone = L.zones.find((z) => z.name === 'heart-machine-zone');
    expect(zone).toBeDefined();
    if (!m || !zone) return;
    const b = zoneBounds(zone);
    expect(b.maxX - (m.position[0] + m.size[0] / 2)).toBeCloseTo(1.5, 9);
    expect(b.maxZ - (m.position[2] + m.size[2] / 2)).toBeCloseTo(1.5, 9);
    expect(m.position[0] - m.size[0] / 2 - b.minX).toBeCloseTo(1.5, 9);
    expect(m.position[2] - m.size[2] / 2 - b.minZ).toBeCloseTo(1.5, 9);
  });

  it('has a locked crypt door that blocks its doorway with a collider and a locked prompt', () => {
    const d = byName('crypt-door');
    expect(d?.kind).toBe('door');
    expect(d?.locked).toBe(true);
    expect(d?.solid).toBe(true);
    expect(d?.lockedPrompt).toBe(PROMPTS.cryptDoorLocked);
    expect(allColliders(L).some((c) => c.id === 'crypt-door')).toBe(true);
  });

  it('has four wall colliders', () => {
    expect(L.colliders.map((c) => c.id).sort()).toEqual(['wall-east', 'wall-north', 'wall-south', 'wall-west']);
  });

  it('has at least 6 candles and hanging cables as instanced groups', () => {
    expect(L.candles.length).toBeGreaterThanOrEqual(6);
    const candles = L.instanced.find((g) => g.name === 'candles');
    const cables = L.instanced.find((g) => g.name === 'hanging-cables');
    expect(candles?.items.length).toBe(L.candles.length);
    expect(cables?.items.length).toBeGreaterThan(0);
    expect(L.candles.length).toBeLessThanOrEqual(CONFIG.lighting.maxPointLights);
  });

  it('spawns opposite the machine, facing it, and outside every expanded collider', () => {
    const m = byName('heart-machine');
    const [sx, , sz] = L.spawn.position;
    expect(m).toBeDefined();
    // Yaw 0 looks toward -Z. The machine is at -Z of the spawn and the spawn is at the south end.
    expect(L.spawn.yaw).toBe(0);
    expect(sz).toBeGreaterThan(0);
    expect(sz).toBeGreaterThan(L.room.depth / 2 - 2);
    expect(m && m.position[2] < sz).toBe(true);
    for (const c of allColliders(L)) {
      expect(circleOverlapsBox(sx, sz, CONFIG.player.radius, c)).toBe(false);
    }
    // The spawn is not inside the machine zone, so it does not fire trigger-enter at start.
    const zone = L.zones[0];
    if (zone) {
      const b = zoneBounds(zone);
      expect(sx >= b.minX && sx <= b.maxX && sz >= b.minZ && sz <= b.maxZ).toBe(false);
    }
  });

  it('contains no telemetry-looking text', () => {
    const text = JSON.stringify(L.props.map((p) => [p.name, p.prompt, p.lockedPrompt]));
    expect(text).not.toMatch(/AS\d+|\d+\.\d+\.\d+\.\d+|\bms\b|%/);
  });
});
