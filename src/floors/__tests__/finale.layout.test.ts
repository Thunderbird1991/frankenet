import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../engine/config';
import { PROMPTS } from '../../engine/strings';
import { FINALE_CONFIG } from '../finale/config';
import {
  FINALE_LAYOUT as L,
  PULSE_AMPLITUDE,
  chestPulse,
} from '../finale/layout';
import { allColliders, circleOverlapsBox, zoneBounds } from '../shared/layoutColliders';

const byName = (n: string) => L.props.find((p) => p.name === n);

describe('Finale layout', () => {
  it('is a 14 x 12 room with a 4 m ceiling', () => {
    expect(L.id).toBe('finale');
    expect(L.room).toEqual({ width: 14, depth: 12, height: 4 });
  });

  it('has the operating table with a collider and a hero monster about 2 m long on it', () => {
    const t = byName('operating-table');
    const m = byName('monster');
    expect(t?.solid).toBe(true);
    expect(m?.hero).toBe(true);
    const length = Math.max(m?.size[0] ?? 0, m?.size[2] ?? 0);
    expect(length).toBeGreaterThanOrEqual(1.8);
    expect(length).toBeLessThanOrEqual(2.2);
    expect((m?.position[1] ?? 0) - (m?.size[1] ?? 0) / 2).toBeGreaterThanOrEqual((t?.size[1] ?? 1) - 1e-9);
  });

  it('has racks and rack cables as two instanced groups with one cable per rack', () => {
    const racks = L.instanced.find((g) => g.name === 'server-racks');
    const cables = L.instanced.find((g) => g.name === 'rack-cables');
    expect(racks?.items.length).toBeGreaterThan(0);
    expect(cables?.items.length).toBe(racks?.items.length);
    expect(L.instanced.length).toBe(2);
  });

  it('has a hero CRT, a lectern with a grimoire prompt, and the exorcism lever', () => {
    expect(byName('crt-oscilloscope')?.hero).toBe(true);
    expect(byName('lectern')).toBeDefined();
    expect(byName('grimoire')?.prompt).toBe(PROMPTS.openGrimoire);
    expect(PROMPTS.openGrimoire).toBe('Open the Grimoire');
    const lever = byName('exorcism-lever');
    expect(lever?.hero).toBe(true);
    expect(lever?.prompt).toBe(PROMPTS.pullLever);
    expect(PROMPTS.pullLever).toBe('Pull the lever');
  });

  it('starts the grimoire and the lever locked, with their locked prompts and a lever hold', () => {
    const grimoire = byName('grimoire');
    const lever = byName('exorcism-lever');
    expect(grimoire?.locked).toBe(true);
    expect(grimoire?.lockedPrompt).toBe(PROMPTS.grimoireLocked);
    expect(PROMPTS.grimoireLocked).toBe('The book will not open yet');
    expect(lever?.locked).toBe(true);
    expect(lever?.lockedPrompt).toBe(PROMPTS.leverLocked);
    expect(PROMPTS.leverLocked).toBe('Choose why the route is cursed first');
    expect(lever?.holdSeconds).toBe(FINALE_CONFIG.lever.holdSeconds);
  });

  it('has three straps, two eyes and a CRT screen as decorative props', () => {
    for (const n of ['strap-1', 'strap-2', 'strap-3', 'monster-eye-l', 'monster-eye-r', 'crt-screen']) {
      const p = byName(n);
      expect(p, n).toBeDefined();
      expect(p?.hero).toBe(false);
      expect(p?.solid).toBe(false);
      expect(p?.prompt).toBeUndefined();
    }
    const zs = ['strap-1', 'strap-2', 'strap-3'].map((n) => byName(n)?.position[2] ?? NaN);
    expect(zs).toEqual([...zs].sort((a, b) => a - b));
    const crt = byName('crt-oscilloscope');
    const screen = byName('crt-screen');
    // The screen sits on the front face of the CRT block.
    expect((screen?.position[2] ?? 0) + (screen?.size[2] ?? 0) / 2).toBeGreaterThanOrEqual(
      (crt?.position[2] ?? 0) + (crt?.size[2] ?? 0) / 2 - 1e-9,
    );
  });

  it('has the lectern and lever zones', () => {
    expect(L.zones.map((z) => z.name).sort()).toEqual(['lectern-zone', 'lever-zone']);
  });

  it('has no door, and no prop is a door', () => {
    expect(L.props.some((p) => p.kind === 'door')).toBe(false);
    expect(L.props.some((p) => /door/.test(p.name))).toBe(false);
  });

  it('spawns at the entrance facing the table, outside every expanded collider and zone', () => {
    const [sx, , sz] = L.spawn.position;
    expect(L.spawn.yaw).toBe(0);
    expect(sz).toBeGreaterThan(0);
    for (const c of allColliders(L)) expect(circleOverlapsBox(sx, sz, CONFIG.player.radius, c)).toBe(false);
    for (const z of L.zones) {
      const b = zoneBounds(z);
      expect(sx >= b.minX && sx <= b.maxX && sz >= b.minZ && sz <= b.maxZ).toBe(false);
    }
  });
});

describe('chest pulse', () => {
  it('stays within the configured amplitude', () => {
    for (let t = 0; t < 10; t += 1 / CONFIG.stopMotion.fps) {
      const s = chestPulse(t, false);
      expect(Math.abs(s - 1)).toBeLessThanOrEqual(PULSE_AMPLITUDE + 1e-12);
    }
  });

  it('is off under reduced motion', () => {
    for (const t of [0, 0.5, 1.7, 100]) expect(chestPulse(t, true)).toBe(1);
  });
});
