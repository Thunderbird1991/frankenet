import * as THREE from 'three';
import type { FloorContext, FloorModule } from '../../engine/floorContext';
import { disposeModel } from '../../engine/glbLoader';
import { PALETTE } from '../../engine/palette';
import { ART_FILES, buildFloorPanel, createArtTextureSource, loadArt, skin } from '../shared/artTextures';
import type { TextureSource } from '../shared/artTextures';
import { BlockBuilder } from '../shared/blocks';
import { propCollider } from '../shared/layoutColliders';
import type { PropSpec, Vec3 } from '../types';
import { buildCandleStandGeometry } from './candleStandMesh';
import { FinaleController } from './controller';
import { buildCrtGeometry, buildCrtScreenGeometry, CRT_MODEL_SIZE, CRT_SCREEN } from './crtMonitorMesh';
import { KIT, useVertexColors } from '../shared/clayKit';
import type { FinaleDeps } from './deps';
import { createFinaleModelSource, FINALE_MODEL_FILES, instanceModel } from './finaleModels';
import { clayify, fitModel } from '../shared/glbFit';
import type { FinaleModelKey, ModelSource, RackPlacement } from './finaleModels';
import {
  BookRig,
  buildBookBaseGeometry,
  buildBookCoverGeometry,
  buildBookPagesGeometry,
  buildPedestalGeometry,
  COVER_PIVOT,
  DESK_SURFACE_Y,
  DESK_TILT,
  BOOK_HEIGHT,
  PEDESTAL_MODEL_SIZE,
} from './grimoirePedestalMesh';
import { CHEST_POS, FINALE_COLORS, FINALE_LAYOUT } from './layout';
import {
  buildLeverArmGeometry,
  buildLeverFrameGeometry,
  buildNeedleGeometry,
  LEVER_DIALS,
  LEVER_MODEL_SIZE,
  LEVER_PIVOT,
  LeverMachine,
} from './leverMachineMesh';
import { buildMonsterGeometry, buildChestGeometry, buildEyeGeometry, buildStrapGeometry } from './monsterMesh';
import { buildOperatingTableGeometry } from './operatingTableMesh';
import { buildRoomGeometry } from './roomMesh';
import {
  buildCableGeometry,
  buildLedGeometry,
  buildRackGeometry,
  RACK_MODEL_SIZE,
  RackLeds,
  rackLedSlots,
} from './serverRackMesh';
import { FinaleVisuals } from './visuals';

const LEVER = 'exorcism-lever';
const GRIMOIRE = 'grimoire';

export interface FinaleOptions {
  /** Where optional .glb models come from. Default: the page's own `/assets/models/`, or none outside a browser. */
  models?: ModelSource | null;
  /** Where the wall and floor textures come from. Default: the page's `/assets/textures/`, or none outside a browser. */
  textures?: TextureSource | null;
}

/**
 * Finale (Operating Theater). Without `deps` it is the inert scene: no controller, no stream, no timer,
 * and the lever stub completes the game. With `deps` the FinaleController drives the whole scene.
 * Every prop is a procedural clay model (one file each, next to this one). A matching .glb in
 * `public/assets/models/` replaces the static part of a model when it exists.
 */
export function createFinale(deps?: FinaleDeps, options: FinaleOptions = {}): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let clock: { time: number } | null = null;
  let visuals: FinaleVisuals | null = null;
  let controller: FinaleController | null = null;
  let source: ModelSource | null = null;
  let textureSource: TextureSource | null = null;
  let disposed = false;
  let offs: Array<() => void> = [];
  const layout = FINALE_LAYOUT;

  return {
    layout,
    mount(_scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      disposed = false;
      const b = new BlockBuilder(ctx);
      const c = FINALE_COLORS;
      // One clay material with vertex colours serves every static model. Lighting, including the possession red,
      // acts on it like on any other clay material.
      const kit = useVertexColors(ctx.clay({ color: 0xffffff }));
      const own = <G extends THREE.BufferGeometry>(g: G): G => ctx.scope.geometry(g);
      const mesh = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, at: Vec3, cast = false): THREE.Mesh => {
        const m = new THREE.Mesh(geometry, material);
        m.name = name;
        m.position.set(at[0], at[1], at[2]);
        m.castShadow = cast;
        m.receiveShadow = true;
        return m;
      };
      const group = (name: string, at: Vec3): THREE.Group => {
        const g = new THREE.Group();
        g.name = name;
        g.position.set(at[0], at[1], at[2]);
        return ctx.scope.object(g);
      };
      const solid = (spec: PropSpec): void => {
        if (spec.solid) ctx.registry.addCollider({ ...propCollider(spec), enabled: true });
      };
      const interactable = (spec: PropSpec, object: THREE.Object3D): void => {
        if (spec.prompt === undefined && spec.lockedPrompt === undefined) return;
        const it: FloorContext['registry']['interactables'][number] = {
          name: spec.name,
          object,
          prompt: spec.prompt ?? '',
          locked: spec.locked ?? false,
          enabled: true,
        };
        if (spec.lockedPrompt !== undefined) it.lockedPrompt = spec.lockedPrompt;
        if (spec.holdSeconds !== undefined) it.holdSeconds = spec.holdSeconds;
        ctx.registry.addInteractable(it);
      };
      const meshes = new Map<string, THREE.Mesh>();

      b.registerLayoutBasics(layout);

      // ---- the room ----
      const room = buildRoomGeometry(layout.room);
      ctx.scope.object(mesh('room-shell', own(room.shell), kit, [0, 0, 0]));
      // The walls are their own mesh and material, so tile-theater.webp can go on them alone.
      const wallSkin = useVertexColors(ctx.clay({ color: 0xffffff }));
      ctx.scope.object(mesh('room-walls', own(room.walls), wallSkin, [0, 0, 0]));
      const textures = options.textures === undefined ? createArtTextureSource() : options.textures;
      textureSource = textures;
      if (textures) void upgradeTextures(textures, () => disposed, ctx, { wallSkin, walls: room.walls, room: layout.room });
      const standGeo = own(buildCandleStandGeometry());
      b.instanced(
        'candle-stands',
        standGeo,
        kit,
        layout.candles.map((p) => ({ position: [p[0], 0, p[2]] as Vec3 })),
      );

      // ---- props, each from its own model file ----
      const hidden: Record<'lever' | 'crt' | 'pedestal' | 'bookBase', THREE.Object3D[]> = { lever: [], crt: [], pedestal: [], bookBase: [] };
      let leverRoot: THREE.Group | null = null;
      let crtRoot: THREE.Group | null = null;
      let pedestalRoot: THREE.Group | null = null;
      let lever: LeverMachine | null = null;
      let book: BookRig | null = null;
      let bookMaterial: THREE.MeshStandardMaterial | null = null;

      const strapGeo = own(buildStrapGeometry());
      const eyeGeo = own(buildEyeGeometry());
      for (const spec of layout.props) {
        const [px, , pz] = spec.position;
        switch (spec.name) {
          case 'operating-table': {
            const m = ctx.scope.object(mesh(spec.name, own(buildOperatingTableGeometry()), kit, [0, 0, 0], spec.hero));
            meshes.set(spec.name, m);
            ctx.glb.register({ name: spec.name, object: m, hero: spec.hero });
            solid(spec);
            break;
          }
          case 'monster': {
            const m = ctx.scope.object(mesh(spec.name, own(buildMonsterGeometry()), kit, spec.position, spec.hero));
            meshes.set(spec.name, m);
            ctx.glb.register({ name: spec.name, object: m, hero: spec.hero });
            break;
          }
          case 'strap-1':
          case 'strap-2':
          case 'strap-3': {
            meshes.set(spec.name, ctx.scope.object(mesh(spec.name, strapGeo, kit, spec.position, false)));
            break;
          }
          case 'monster-eye-l':
          case 'monster-eye-r': {
            // The visuals give both eyes their glowing material, so these only need the shape.
            meshes.set(spec.name, ctx.scope.object(mesh(spec.name, eyeGeo, kit, spec.position, false)));
            break;
          }
          case 'crt-oscilloscope': {
            crtRoot = group('crt-model', [px, 0, pz]);
            const body = mesh(spec.name, own(buildCrtGeometry()), kit, [0, 0, 0], spec.hero);
            crtRoot.add(body);
            hidden.crt.push(body);
            solid(spec);
            break;
          }
          case 'crt-screen': {
            // Built with the CRT group below, once it exists. The layout prop only names it.
            break;
          }
          case 'lectern': {
            pedestalRoot = group('lectern-model', [px, 0, pz]);
            const body = mesh(spec.name, own(buildPedestalGeometry()), kit, [0, 0, 0], false);
            pedestalRoot.add(body);
            hidden.pedestal.push(body);
            solid(spec);
            break;
          }
          case 'grimoire': {
            const root = group('grimoire', [px, DESK_SURFACE_Y, pz]);
            root.rotation.x = DESK_TILT;
            const base = mesh('grimoire-base', own(buildBookBaseGeometry()), kit, [0, 0, 0]);
            // The pages carry a slight glow, so they get their own clay material with an emissive colour.
            bookMaterial = useVertexColors(ctx.clay({ color: 0xffffff, emissive: PALETTE.amberCandle }));
            bookMaterial.emissiveIntensity = 0.12;
            const pages = mesh('grimoire-pages', own(buildBookPagesGeometry()), bookMaterial, [0, 0, 0]);
            const pivot = new THREE.Group();
            pivot.name = 'grimoire-cover-pivot';
            pivot.position.set(COVER_PIVOT.x, COVER_PIVOT.y, COVER_PIVOT.z);
            pivot.add(mesh('grimoire-cover', own(buildBookCoverGeometry()), kit, [0, 0, 0]));
            root.add(base, pages, pivot);
            book = new BookRig(pivot);
            hidden.bookBase.push(base, pages);
            interactable(spec, root);
            break;
          }
          case 'exorcism-lever': {
            leverRoot = group('lever-model', [px, 0, pz]);
            const frame = mesh(spec.name, own(buildLeverFrameGeometry()), kit, [0, 0, 0], spec.hero);
            const arm = mesh('exorcism-lever-arm', own(buildLeverArmGeometry()), kit, [LEVER_PIVOT.x, LEVER_PIVOT.y, LEVER_PIVOT.z]);
            const needleGeo = own(buildNeedleGeometry());
            const needles = LEVER_DIALS.map((d, i) => mesh(`lever-needle-${i + 1}`, needleGeo, kit, [d.x, d.y, d.z + 0.034]));
            leverRoot.add(frame, arm, ...needles);
            hidden.lever.push(frame);
            lever = new LeverMachine(arm, needles);
            interactable(spec, leverRoot);
            break;
          }
          default:
            // A prop this file has no model for yet stays a plain box, so it is never invisible.
            meshes.set(spec.name, b.block(spec, c.table).mesh);
        }
      }
      // The screen sits on the front of the CRT model, where the chart stays.
      if (crtRoot) {
        const screen = mesh('crt-screen', own(buildCrtScreenGeometry()), kit, [0, CRT_SCREEN.y, CRT_SCREEN.z]);
        crtRoot.add(screen);
        meshes.set('crt-screen', screen);
      }

      // The chest sits on the monster and carries the pulse. It is decoration, not a prop, and casts no shadow.
      const chest = ctx.scope.object(mesh('monster-chest', own(buildChestGeometry()), kit, CHEST_POS, false));

      // ---- racks, their LEDs and their cables: three InstancedMesh groups, each with one shared geometry ----
      const rackGroup = layout.instanced.find((g) => g.name === 'server-racks');
      const cableGroup = layout.instanced.find((g) => g.name === 'rack-cables');
      const racks = rackGroup ? b.instanced(rackGroup.name, own(buildRackGeometry()), kit, rackGroup.items) : null;
      const cableMaterial = ctx.clay({ color: c.cable, emissive: 0x000000 });
      if (cableGroup) b.instanced(cableGroup.name, own(buildCableGeometry()), cableMaterial, cableGroup.items);

      const ledGeo = own(buildLedGeometry());
      const slots = rackLedSlots();
      const ledMaterials = [
        ctx.clay({ color: KIT.amberDark, emissive: PALETTE.amberCandle }),
        ctx.clay({ color: KIT.verdigrisDark, emissive: PALETTE.verdigris }),
      ];
      for (const m of ledMaterials) m.emissiveIntensity = 1.5;
      const ledGroups = [slots.amber, slots.green].map((row, gi) => {
        const base: THREE.Matrix4[] = [];
        for (const it of rackGroup?.items ?? []) {
          const rack = new THREE.Matrix4().compose(
            new THREE.Vector3(it.position[0], it.position[1], it.position[2]),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.yaw ?? 0),
            new THREE.Vector3(1, 1, 1),
          );
          for (const s of row) base.push(rack.clone().multiply(new THREE.Matrix4().makeTranslation(s.x, s.y, s.z)));
        }
        const leds = new THREE.InstancedMesh(ledGeo, ledMaterials[gi] as THREE.Material, base.length);
        leds.name = gi === 0 ? 'rack-leds-amber' : 'rack-leds-green';
        base.forEach((m, i) => leds.setMatrixAt(i, m));
        leds.instanceMatrix.needsUpdate = true;
        leds.computeBoundingSphere();
        ctx.scope.object(leds);
        return { mesh: leds, base };
      });
      const rackLeds = new RackLeds(ledGroups);

      visuals = new FinaleVisuals({
        ctx,
        meshes,
        chest,
        cableMaterial,
        rackLeds,
        ledMaterials,
        ...(lever ? { lever } : {}),
        ...(book ? { book } : {}),
        ...(bookMaterial ? { bookMaterial } : {}),
      });

      // ---- optional .glb art: replaces the static part of a model, never the moving parts ----
      const models = options.models === undefined ? createFinaleModelSource() : options.models;
      source = models;
      if (models) {
        const placements: RackPlacement[] = (rackGroup?.items ?? []).map((it) => ({ x: it.position[0], z: it.position[2], yaw: it.yaw ?? 0 }));
        void upgradeFromModels(models, () => disposed, ctx, {
          hidden,
          racks,
          placements,
          roots: { lever: leverRoot, crt: crtRoot, pedestal: pedestalRoot },
        });
      }

      if (!deps) {
        // Inert scene: unlocked, the lever arm follows the hold, and a pull completes the game.
        visuals.lockGrimoire(false);
        visuals.lockLever(false);
        const v = visuals;
        offs.push(
          ctx.events.on('interact', ({ name }) => {
            if (name === LEVER) ctx.completeGame();
          }),
          ctx.events.on('hold-start', ({ name }) => {
            if (name === LEVER) v.setLeverPull(0);
          }),
          ctx.events.on('hold-progress', ({ name, progress }) => {
            if (name === LEVER) v.setLeverPull(progress);
          }),
          ctx.events.on('hold-cancel', ({ name }) => {
            if (name === LEVER) v.setLeverPull(0);
          }),
          ctx.events.on('hold-complete', ({ name }) => {
            if (name === LEVER) {
              v.setLeverPull(1);
              ctx.completeGame();
            }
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
      disposed = true;
      source?.dispose();
      source = null;
      textureSource?.dispose();
      textureSource = null;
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

interface UpgradeInput {
  hidden: Record<'lever' | 'crt' | 'pedestal' | 'bookBase', THREE.Object3D[]>;
  racks: THREE.InstancedMesh | null;
  placements: RackPlacement[];
  roots: { lever: THREE.Group | null; crt: THREE.Group | null; pedestal: THREE.Group | null };
}

/**
 * Loads the four optional models once each and swaps them in. A missing file leaves the procedural model.
 * The loaded rack is reused for all racks through `instanceModel`. Never throws.
 */
async function upgradeFromModels(
  source: ModelSource,
  isDisposed: () => boolean,
  ctx: FloorContext,
  input: UpgradeInput,
): Promise<void> {
  const keys: FinaleModelKey[] = ['leverMachine', 'serverRack', 'crtMonitor', 'grimoirePedestal'];
  try {
    const loaded = await Promise.all(keys.map((k) => source.load(FINALE_MODEL_FILES[k])));
    if (isDisposed()) {
      for (const m of loaded) if (m) disposeModel(m);
      return;
    }
    const [leverModel, rackModel, crtModel, pedestalModel] = loaded;
    const hide = (list: THREE.Object3D[]): void => {
      for (const o of list) o.visible = false;
    };
    const mount = (model: THREE.Object3D, root: THREE.Group | null, size: readonly [number, number, number], z = 0, shadow = false): boolean => {
      if (!root) {
        disposeModel(model);
        return false;
      }
      clayify(model, ctx, shadow);
      // The model's footprint is centred on the root, which stands where the collider and interactable are.
      fitModel(model, { x: 0, z, bottomY: 0, size, facing: [0, 1] });
      root.add(model);
      return true;
    };
    // The lever machine's footprint is 0.25 deep, with the wall at z = -0.1, so its middle is at z = 0.025.
    if (leverModel && mount(leverModel, input.roots.lever, LEVER_MODEL_SIZE, 0.025, true)) hide(input.hidden.lever);
    if (crtModel && mount(crtModel, input.roots.crt, CRT_MODEL_SIZE, 0, true)) hide(input.hidden.crt);
    if (pedestalModel && mount(pedestalModel, input.roots.pedestal, [PEDESTAL_MODEL_SIZE[0], PEDESTAL_MODEL_SIZE[1] + BOOK_HEIGHT, PEDESTAL_MODEL_SIZE[2]])) {
      // The model carries the book too. The cover stays procedural on top.
      hide(input.hidden.pedestal);
      hide(input.hidden.bookBase);
    }
    if (rackModel && input.racks) {
      instanceModel(rackModel, input.placements, RACK_MODEL_SIZE, ctx);
      input.racks.visible = false;
    } else if (rackModel) {
      disposeModel(rackModel);
    }
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] finale models: ${err instanceof Error ? err.message : String(err)}, keeping the procedural models`);
  }
}

interface TextureTargets {
  wallSkin: THREE.MeshStandardMaterial;
  walls: THREE.BufferGeometry;
  room: { readonly width: number; readonly depth: number };
}

/** Colour gains. The theatre is lit by few candles and the possession red, and the textures are darker than bare clay. */
const WALL_GAIN = 1.5;
const FLOOR_GAIN = 1.5;
/** The floor panel stands this high, above the tallest procedural floor tile (about 1.6 cm). */
const FLOOR_PANEL_Y = 0.02;

/**
 * Loads tile-theater.webp and floor-flagstone.webp. The tile goes on the walls. The flagstone goes on a floor panel laid
 * over the procedural floor tiles. A file that fails leaves its surface as it was. Never throws.
 */
async function upgradeTextures(source: TextureSource, isDisposed: () => boolean, ctx: FloorContext, t: TextureTargets): Promise<void> {
  const loaded = await loadArt(source, isDisposed, 'finale', [ART_FILES.tile, ART_FILES.flagstone]);
  if (!loaded) return;
  const [tile, flagstone] = loaded;
  if (tile) skin(ctx, tile, { material: t.wallSkin, geometries: [t.walls], gain: WALL_GAIN });
  if (flagstone) {
    const hw = t.room.width / 2;
    const hd = t.room.depth / 2;
    const geometry = ctx.scope.geometry(buildFloorPanel([{ minX: -hw, maxX: hw, minZ: -hd, maxZ: hd }], FLOOR_PANEL_Y));
    const material = ctx.clay({ color: 0xffffff });
    const floor = new THREE.Mesh(geometry, material);
    floor.name = 'floor-panel';
    floor.receiveShadow = true;
    ctx.scope.object(floor);
    skin(ctx, flagstone, { material, geometries: [geometry], gain: FLOOR_GAIN });
  }
}
