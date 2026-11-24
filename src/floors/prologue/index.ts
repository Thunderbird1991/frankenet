import * as THREE from 'three';
import type { Door } from '../../engine/door';
import type { FloorModule } from '../../engine/floorContext';
import type { TriggerZone } from '../../engine/registry';
import { BlockBuilder } from '../shared/blocks';
import { PrologueController } from './controller';
import type { PrologueDeps } from './deps';
import { CABLE_STUB, CANDLE_STUB, PROLOGUE_COLORS, PROLOGUE_LAYOUT } from './layout';
import { PrologueVisuals } from './visuals';

const HEART = 'heart-machine';
const HEART_ZONE = 'heart-machine-zone';

/**
 * Prologue (Cable Crypt). Without `deps` it is the inert greybox: no board, no strands, no crimp lever, no
 * network call. With `deps` the PrologueController drives the puzzle and the PrologueVisuals show it.
 */
export function createPrologue(deps?: PrologueDeps): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let visuals: PrologueVisuals | null = null;
  let controller: PrologueController | null = null;
  let heartZone: TriggerZone | null = null;
  let clock: { time: number } | null = null;
  let offs: Array<() => void> = [];
  const layout = PROLOGUE_LAYOUT;

  return {
    layout,
    mount(scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      const b = new BlockBuilder(ctx);
      const c = PROLOGUE_COLORS;
      let door: Door | null = null;
      let heart: THREE.Mesh | null = null;

      b.roomShell(
        layout.room,
        { floor: c.floor, wall: c.wall, ceiling: c.ceiling },
        layout.props.filter((p) => p.kind === 'door'),
      );
      b.registerLayoutBasics(layout);

      for (const spec of layout.props) {
        if (spec.kind === 'door') door = b.door(spec, c.door, { exit: true, zone: 'crypt-door-zone', direction: 'up' });
        else {
          const built = b.block(spec, c.machine);
          if (spec.name === HEART) heart = built.mesh;
        }
      }

      const candleGeo = ctx.scope.geometry(
        new THREE.CylinderGeometry(CANDLE_STUB.radius, CANDLE_STUB.radius * 1.2, CANDLE_STUB.height, 8),
      );
      const cableGeo = ctx.scope.geometry(
        new THREE.CylinderGeometry(CABLE_STUB.radius, CABLE_STUB.radius, CABLE_STUB.height, 6),
      );
      for (const group of layout.instanced) {
        if (group.name === 'candles') b.instanced(group.name, candleGeo, b.material(c.candle), group.items);
        else if (group.name === 'hanging-cables') b.instanced(group.name, cableGeo, b.material(c.cable), group.items);
      }

      ctx.rig.build({ candles: layout.candles, spawn: layout.spawn.position, room: layout.room });

      if (!deps || !door || !heart) return; // the greybox

      const vis = new PrologueVisuals({ ctx, heart, door, scene });
      const ctl = new PrologueController(deps, vis);
      vis.setOnDoorOpened(() => ctl.onDoorOpened());
      visuals = vis;
      controller = ctl;
      // The engine has no zone-leave event, so the zone state is read from the registry flag every frame.
      heartZone = ctx.registry.zones.find((z) => z.name === HEART_ZONE) ?? null;
      offs.push(
        ctx.events.on('interact', ({ name }) => {
          if (name === HEART) ctl.interactHeart();
        }),
      );
      ctl.mount();
      deps.floor1Prefetch();
    },

    update() {
      if (!controller || !visuals || !clock || !deps) return;
      controller.setInZone(heartZone?.inside ?? false);
      controller.tick(deps.now());
      visuals.update(clock.time);
    },

    dispose() {
      controller?.dispose();
      controller = null;
      for (const off of offs) off();
      offs = [];
      visuals = null;
      heartZone = null;
      clock = null;
      scope?.disposeAll();
    },
  };
}

/** The inert greybox factory. Kept for existing callers. */
export const createPrologueFloor = (): FloorModule => createPrologue();
