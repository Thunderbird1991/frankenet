import * as THREE from 'three';
import type { FloorModule } from '../../engine/floorContext';
import { BlockBuilder } from '../shared/blocks';
import { CHEST_POS, CHEST_SIZE, FINALE_COLORS, FINALE_LAYOUT, chestPulse } from './layout';

/**
 * Finale (Operating Theater) greybox. No exit door, no RIS Live, no RPKI data, no Grimoire overlay.
 * The `exorcism-lever` calls ctx.completeGame(). That is a stub: the later Finale spec
 * replaces it with the real exorcism.
 */
export function createFinale(): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let chest: THREE.Mesh | null = null;
  let clock: { time: number } | null = null;
  let reducedMotion = false;
  let off: (() => void) | null = null;
  const layout = FINALE_LAYOUT;

  return {
    layout,
    mount(_scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      reducedMotion = ctx.reducedMotion;
      const b = new BlockBuilder(ctx);
      const c = FINALE_COLORS;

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
        b.block(spec, color);
      }

      // The chest sits on the monster and carries the pulse. It is decoration, not a prop.
      // It does not cast a shadow itself: only hero props do, and the monster already does.
      chest = b.visualBox('monster-chest', CHEST_POS, CHEST_SIZE, c.chest, false);

      // Racks and their cables: two InstancedMeshes, each with one shared geometry.
      const unit = ctx.scope.geometry(new THREE.BoxGeometry(1, 1, 1));
      for (const group of layout.instanced) {
        if (group.name === 'server-racks') b.instanced(group.name, unit, b.material(c.rack), group.items);
        else if (group.name === 'rack-cables') b.instanced(group.name, unit, b.material(c.cable), group.items);
      }

      // Stub: the lever completes the game. The later Finale spec replaces this.
      off = ctx.events.on('interact', ({ name }) => {
        if (name === 'exorcism-lever') ctx.completeGame();
      });

      ctx.rig.build({ candles: layout.candles, spawn: layout.spawn.position, room: layout.room });
    },

    /** Chest pulse, stepped by the Stop_Motion_Clock. Off under reduced motion. */
    update() {
      if (!chest || !clock) return;
      const s = chestPulse(clock.time, reducedMotion);
      chest.scale.set(s, s, s);
    },

    dispose() {
      off?.();
      off = null;
      chest = null;
      clock = null;
      scope?.disposeAll();
    },
  };
}
