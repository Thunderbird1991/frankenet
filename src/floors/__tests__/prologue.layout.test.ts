import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../engine/config';
import { PROMPTS } from '../../engine/strings';
import { PROLOGUE_FRANKENSTEIN, PROLOGUE_FRANKENSTEIN_COLLIDER, PROLOGUE_LAYOUT as L, WORKBENCH_COLLIDER } from '../prologue/layout';
import { FRANKENSTEIN_MODEL_SIZE } from '../prologue/prologueModels';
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
    // The spawn is in no zone, so no trigger-enter fires at start.
    for (const zone of L.zones) {
      const b = zoneBounds(zone);
      expect(sx >= b.minX && sx <= b.maxX && sz >= b.minZ && sz <= b.maxZ).toBe(false);
    }
  });

  describe('the patient (prologue-frankenstein)', () => {
    type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
    const overlaps = (a: Box, b: Box): boolean => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
    const patient = PROLOGUE_FRANKENSTEIN_COLLIDER;
    const doorSpec = byName('crypt-door');
    const doorBox: Box = doorSpec
      ? {
          minX: doorSpec.position[0] - doorSpec.size[0] / 2,
          maxX: doorSpec.position[0] + doorSpec.size[0] / 2,
          minZ: doorSpec.position[2] - doorSpec.size[2] / 2,
          maxZ: doorSpec.position[2] + doorSpec.size[2] / 2,
        }
      : { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    const zone = L.zones.find((z) => z.name === 'crypt-door-zone');

    it('is 2.5 m tall, and the height (not the width or depth) sets the model scale', () => {
      expect(PROLOGUE_FRANKENSTEIN.height).toBe(2.5);
      // The model's own size from the file: 0.671 wide, 1.0 tall, 0.368 deep.
      const [w, h, d] = FRANKENSTEIN_MODEL_SIZE;
      const scales = [w / 0.671, h / 1.0, d / 0.368];
      expect(Math.min(...scales)).toBeCloseTo(h / 1.0, 6);
    });

    it('stands on the floor, against the north wall, inside the room', () => {
      expect(PROLOGUE_FRANKENSTEIN.position[1]).toBe(0);
      expect(patient.minZ).toBeGreaterThanOrEqual(-L.room.depth / 2);
      expect(patient.minZ - -L.room.depth / 2).toBeLessThan(0.1);
      expect(patient.minX).toBeGreaterThanOrEqual(-L.room.width / 2);
      expect(patient.maxX).toBeLessThanOrEqual(L.room.width / 2);
      expect(PROLOGUE_FRANKENSTEIN.height).toBeLessThan(L.room.height);
    });

    it('does not touch the door, its trigger zone, the workbench, the heart machine or any wall', () => {
      expect(overlaps(patient, doorBox)).toBe(false);
      expect(zone).toBeDefined();
      if (zone) expect(overlaps(patient, zoneBounds(zone))).toBe(false);
      expect(overlaps(patient, WORKBENCH_COLLIDER)).toBe(false);
      for (const c of allColliders(L)) expect(overlaps(patient, c), c.id).toBe(false);
    });

    it('leaves the path from the spawn to the door zone clear, with room for the player', () => {
      expect(zone).toBeDefined();
      if (!zone) return;
      const [sx, , sz] = L.spawn.position;
      const [zx, , zz] = zone.center;
      for (let i = 0; i <= 50; i++) {
        const t = i / 50;
        const x = sx + (zx - sx) * t;
        const z = sz + (zz - sz) * t;
        expect(circleOverlapsBox(x, z, CONFIG.player.radius, patient)).toBe(false);
      }
      // The door itself is reachable: a player standing in front of the leaf is not touching the patient.
      expect(circleOverlapsBox(doorSpec?.position[0] ?? 3, -3.2, CONFIG.player.radius, patient)).toBe(false);
    });

    it('has no hanging cable in his footprint', () => {
      const cables = L.instanced.find((g) => g.name === 'hanging-cables');
      for (const c of cables?.items ?? []) {
        const inside =
          c.position[0] > patient.minX - 0.1 && c.position[0] < patient.maxX + 0.1 && c.position[2] > patient.minZ - 0.1 && c.position[2] < patient.maxZ + 0.1;
        expect(inside).toBe(false);
      }
    });
  });

  it('contains no telemetry-looking text', () => {
    const text = JSON.stringify(L.props.map((p) => [p.name, p.prompt, p.lockedPrompt]));
    expect(text).not.toMatch(/AS\d+|\d+\.\d+\.\d+\.\d+|\bms\b|%/);
  });
});
