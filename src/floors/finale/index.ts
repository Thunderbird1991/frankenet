import * as THREE from 'three';
import type { FloorModule } from '../../engine/floorContext';
import { BlockBuilder } from '../shared/blocks';
import { FinaleController } from './controller';
import type { FinaleDeps } from './deps';
import { CHEST_POS, CHEST_SIZE, FINALE_COLORS, FINALE_LAYOUT } from './layout';
import { FinaleVisuals } from './visuals';

const LEVER = 'exorcism-lever';
const GRIMOIRE = 'grimoire';

/**
 * Finale (Operating Theater). Without `deps` it is the greybox: no controller, no stream, no timer,
 * and the lever stub completes the game. With `deps` the FinaleController drives the whole scene.
 */
export function createFinale(deps?: FinaleDeps): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let clock: { time: number } | null = null;
  let visuals: FinaleVisuals | null = null;
  let controller: FinaleController | null = null;
  let offs: Array<() => void> = [];
  const layout = FINALE_LAYOUT;

  return {
    layout,
    mount(_scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      const b = new BlockBuilder(ctx);
      const c = FINALE_COLORS;
      const meshes = new Map<string, THREE.Mesh>();

      b.roomShell(layout.room, { floor: c.floor, wall: c.wall, ceiling: c.ceiling });
      b.registerLayoutBasics(layout);

      for (const spec of layout.props) {
        const color =
          spec.name === 'monster' ? c.monster
          : spec.name === 'crt-oscilloscope' ? c.crt
          : spec.name === 'lectern' ? c.lectern
          : spec.name === 'grimoire' ? c.grimoire
          : spec.name === 'exorcism-lever' ? c.lever
          : c.table;
        meshes.set(spec.name, b.block(spec, color).mesh);
      }

      // The chest sits on the monster and carries the pulse. It is decoration, not a prop.
      // It does not cast a shadow itself: only hero props do, and the monster already does.
      const chest = b.visualBox('monster-chest', CHEST_POS, CHEST_SIZE, c.chest, false);

      // Racks and their cables: two InstancedMeshes, each with one shared geometry.
      // The cables get their own material, because its emissive carries the glow.
      const unit = ctx.scope.geometry(new THREE.BoxGeometry(1, 1, 1));
      const cableMaterial = ctx.clay({ color: c.cable, emissive: 0x000000 });
      for (const group of layout.instanced) {
        if (group.name === 'server-racks') b.instanced(group.name, unit, b.material(c.rack), group.items);
        else if (group.name === 'rack-cables') b.instanced(group.name, unit, cableMaterial, group.items);
      }

      visuals = new FinaleVisuals({ ctx, meshes, chest, cableMaterial });

      if (!deps) {
        // Greybox lever stub: unlocked, and a pull completes the game.
        visuals.lockGrimoire(false);
        visuals.lockLever(false);
        offs.push(
          ctx.events.on('interact', ({ name }) => {
            if (name === LEVER) ctx.completeGame();
          }),
          ctx.events.on('hold-complete', ({ name }) => {
            if (name === LEVER) ctx.completeGame();
          }),
        );
        ctx.rig.build({ candles: layout.candles, spawn: layout.spawn.position, room: layout.room });
        return;
      }

      const ctl = new FinaleController({ ...deps, completeGame: () => ctx.completeGame() }, visuals);
      controller = ctl;
      offs.push(
        ctx.events.on('interact', ({ name }) => {
          if (name === GRIMOIRE) ctl.openGrimoire();
        }),
        ctx.events.on('hold-start', ({ name }) => {
          if (name === LEVER) ctl.onHold({ kind: 'start' });
        }),
        ctx.events.on('hold-progress', ({ name, progress }) => {
          if (name === LEVER) ctl.onHold({ kind: 'progress', progress });
        }),
        ctx.events.on('hold-cancel', ({ name }) => {
          if (name === LEVER) ctl.onHold({ kind: 'cancel' });
        }),
        ctx.events.on('hold-complete', ({ name }) => {
          if (name === LEVER) ctl.onHold({ kind: 'complete' });
        }),
      );
      // Escape skips the dawn, or the whole Judge Tour in tour mode.
      if (typeof document !== 'undefined') {
        ctx.scope.listener(document, 'keydown', (e) => {
          if ((e as KeyboardEvent).key !== 'Escape') return;
          if (deps.judgeTour()) ctl.skipTour();
          else ctl.skipEnding();
        });
      }

      ctx.rig.build({ candles: layout.candles, spawn: layout.spawn.position, room: layout.room });
      ctl.mount();
    },

    update() {
      if (!clock || !visuals) return;
      if (controller && deps) controller.tick(deps.now());
      visuals.update(clock.time);
    },

    dispose() {
      controller?.dispose();
      controller = null;
      for (const off of offs) off();
      offs = [];
      visuals = null;
      clock = null;
      scope?.disposeAll();
    },
  };
}
