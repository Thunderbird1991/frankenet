import * as THREE from 'three';
import { Door, isUnlockFlagSet } from '../../engine/door';
import type { FloorContext, FloorModule } from '../../engine/floorContext';
import { disposeModel } from '../../engine/glbLoader';
import { PALETTE } from '../../engine/palette';
import type { TriggerZone } from '../../engine/registry';
import { useVertexColors } from '../finale/clayKit';
import { clayify, fitModel } from '../finale/finaleModels';
import { BlockBuilder } from '../shared/blocks';
import type { PropSpec } from '../types';
import { buildCableGeometry, buildPlugGeometry, CABLE_COLORS } from './cableMesh';
import { buildCandleGeometry, buildFlameGeometry, CandleFlames } from './candleMesh';
import { PrologueController } from './controller';
import type { PrologueDeps } from './deps';
import { buildDoorGeometry } from './doorMesh';
import { PROLOGUE_COLORS, PROLOGUE_LAYOUT, WORKBENCH, WORKBENCH_COLLIDER } from './layout';
import { createPrologueModelSource, PROLOGUE_MODEL_FILES } from './prologueModels';
import type { ModelSource } from './prologueModels';
import { buildRoomGeometry } from './roomMesh';
import { PrologueVisuals } from './visuals';
import { buildWorkbenchGeometry } from './workbenchMesh';

const HEART = 'heart-machine';
const HEART_ZONE = 'heart-machine-zone';
/** How far a rising door pushes into the ceiling slab, so its bottom face is never visible (as in BlockBuilder). */
const CEILING_OVERLAP = 0.05;

export interface PrologueOptions {
  /** Where optional .glb models come from. Default: the page's own `/assets/models/`, or none outside a browser. */
  models?: ModelSource | null;
}

/**
 * Prologue (Cable Crypt). Without `deps` it is the inert scene: no board, no strands, no crimp lever, no
 * network call. With `deps` the PrologueController drives the puzzle and the PrologueVisuals show it.
 * The room, the crypt door, the candles, the hanging cables and the workbench are procedural clay models (one file
 * each, next to this one). The heart machine stays a block that heart-machine.glb replaces. A matching
 * `prologue-workbench.glb` in `public/assets/models/` replaces the procedural workbench when it exists.
 */
export function createPrologue(deps?: PrologueDeps, options: PrologueOptions = {}): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let visuals: PrologueVisuals | null = null;
  let controller: PrologueController | null = null;
  let flames: CandleFlames | null = null;
  let heartZone: TriggerZone | null = null;
  let clock: { time: number } | null = null;
  let source: ModelSource | null = null;
  let disposed = false;
  let offs: Array<() => void> = [];
  const layout = PROLOGUE_LAYOUT;

  return {
    layout,
    mount(scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      disposed = false;
      const b = new BlockBuilder(ctx);
      const c = PROLOGUE_COLORS;
      // One clay material with vertex colours serves every static model, the same as in the Finale.
      const kit = useVertexColors(ctx.clay({ color: 0xffffff }));
      const own = <G extends THREE.BufferGeometry>(g: G): G => ctx.scope.geometry(g);
      let door: Door | null = null;
      let heart: THREE.Mesh | null = null;

      b.registerLayoutBasics(layout);

      // ---- the room: floor, walls, ceiling, trim, pipes and the corridor behind the door, in one draw call ----
      const doorSpec = layout.props.find((p) => p.kind === 'door');
      if (!doorSpec) throw new Error('prologue: the crypt door is missing from the layout');
      const opening = {
        x0: doorSpec.position[0] - doorSpec.size[0] / 2,
        x1: doorSpec.position[0] + doorSpec.size[0] / 2,
        height: doorSpec.size[1],
      };
      const shell = new THREE.Mesh(own(buildRoomGeometry(layout.room, opening)), kit);
      shell.name = 'room-shell';
      shell.receiveShadow = true;
      ctx.scope.object(shell);

      // ---- props: the crypt door and the heart machine ----
      const buildDoor = (spec: PropSpec): Door => {
        // Same wiring as BlockBuilder.door. That one reads the room height from roomShell, which the room model replaces.
        const flag = typeof location !== 'undefined' && isUnlockFlagSet(location.search, Boolean(import.meta.env?.DEV));
        const locked = spec.locked !== false && !flag;
        let made: Door | null = null;
        // The block registers the collider, the interactable and the .glb placeholder. Its box is swapped for the model.
        const built = b.block({ ...spec, prompt: spec.prompt ?? '' }, c.door, (model) => made?.setMesh(model));
        if (!built.collider) throw new Error(`door ${spec.name} must be solid`);
        built.mesh.geometry = own(buildDoorGeometry());
        built.mesh.material = kit;
        const options: ConstructorParameters<typeof Door>[0] = {
          name: spec.name,
          collider: built.collider,
          locked,
          exit: true,
          zone: 'crypt-door-zone',
          direction: 'up',
          mesh: built.mesh,
          drop: layout.room.height - (spec.position[1] - spec.size[1] / 2) + CEILING_OVERLAP,
          reducedMotion: ctx.reducedMotion,
          onOpened: () => ctx.registry.removeCollider(spec.name),
        };
        if (built.interactable) options.interactable = built.interactable;
        made = new Door(options);
        ctx.registry.addDoor(made);
        return made;
      };
      for (const spec of layout.props) {
        if (spec.kind === 'door') door = buildDoor(spec);
        else {
          const built = b.block(spec, c.machine);
          if (spec.name === HEART) heart = built.mesh;
        }
      }

      // ---- candles: wax and flames, one InstancedMesh each. The lights come from the rig below ----
      const candleGroup = layout.instanced.find((g) => g.name === 'candles');
      if (candleGroup) {
        b.instanced(
          candleGroup.name,
          own(buildCandleGeometry()),
          kit,
          candleGroup.items.map((it, i) => ({ ...it, yaw: i * 2.1 })),
        );
        const flameMaterial = ctx.clay({ color: PALETTE.amberCandle, emissive: PALETTE.amberCandle });
        const flameMesh = new THREE.InstancedMesh(own(buildFlameGeometry()), flameMaterial, layout.candles.length);
        flameMesh.name = 'candle-flames';
        flameMesh.castShadow = false;
        flameMesh.frustumCulled = false; // the stepped flicker rewrites the matrices
        flames = new CandleFlames(flameMesh, flameMaterial, layout.candles);
        ctx.scope.object(flameMesh);
      }

      // ---- hanging cables, each with a plug on the end ----
      const cableGroup = layout.instanced.find((g) => g.name === 'hanging-cables');
      if (cableGroup) {
        const cables = b.instanced(cableGroup.name, own(buildCableGeometry()), kit, cableGroup.items);
        cableGroup.items.forEach((_, i) => cables.setColorAt(i, new THREE.Color(CABLE_COLORS[i % CABLE_COLORS.length] as number)));
        if (cables.instanceColor) cables.instanceColor.needsUpdate = true;
        b.instanced('cable-plugs', own(buildPlugGeometry()), kit, cableGroup.items);
      }

      // ---- the workbench: decoration with a collider, and an optional .glb ----
      const benchRoot = new THREE.Group();
      benchRoot.name = 'workbench-model';
      benchRoot.position.set(WORKBENCH.position[0], WORKBENCH.position[1], WORKBENCH.position[2]);
      const bench = new THREE.Mesh(own(buildWorkbenchGeometry()), kit);
      bench.name = WORKBENCH.name;
      bench.receiveShadow = true;
      benchRoot.add(bench);
      ctx.scope.object(benchRoot);
      ctx.registry.addCollider({ ...WORKBENCH_COLLIDER, enabled: true });

      const models = options.models === undefined ? createPrologueModelSource() : options.models;
      source = models;
      if (models) void upgradeWorkbench(models, () => disposed, ctx, benchRoot, bench);

      ctx.rig.build({ candles: layout.candles, spawn: layout.spawn.position, room: layout.room });

      if (!deps || !door || !heart) return; // the inert scene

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
      if (clock) flames?.update(clock.time);
      if (!controller || !visuals || !clock || !deps) return;
      controller.setInZone(heartZone?.inside ?? false);
      controller.tick(deps.now());
      visuals.update(clock.time);
    },

    dispose() {
      disposed = true;
      source?.dispose();
      source = null;
      controller?.dispose();
      controller = null;
      for (const off of offs) off();
      offs = [];
      visuals = null;
      flames = null;
      heartZone = null;
      clock = null;
      scope?.disposeAll();
    },
  };
}

/**
 * Loads `prologue-workbench.glb` once and swaps it in for the procedural workbench: clay materials, scaled to fit inside
 * the bench collider, facing +Z (the player). A missing file leaves the procedural workbench. Never throws.
 */
async function upgradeWorkbench(
  source: ModelSource,
  isDisposed: () => boolean,
  ctx: FloorContext,
  root: THREE.Group,
  procedural: THREE.Object3D,
): Promise<void> {
  try {
    const model = await source.load(PROLOGUE_MODEL_FILES.workbench);
    if (!model) return;
    if (isDisposed()) {
      disposeModel(model);
      return;
    }
    clayify(model, ctx, false);
    // The root stands where the collider stands, so the model's footprint is centred on it.
    fitModel(model, { x: 0, z: 0, bottomY: 0, size: WORKBENCH.size, facing: [0, 1] });
    root.add(model);
    procedural.visible = false;
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] prologue models: ${err instanceof Error ? err.message : String(err)}, keeping the procedural workbench`);
  }
}

/** The inert factory. Kept for existing callers. */
export const createPrologueFloor = (): FloorModule => createPrologue();
