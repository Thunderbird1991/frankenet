import * as THREE from 'three';
import { CONFIG } from '../../engine/config';
import type { FloorModule } from '../../engine/floorContext';
import { PALETTE } from '../../engine/palette';
import type { Door } from '../../engine/door';
import { BlockBuilder } from '../shared/blocks';
import { Floor2Controller } from './controller';
import type { CardId, Floor2Deps } from './deps';
import { Floor2Visuals } from './visuals';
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

/** Hides a flame (missing signal) or sets its height. */
function setFlameState(name: SignalCandleName, n01: number | null): void {
  const f = flames.get(name);
  if (!f) return;
  f.mesh.visible = n01 !== null;
  if (n01 !== null) setFlameHeight(name, n01);
}

const CARD_OF_MESH: Readonly<Record<string, CardId>> = {
  'tarot-power': 'power-cut',
  'tarot-bgp': 'broken-route',
  'tarot-firewall': 'firewall',
};

/**
 * Floor 2 (Seance Ward). Without `deps` it is the inert greybox: no IODA call, verdict or card placement.
 * With `deps` the Floor2Controller drives the floor and Floor2Visuals shows the real outage case.
 */
export function createFloor2(deps?: Floor2Deps): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let planchette: THREE.Object3D | null = null;
  let clock: { time: number } | null = null;
  let camera: { position: { x: number; z: number } } | null = null;
  let controller: Floor2Controller | null = null;
  let visuals: Floor2Visuals | null = null;
  let offInteract: (() => void) | null = null;
  const layout = FLOOR2_LAYOUT;

  return {
    layout,
    mount(scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      camera = ctx.camera;
      flames.clear();
      const b = new BlockBuilder(ctx);
      const c = FLOOR2_COLORS;
      let door: Door | null = null;
      const cards = new Map<CardId, THREE.Object3D>();

      b.roomShell(
        layout.room,
        { floor: c.floor, wall: c.wall, ceiling: c.ceiling },
        layout.props.filter((p) => p.kind === 'door'),
      );
      b.registerLayoutBasics(layout);

      for (const spec of layout.props) {
        if (spec.kind === 'door') door = b.door(spec, c.door, { exit: true, zone: 'finale-door-zone' });
        else if (spec.name === 'planchette') planchette = b.block(spec, c.planchette).mesh;
        else if (spec.name.startsWith('tarot')) {
          const mesh = b.block(spec, c.tarot).mesh;
          const id = CARD_OF_MESH[spec.name];
          if (id) cards.set(id, mesh);
        } else if (spec.name.startsWith('candle')) b.block(spec, c.candle);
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

      if (deps && planchette && door) {
        const vis = new Floor2Visuals({
          ctx,
          builder: b,
          scene,
          planchette,
          cards,
          door,
          flames: { set: setFlameState },
        });
        const ctl = new Floor2Controller(deps, vis);
        visuals = vis;
        controller = ctl;
        // E at the side table (or one of its cards) reopens the card overlay after Escape closed it.
        offInteract = ctx.events.on('interact', ({ name }) => {
          if (name === 'side-table' || name.startsWith('tarot')) ctl.reopenCards();
        });
        ctl.mount();
      }
    },

    /** Planchette idle sway until a case is shown. Reads the stepped Stop_Motion_Clock, never raw frame time. */
    update() {
      if (!planchette || !clock) return;
      if (controller && visuals && deps) {
        controller.tick(deps.now());
        // Judge Tour: the script walks the camera to the Finale door zone on the injected clock.
        const pose = controller.tourPose;
        if (pose && camera) {
          camera.position.x = pose.x;
          camera.position.z = pose.z;
        }
        visuals.update(clock.time);
        if (visuals.controlsPlanchette) return;
      }
      const t = clock.time;
      planchette.position.x = PLANCHETTE_BASE[0] + Math.sin(t * 0.9) * 0.25;
      planchette.position.z = PLANCHETTE_BASE[2] + Math.sin(t * 0.7 + 1) * 0.15;
      planchette.rotation.y = Math.sin(t * 1.3) * 0.3;
    },

    dispose() {
      offInteract?.();
      offInteract = null;
      controller?.dispose();
      controller = null;
      visuals = null;
      flames.clear();
      planchette = null;
      clock = null;
      camera = null;
      scope?.disposeAll();
    },
  };
}
