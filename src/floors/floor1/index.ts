import * as THREE from 'three';
import type { Door } from '../../engine/door';
import type { FloorModule } from '../../engine/floorContext';
import { BlockBuilder } from '../shared/blocks';
import type { Vec3 } from '../types';
import { Floor1Controller } from './controller';
import type { Floor1Deps } from './deps';
import {
  ARCH_LINTEL,
  CORRIDORS,
  CORRIDOR_X,
  FLOOR1_COLORS,
  FLOOR1_EXTENT,
  FLOOR1_LAYOUT,
  HALL_SCONCES,
  LANTERN_NAMES,
  LANTERN_SIZE,
  NORTH_Z,
  locate,
  type CorridorLetter,
} from './layout';
import { Floor1Visuals } from './visuals';

const ZONE = /^target-zone-([abc])$/;

/**
 * Floor 1 (Routing Labyrinth). Without `deps` it is the inert greybox: no traceroute call, no hop card, no scoring.
 * With `deps` the Floor1Controller drives the floor and Floor1Visuals shows the real traceroute.
 * Walls are drawn from the collider list, so what you see is what blocks you.
 */
export function createFloor1(deps?: Floor1Deps): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let clock: { time: number } | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  const facing = new THREE.Vector3(); // reused each frame
  let controller: Floor1Controller | null = null;
  let visuals: Floor1Visuals | null = null;
  let offs: Array<() => void> = [];
  const layout = FLOOR1_LAYOUT;

  return {
    layout,
    mount(scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      camera = ctx.camera;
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
      // The far end of each corridor has an opening and a dark passage behind its exit door.
      const isEnd = (id: string): boolean => id.startsWith('corridor-end-');
      b.doorways(
        'corridor-end',
        layout.colliders
          .filter((col) => isEnd(col.id))
          .map((col) => ({ x0: col.minX, x1: col.maxX, z: (col.minZ + col.maxZ) / 2, t: col.maxZ - col.minZ })),
        h,
        layout.props.filter((p) => p.kind === 'door'),
        c.wall,
      );
      for (const col of layout.colliders) {
        if (isEnd(col.id)) continue;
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

      const doors = new Map<CorridorLetter, Door>();
      const doorMeshes = new Map<CorridorLetter, THREE.Object3D>();
      const signs = new Map<CorridorLetter, THREE.Object3D>();
      for (const spec of layout.props) {
        const letter = spec.name.slice(-1) as CorridorLetter;
        if (spec.kind === 'door') {
          // With deps the door stays locked until the player is in that corridor. An unlocked exit door
          // ends the floor through the SceneManager when its target zone is entered.
          const door = b.door(deps ? { ...spec, locked: true } : spec, c.door, { exit: true, zone: `target-zone-${letter}` });
          doors.set(letter, door);
          const mesh = scene.getObjectByName(spec.name);
          if (mesh) doorMeshes.set(letter, mesh);
        } else if (spec.name.startsWith('route-sign')) signs.set(letter, b.block(spec, c.sign).mesh);
        else if (spec.name === 'packet-ghost') b.block(spec, c.ghost);
        else b.block(spec, c.door);
      }

      if (!deps) {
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
        return;
      }

      const vis = new Floor1Visuals({ ctx, builder: b, doors, signs, doorMeshes, wallHeight: h, scene });
      const ctl = new Floor1Controller(deps, vis);
      visuals = vis;
      controller = ctl;
      offs.push(
        ctx.events.on('trigger-enter', ({ zone }) => {
          const m = ZONE.exec(zone);
          if (m) ctl.reachDoor(m[1] as CorridorLetter);
        }),
      );
      // Only the hall sconces go through the rig. The lantern lights were added by Floor1Visuals above and are
      // placed at the real lantern positions, so the old greybox candle positions are not used here.
      ctx.rig.build({ candles: HALL_SCONCES, spawn: layout.spawn.position, room: layout.room });
      ctl.mount();
    },

    update() {
      if (!controller || !visuals || !clock || !camera || !deps) return;
      // Judge Tour: the script moves the camera on the injected clock. Zone entry then ends the floor as usual.
      controller.tick(deps.now());
      const pose = controller.tourPose;
      if (pose) {
        camera.position.x = pose.x;
        camera.position.z = pose.z;
      }
      const { x, z } = camera.position;
      // The engine has no zone-leave event, so the corridor is read from the player position every frame.
      const where = locate(x, z);
      if (where === 'hall') {
        if (controller.phase === 'corridor') controller.leaveCorridor();
      } else if (where !== null && controller.phase === 'hall') {
        controller.enterCorridor(where);
      }
      // The card and the near-lantern lines follow what the player looks at, not just what is close.
      camera.getWorldDirection(facing);
      const len = Math.hypot(facing.x, facing.z);
      controller.setNearest(visuals.nearest(x, z, len > 1e-6 ? { x: facing.x / len, z: facing.z / len } : undefined));
      visuals.update(clock.time);
      visuals.followPlayer(x, z);
    },

    dispose() {
      controller?.dispose();
      controller = null;
      for (const off of offs) off();
      offs = [];
      visuals?.dispose();
      visuals = null;
      clock = null;
      camera = null;
      scope?.disposeAll();
    },
  };
}
