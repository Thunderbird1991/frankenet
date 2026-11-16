import * as THREE from 'three';
import type { FloorModule } from '../../engine/floorContext';
import { BlockBuilder } from '../shared/blocks';
import type { Vec3 } from '../types';
import {
  ARCH_LINTEL,
  CORRIDORS,
  CORRIDOR_X,
  FLOOR1_COLORS,
  FLOOR1_EXTENT,
  FLOOR1_LAYOUT,
  LANTERN_NAMES,
  LANTERN_SIZE,
  NORTH_Z,
} from './layout';

/**
 * Floor 1 (Routing Labyrinth) greybox. No traceroute handling, hop cards or scoring.
 * Walls are drawn from the collider list, so what you see is what blocks you.
 */
export function createFloor1(): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  const layout = FLOOR1_LAYOUT;

  return {
    layout,
    mount(_scene, ctx) {
      scope = ctx.scope;
      const b = new BlockBuilder(ctx);
      const c = FLOOR1_COLORS;
      const e = FLOOR1_EXTENT;
      const h = layout.room.height;

      // One floor and one ceiling box for the whole hall and corridors (few draw calls).
      const cx = (e.minX + e.maxX) / 2;
      const cz = (e.minZ + e.maxZ) / 2;
      const w = e.maxX - e.minX;
      const d = e.maxZ - e.minZ;
      b.visualBox('floor', [cx, -0.15, cz], [w, 0.3, d], c.floor);
      b.visualBox('ceiling', [cx, h + 0.15, cz], [w, 0.3, d], c.ceiling);

      b.registerLayoutBasics(layout);
      for (const col of layout.colliders) {
        b.visualBox(
          col.id,
          [(col.minX + col.maxX) / 2, h / 2, (col.minZ + col.maxZ) / 2],
          [col.maxX - col.minX, h, col.maxZ - col.minZ],
          c.wall,
        );
      }
      // Lintels close the top of each archway so it reads as an arch, not a gap in the wall.
      const lintelH = h - ARCH_LINTEL.bottom;
      for (const letter of CORRIDORS) {
        b.visualBox(
          `arch-${letter}`,
          [CORRIDOR_X[letter], ARCH_LINTEL.bottom + lintelH / 2, NORTH_Z - ARCH_LINTEL.depth / 2],
          [ARCH_LINTEL.width, lintelH, ARCH_LINTEL.depth],
          c.wall,
        );
      }

      for (const spec of layout.props) {
        if (spec.kind === 'door') {
          const letter = spec.name.slice(-1);
          b.door(spec, c.door, { exit: true, zone: `target-zone-${letter}` });
        } else if (spec.name.startsWith('route-sign')) b.block(spec, c.sign);
        else if (spec.name === 'packet-ghost') b.block(spec, c.ghost);
        else b.block(spec, c.door);
      }

      // Lanterns: one InstancedMesh for all corridors, one disabled interactable per instance.
      const group = layout.instanced.find((g) => g.name === 'lanterns');
      if (group) {
        const geo = ctx.scope.geometry(new THREE.BoxGeometry(...(LANTERN_SIZE as Vec3)));
        const mesh = b.instanced('lanterns', geo, b.material(c.lantern), group.items);
        LANTERN_NAMES.forEach((name, i) => {
          ctx.registry.addInteractable({
            name,
            object: mesh,
            instanceId: i,
            prompt: '',
            locked: false,
            enabled: false, // registered, but no prompt in the greybox
          });
        });
      }

      ctx.rig.build({ candles: layout.candles, spawn: layout.spawn.position, room: layout.room });
    },
    dispose() {
      scope?.disposeAll();
    },
  };
}
