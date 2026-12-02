import * as THREE from 'three';
import { Door, isUnlockFlagSet } from '../../engine/door';
import type { FloorContext, FloorModule } from '../../engine/floorContext';
import { disposeModel } from '../../engine/glbLoader';
import { PALETTE } from '../../engine/palette';
import type { TriggerZone } from '../../engine/registry';
import { tuneTexture } from '../shared/artTextures';
import { hash3, useVertexColors } from '../shared/clayKit';
import { clayify, fitModel } from '../shared/glbFit';
import { BlockBuilder } from '../shared/blocks';
import type { PropSpec } from '../types';
import { buildCableGeometry, buildPlugGeometry, CABLE_COLORS } from './cableMesh';
import { buildCandleGeometry, buildFlameGeometry, CandleFlames } from './candleMesh';
import { PrologueController } from './controller';
import type { PrologueDeps } from './deps';
import { buildDoorGeometry } from './doorMesh';
import { instanceModel, simplifyModel } from './glbInstances';
import type { InstancePlacement } from './glbInstances';
import { PROLOGUE_COLORS, PROLOGUE_FRANKENSTEIN, PROLOGUE_FRANKENSTEIN_COLLIDER, PROLOGUE_LAYOUT, WORKBENCH, WORKBENCH_COLLIDER } from './layout';
import {
  CABLE_MODEL_SIZE,
  CABLE_MODEL_TRIANGLES,
  CANDLE_MODEL_SIZE,
  CANDLE_MODEL_TRIANGLES,
  createProloguePropSource,
  createPrologueModelSource,
  createPrologueTextureSource,
  FRANKENSTEIN_MODEL_SIZE,
  PROLOGUE_MODEL_FILES,
  PROLOGUE_PROP_FILES,
  PROLOGUE_TEXTURE_FILES,
} from './prologueModels';
import type { ModelSource, TextureSource } from './prologueModels';
import { BRICK_TILE_M, buildFloorGeometry, buildRoomShellGeometry, buildWallGeometry, FLOOR_TILE_M } from './roomMesh';
import type { DoorOpening, RoomSize } from './roomMesh';
import { PrologueVisuals } from './visuals';
import { buildWorkbenchGeometry } from './workbenchMesh';

const HEART = 'heart-machine';
const HEART_ZONE = 'heart-machine-zone';
/** How far a rising door pushes into the ceiling slab, so its bottom face is never visible (as in BlockBuilder). */
const CEILING_OVERLAP = 0.05;

export interface PrologueOptions {
  /** Where optional .glb models come from. Default: the page's own `/assets/models/`, or none outside a browser. */
  models?: ModelSource | null;
  /** Where the existing props (`candles.glb`, `hanging-cables.glb`) come from. Default: the page's `/assets/props/`. */
  props?: ModelSource | null;
  /** Where the room textures come from. Default: the page's `/assets/textures/`. */
  textures?: TextureSource | null;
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
  let sources: Array<{ dispose(): void } | null> = [];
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
      // Three meshes: the shell (panels, ceiling, trim, pipes, corridor), the stone walls and the floor. The walls and the
      // floor stand apart so each can take its own texture. They start as rounded stones in vertex colours.
      const roomMesh = (name: string, geometry: THREE.BufferGeometry): THREE.Mesh => {
        const m = new THREE.Mesh(own(geometry), kit);
        m.name = name;
        m.receiveShadow = true;
        return ctx.scope.object(m);
      };
      roomMesh('room-shell', buildRoomShellGeometry(layout.room, opening));
      const walls = roomMesh('room-walls', buildWallGeometry(layout.room, opening, false));
      const floor = roomMesh('room-floor', buildFloorGeometry(layout.room, false));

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
      const proceduralProps: THREE.Object3D[] = [];
      const candleGroup = layout.instanced.find((g) => g.name === 'candles');
      let candles: THREE.InstancedMesh | null = null;
      if (candleGroup) {
        candles = b.instanced(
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
      const cableMeshes: THREE.Object3D[] = [];
      if (cableGroup) {
        const cables = b.instanced(cableGroup.name, own(buildCableGeometry()), kit, cableGroup.items);
        cableGroup.items.forEach((_, i) => cables.setColorAt(i, new THREE.Color(CABLE_COLORS[i % CABLE_COLORS.length] as number)));
        if (cables.instanceColor) cables.instanceColor.needsUpdate = true;
        cableMeshes.push(cables, b.instanced('cable-plugs', own(buildPlugGeometry()), kit, cableGroup.items));
      }
      if (candles) proceduralProps.push(candles);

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

      // ---- the patient, standing dormant beside the crypt door until the heart machine wakes ----
      // No procedural fallback body exists for this new prop: a missing or broken .glb simply leaves it out of
      // the scene (the collider is still added, below, only once the model is actually standing).
      const frankensteinRoot = new THREE.Group();
      frankensteinRoot.name = PROLOGUE_FRANKENSTEIN.name;
      frankensteinRoot.position.set(PROLOGUE_FRANKENSTEIN.position[0], PROLOGUE_FRANKENSTEIN.position[1], PROLOGUE_FRANKENSTEIN.position[2]);

      // ---- optional art, each with the procedural look as its fallback ----
      const models = options.models === undefined ? createPrologueModelSource() : options.models;
      const props = options.props === undefined ? createProloguePropSource() : options.props;
      const textures = options.textures === undefined ? createPrologueTextureSource() : options.textures;
      sources = [models, props, textures];
      if (models) void upgradeWorkbench(models, () => disposed, ctx, benchRoot, bench);
      if (models) void upgradeFrankenstein(models, () => disposed, ctx, frankensteinRoot);
      if (props) {
        const candlePlacements: InstancePlacement[] = (candleGroup?.items ?? []).map((it, i) => ({
          x: it.position[0],
          y: 0,
          z: it.position[2],
          yaw: i * 2.1,
        }));
        // Cables hang from the ceiling: the bottom of each copy is one cable length below it.
        const cablePlacements: InstancePlacement[] = (cableGroup?.items ?? []).map((it) => ({
          x: it.position[0],
          y: layout.room.height - CABLE_MODEL_SIZE[1],
          z: it.position[2],
          yaw: hash3(it.position[0], 1, it.position[2]) * Math.PI * 2,
        }));
        void upgradeProp(props, PROLOGUE_PROP_FILES.candles, () => disposed, ctx, {
          placements: candlePlacements,
          size: CANDLE_MODEL_SIZE,
          triangles: CANDLE_MODEL_TRIANGLES,
          name: 'candles-model',
          replaces: proceduralProps,
        });
        void upgradeProp(props, PROLOGUE_PROP_FILES.hangingCables, () => disposed, ctx, {
          placements: cablePlacements,
          size: CABLE_MODEL_SIZE,
          triangles: CABLE_MODEL_TRIANGLES,
          name: 'hanging-cables-model',
          replaces: cableMeshes,
        });
      }
      if (textures) void upgradeTextures(textures, () => disposed, ctx, { walls, floor, room: layout.room, door: opening });

      ctx.rig.build({ candles: layout.candles, spawn: layout.spawn.position, room: layout.room });

      if (!deps || !door || !heart) return; // the inert scene

      const vis = new PrologueVisuals({ ctx, heart, door, scene, patient: frankensteinRoot });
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
      for (const s of sources) s?.dispose();
      sources = [];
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

/**
 * Loads `prologue-frankenstein.glb` once and stands it beside the crypt door, still and lifeless until the
 * heart machine wakes (see `PrologueVisuals.setPatientAwake`, driven by the same link LED signal). Facing
 * south into the room, scaled to `PROLOGUE_FRANKENSTEIN.height`. Adds the footprint collider only once the
 * model is actually standing, so a missing or broken file leaves no invisible wall. Never throws.
 */
async function upgradeFrankenstein(source: ModelSource, isDisposed: () => boolean, ctx: FloorContext, root: THREE.Group): Promise<void> {
  try {
    const model = await source.load(PROLOGUE_MODEL_FILES.frankenstein);
    if (!model) return;
    if (isDisposed()) {
      disposeModel(model);
      return;
    }
    clayify(model, ctx, false);
    fitModel(model, { x: 0, z: 0, bottomY: 0, size: FRANKENSTEIN_MODEL_SIZE, facing: [0, 1] });
    root.add(model);
    ctx.scope.object(root);
    ctx.registry.addCollider({ ...PROLOGUE_FRANKENSTEIN_COLLIDER, enabled: true });
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] prologue frankenstein: ${err instanceof Error ? err.message : String(err)}, leaving the patient out`);
  }
}

/** The inert factory. Kept for existing callers. */
export const createPrologueFloor = (): FloorModule => createPrologue();

interface PropUpgrade {
  placements: InstancePlacement[];
  /** Box one copy must fit in. */
  size: readonly [number, number, number];
  /** Triangles per copy after simplifying. */
  triangles: number;
  name: string;
  /** The procedural objects this model replaces. They are hidden, not removed, when the model arrives. */
  replaces: THREE.Object3D[];
}

/**
 * Loads one existing prop model once, simplifies it and draws one copy per placement with instancing. The procedural
 * objects it replaces are hidden. A missing or broken file leaves them. Never throws.
 */
async function upgradeProp(source: ModelSource, file: string, isDisposed: () => boolean, ctx: FloorContext, up: PropUpgrade): Promise<void> {
  try {
    const model = await source.load(file);
    if (!model) return;
    if (isDisposed()) {
      disposeModel(model);
      return;
    }
    await simplifyModel(model, up.triangles);
    if (isDisposed()) {
      disposeModel(model);
      return;
    }
    instanceModel(model, up.placements, up.size, ctx, up.name);
    for (const o of up.replaces) o.visible = false;
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] prologue prop "${file}": ${err instanceof Error ? err.message : String(err)}, keeping the procedural model`);
  }
}

interface TextureTargets {
  walls: THREE.Mesh;
  floor: THREE.Mesh;
  room: RoomSize;
  door: DoorOpening;
}

/**
 * Material settings for the textured surfaces: a colour gain (above 1 brightens). The textures are clay renders already, so
 * they only need a gain to sit in the low candle light. The vertex colours still multiply them (damp patches, stains, a purple wash), and the shared clay bump
 * map still roughens them, so the surface stays clay and never reads as a flat photo.
 */
const BRICK_GAIN = 1.3;
const FLOOR_GAIN = 1.7;

/**
 * Loads brick-crypt.webp and floor-flagstone.webp. Each one that loads swaps its surface from rounded stones to the smooth
 * version the texture draws on. A texture that fails leaves its surface exactly as it is. Never throws.
 */
async function upgradeTextures(source: TextureSource, isDisposed: () => boolean, ctx: FloorContext, t: TextureTargets): Promise<void> {
  try {
    const [brick, floor] = await Promise.all([source.load(PROLOGUE_TEXTURE_FILES.brick), source.load(PROLOGUE_TEXTURE_FILES.floor)]);
    if (isDisposed()) {
      brick?.dispose();
      floor?.dispose();
      return;
    }
    const apply = (mesh: THREE.Mesh, tex: THREE.Texture, metres: number, gain: number, build: () => THREE.BufferGeometry): void => {
      ctx.scope.texture(tuneTexture(tex, metres));
      const old = mesh.geometry;
      mesh.geometry = ctx.scope.geometry(build());
      old.dispose();
      const material = useVertexColors(ctx.clay({ color: 0xffffff, map: tex }));
      material.color.multiplyScalar(gain);
      mesh.material = material;
    };
    if (brick) apply(t.walls, brick, BRICK_TILE_M, BRICK_GAIN, () => buildWallGeometry(t.room, t.door, true));
    if (floor) apply(t.floor, floor, FLOOR_TILE_M, FLOOR_GAIN, () => buildFloorGeometry(t.room, true));
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] prologue textures: ${err instanceof Error ? err.message : String(err)}, keeping the procedural look`);
  }
}
