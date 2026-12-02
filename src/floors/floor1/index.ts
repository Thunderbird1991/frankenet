import * as THREE from 'three';
import type { Door } from '../../engine/door';
import type { FloorContext, FloorModule } from '../../engine/floorContext';
import { disposeModel } from '../../engine/glbLoader';
import type { ModelSource } from '../../engine/modelSource';
import { useVertexColors } from '../shared/clayKit';
import { BlockBuilder } from '../shared/blocks';
import type { Vec3 } from '../types';
import { buildArchwayGeometry, buildPlaqueBoardGeometry } from './archwayMesh';
import { beamPlacements, buildBeamGeometry } from './ceilingBeamMesh';
import { Floor1Controller } from './controller';
import { buildCorridorShellGeometry } from './corridorShellMesh';
import { buildDoorGeometry, buildDoorSurroundGeometry } from './corridorDoorMesh';
import type { Floor1Deps } from './deps';
import { createFloor1ModelSource, FLOOR1_ARCHWAY_FILE, instanceArchways } from './floor1Models';
import { buildGhostGeometry } from './ghostMesh';
import {
  CORRIDORS,
  CORRIDOR_WIDTH,
  CORRIDOR_X,
  FLOOR1_COLORS,
  FLOOR1_LAYOUT,
  HALL_SCONCES,
  LANTERN_NAMES,
  LANTERN_SIZE,
  NORTH_Z,
  locate,
  type CorridorLetter,
} from './layout';
import { buildRunnerGeometry } from './runnerMesh';
import { buildSconceGeometry } from './sconceMesh';
import { BLOCK_FACES } from './shellPlan';
import { buildClosureGeometry, buildUnitBlockGeometry, fillInstances, layWall } from './stoneWallMesh';
import { Floor1Visuals } from './visuals';
import { buildWallCablesGeometry } from './wallCablesMesh';

const ZONE = /^target-zone-([abc])$/;

/**
 * Floor 1 (Routing Labyrinth). Without `deps` it is the inert greybox: no traceroute call, no hop card, no scoring.
 * With `deps` the Floor1Controller drives the floor and Floor1Visuals shows the real traceroute.
 * Walls are drawn from the collider list, so what you see is what blocks you.
 */
export interface Floor1Options {
  /** Where the optional archway .glb comes from. Default: the page's own `/assets/models/`, or none outside a browser. */
  models?: ModelSource | null;
}

export function createFloor1(deps?: Floor1Deps, options: Floor1Options = {}): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let clock: { time: number } | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  const facing = new THREE.Vector3(); // reused each frame
  let controller: Floor1Controller | null = null;
  let visuals: Floor1Visuals | null = null;
  let offs: Array<() => void> = [];
  let source: ModelSource | null = null;
  let disposed = false;
  let reduced = false;
  let ghost: THREE.Mesh | null = null;
  let ghostY = 0;
  const layout = FLOOR1_LAYOUT;

  return {
    layout,
    mount(scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      camera = ctx.camera;
      const b = new BlockBuilder(ctx);
      const c = FLOOR1_COLORS;
      const h = layout.room.height;
      reduced = ctx.reducedMotion;
      disposed = false;

      // One clay material with vertex colours serves the merged models. A second plain one serves the instanced
      // stone blocks and beams, whose colour comes from each instance. Both are lit like any clay material.
      const kit = useVertexColors(ctx.clay({ color: 0xffffff }));
      const plain = ctx.clay({ color: 0xffffff });
      const own = <G extends THREE.BufferGeometry>(g: G): G => ctx.scope.geometry(g);
      const skin = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry): THREE.Mesh => {
        mesh.geometry = geometry;
        mesh.material = kit;
        return mesh;
      };
      const isEnd = (id: string): boolean => id.startsWith('corridor-end-');

      b.registerLayoutBasics(layout);

      // Floor, ceiling, backing walls and trim: one merged mesh. The backing boxes are the collider boxes.
      const backing = layout.colliders.filter((col) => !isEnd(col.id));
      const shell = new THREE.Mesh(own(buildCorridorShellGeometry(backing)), kit);
      shell.name = 'floor1-shell';
      shell.receiveShadow = true;
      ctx.scope.object(shell);

      // Stone blocks on every wall face, and wooden beams: one InstancedMesh each.
      const blockGeo = own(buildUnitBlockGeometry());
      const blocks = layWall(BLOCK_FACES, h);
      const blockMesh = new THREE.InstancedMesh(blockGeo, plain, blocks.length);
      blockMesh.name = 'wall-blocks';
      fillInstances(blockMesh, blocks);
      blockMesh.receiveShadow = true;
      blockMesh.computeBoundingSphere();
      ctx.scope.object(blockMesh);
      const beams = beamPlacements();
      const beamMesh = new THREE.InstancedMesh(own(buildBeamGeometry()), plain, beams.length);
      beamMesh.name = 'ceiling-beams';
      fillInstances(beamMesh, beams);
      beamMesh.receiveShadow = true;
      beamMesh.computeBoundingSphere();
      ctx.scope.object(beamMesh);
      const cables = new THREE.Mesh(own(buildWallCablesGeometry()), kit);
      cables.name = 'wall-cables';
      cables.receiveShadow = true;
      ctx.scope.object(cables);

      // Archways (one carved header with pilasters per corridor), door surrounds and hall sconces: instanced.
      const archMesh = b.instanced(
        'archways',
        own(buildArchwayGeometry()),
        kit,
        CORRIDORS.map((letter) => ({ position: [CORRIDOR_X[letter], 0, NORTH_Z] as Vec3 })),
      );
      const doorZ = (letter: CorridorLetter): number => layout.props.find((p) => p.name === `target-door-${letter}`)?.position[2] ?? 0;
      b.instanced(
        'door-surrounds',
        own(buildDoorSurroundGeometry()),
        kit,
        CORRIDORS.map((letter) => ({ position: [CORRIDOR_X[letter], 0, doorZ(letter)] as Vec3 })),
      );
      b.instanced(
        'hall-sconces',
        own(buildSconceGeometry()),
        kit,
        HALL_SCONCES.map((p) => ({ position: p, yaw: p[0] > 0 ? Math.PI : 0 })),
      );

      // The far end of each corridor has an opening and a dark passage behind its exit door.
      b.doorways(
        'corridor-end',
        layout.colliders
          .filter((col) => isEnd(col.id))
          .map((col) => ({ x0: col.minX, x1: col.maxX, z: (col.minZ + col.maxZ) / 2, t: col.maxZ - col.minZ })),
        h,
        layout.props.filter((p) => p.kind === 'door'),
        new THREE.Color(c.wall).multiplyScalar(0.5).getHex(),
      );

      const runnerGeo = own(buildRunnerGeometry());
      const doorGeo = own(buildDoorGeometry());
      const plaqueGeo = own(buildPlaqueBoardGeometry());
      const ghostGeo = own(buildGhostGeometry());
      const closureGeo = own(buildClosureGeometry(CORRIDOR_WIDTH, h));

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
          // The door model replaces the placeholder box's geometry. The mesh, its collider and its interactable stay.
          const mesh = scene.getObjectByName(spec.name);
          if (mesh) {
            skin(mesh as THREE.Mesh, doorGeo);
            doorMeshes.set(letter, mesh);
          }
        } else if (spec.name.startsWith('route-sign')) signs.set(letter, skin(b.block(spec, c.sign).mesh, plaqueGeo));
        else if (spec.name === 'packet-ghost') {
          ghost = skin(b.block(spec, c.ghost).mesh, ghostGeo);
          ghostY = spec.position[1];
        } else if (spec.name.startsWith('corridor-')) skin(b.block(spec, c.door).mesh, runnerGeo);
        else b.block(spec, c.door);
      }

      // Optional archway .glb: replaces the procedural archways when the file exists.
      const models = options.models === undefined ? createFloor1ModelSource() : options.models;
      source = models;
      if (models) void upgradeArchways(models, () => disposed, ctx, archMesh);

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

      const vis = new Floor1Visuals({ ctx, builder: b, doors, signs, doorMeshes, wallHeight: h, scene, closure: { geometry: closureGeo, material: kit } });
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
      // The packet ghost bobs on the stop-motion clock (12 steps a second), so it moves like stop motion.
      if (ghost && clock && !reduced) ghost.position.y = ghostY + 0.04 * Math.sin(clock.time * Math.PI);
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
      disposed = true;
      source?.dispose();
      source = null;
      ghost = null;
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

/**
 * Loads `floor1-archway.glb` once and, when it exists, draws it for all three archways in place of the procedural one.
 * A missing file leaves the procedural archways. Never throws.
 */
async function upgradeArchways(source: ModelSource, isDisposed: () => boolean, ctx: FloorContext, procedural: THREE.InstancedMesh): Promise<void> {
  try {
    const model = await source.load(FLOOR1_ARCHWAY_FILE);
    if (!model) return;
    if (isDisposed()) {
      disposeModel(model);
      return;
    }
    instanceArchways(
      model,
      CORRIDORS.map((letter) => ({ x: CORRIDOR_X[letter], z: NORTH_Z })),
      ctx,
    );
    procedural.visible = false;
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] floor1 archway: ${err instanceof Error ? err.message : String(err)}, keeping the procedural archways`);
  }
}
