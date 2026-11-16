import * as THREE from 'three';
import type { FloorModule } from '../../engine/floorContext';
import { BlockBuilder } from '../shared/blocks';
import { CABLE_STUB, CANDLE_STUB, PROLOGUE_COLORS, PROLOGUE_LAYOUT } from './layout';

/** Prologue (Cable Crypt) greybox. No puzzle UI, strands, crimp lever or T568B logic. */
export function createPrologueFloor(): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  const layout = PROLOGUE_LAYOUT;

  return {
    layout,
    mount(_scene, ctx) {
      scope = ctx.scope;
      const b = new BlockBuilder(ctx);
      const c = PROLOGUE_COLORS;

      b.roomShell(layout.room, { floor: c.floor, wall: c.wall, ceiling: c.ceiling });
      b.registerLayoutBasics(layout);

      for (const spec of layout.props) {
        if (spec.kind === 'door') b.door(spec, c.door, { exit: true, zone: 'crypt-door-zone' });
        else b.block(spec, c.machine);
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
    },
    dispose() {
      scope?.disposeAll();
    },
  };
}
