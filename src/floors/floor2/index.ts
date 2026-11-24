import * as THREE from 'three';
import { CONFIG } from '../../engine/config';
import type { FloorModule } from '../../engine/floorContext';
import { PALETTE } from '../../engine/palette';
import { BlockBuilder } from '../shared/blocks';
import {
  CANDLE_BODY,
  FLAME_MAX_HEIGHT,
  FLOOR2_COLORS,
  FLOOR2_LAYOUT,
  PLANCHETTE_BASE,
  ROOM_CANDLES,
  SIGNAL_CANDLE_NAMES,
  SIGNAL_FLAME_POS,
  flameHeightMetres,
  type SignalCandleName,
} from './layout';

export type { SignalCandleName };

interface Flame {
  mesh: THREE.Mesh;
  baseY: number;
}

/** Flame meshes of the mounted Floor 2. Empty when it is not mounted. */
const flames = new Map<SignalCandleName, Flame>();

/**
 * Sets the height of a signal candle flame. `normalised` is clamped to 0..1.
 * A later spec drives this from data. Does nothing when Floor 2 is not mounted.
 */
export function setFlameHeight(name: SignalCandleName, normalised: number): void {
  const f = flames.get(name);
  if (!f) return;
  const h = flameHeightMetres(normalised);
  f.mesh.scale.y = h; // the flame geometry is 1 m tall
  f.mesh.position.y = f.baseY + h / 2;
}

/** Floor 2 (Seance Ward) greybox. No IODA handling, verdict or card placement logic. */
export function createFloor2(): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let planchette: THREE.Object3D | null = null;
  let clock: { time: number } | null = null;
  const layout = FLOOR2_LAYOUT;

  return {
    layout,
    mount(_scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      flames.clear();
      const b = new BlockBuilder(ctx);
      const c = FLOOR2_COLORS;

      b.roomShell(
        layout.room,
        { floor: c.floor, wall: c.wall, ceiling: c.ceiling },
        layout.props.filter((p) => p.kind === 'door'),
      );
      b.registerLayoutBasics(layout);

      for (const spec of layout.props) {
        if (spec.kind === 'door') b.door(spec, c.door, { exit: true, zone: 'finale-door-zone' });
        else if (spec.name === 'planchette') planchette = b.block(spec, c.planchette).mesh;
        else if (spec.name.startsWith('tarot')) b.block(spec, c.tarot);
        else if (spec.name.startsWith('candle')) b.block(spec, c.candle);
        else b.block(spec, c.table);
      }

      // One flame per signal candle, with its own point light registered with the rig.
      const flameGeo = ctx.scope.geometry(new THREE.ConeGeometry(0.05, 1, 8));
      const flameMat = b.material(PALETTE.amberCandle);
      for (const name of SIGNAL_CANDLE_NAMES) {
        const pos = SIGNAL_FLAME_POS[name];
        const baseY = CANDLE_BODY[1];
        const mesh = new THREE.Mesh(flameGeo, flameMat);
        mesh.name = `flame-${name.slice('candle-'.length)}`;
        mesh.position.set(pos[0], baseY + FLAME_MAX_HEIGHT / 2, pos[2]);
        mesh.scale.y = FLAME_MAX_HEIGHT;
        ctx.scope.object(mesh);
        flames.set(name, { mesh, baseY });

        const light = new THREE.PointLight(
          PALETTE.amberCandle,
          CONFIG.lighting.candleIntensity,
          CONFIG.lighting.candleDistance,
          CONFIG.lighting.candleDecay,
        );
        light.name = `light-${name}`;
        light.position.set(pos[0], pos[1] + FLAME_MAX_HEIGHT, pos[2]);
        ctx.rig.addCandleLight(light);
      }

      // Room candles light through the rig. With the three signal lights the floor stays at
      // 7 point lights, under the limit of 8.
      ctx.rig.build({ candles: ROOM_CANDLES, spawn: layout.spawn.position, room: layout.room });
    },

    /** Planchette idle sway. Reads the stepped Stop_Motion_Clock, never raw frame time. */
    update() {
      if (!planchette || !clock) return;
      const t = clock.time;
      planchette.position.x = PLANCHETTE_BASE[0] + Math.sin(t * 0.9) * 0.25;
      planchette.position.z = PLANCHETTE_BASE[2] + Math.sin(t * 0.7 + 1) * 0.15;
      planchette.rotation.y = Math.sin(t * 1.3) * 0.3;
    },

    dispose() {
      flames.clear();
      planchette = null;
      clock = null;
      scope?.disposeAll();
    },
  };
}
