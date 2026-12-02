import * as THREE from 'three';
import type { FloorContext, FloorModule } from '../../engine/floorContext';
import { disposeModel } from '../../engine/glbLoader';
import { PALETTE } from '../../engine/palette';
import { ART_FILES, buildFloorPanel, createArtTextureSource, loadArt, skin } from '../shared/artTextures';
import type { TextureSource } from '../shared/artTextures';
import { BlockBuilder } from '../shared/blocks';
import { propCollider } from '../shared/layoutColliders';
import type { PropSpec, Vec3 } from '../types';
import { buildCandleStandGeometry, CANDLE_TOP_Y, DISH_TOP_Y } from './candleStandMesh';
import { FinaleController } from './controller';
import { buildCrtCabinetGeometry, buildCrtGeometry, buildCrtScreenGeometry, CRT_CABINET_TOP, CRT_SCREEN } from './crtMonitorMesh';
import { KIT, useVertexColors } from '../shared/clayKit';
import type { FinaleDeps } from './deps';
import { createFinaleModelSource, FINALE_MODEL_FILES, instanceCandles, instanceModel, RACK_MODEL_TRIANGLES } from './finaleModels';
import { clayify, fitModel, placeModel, surfaceHit } from '../shared/glbFit';
import { simplifyModel } from '../prologue/glbInstances';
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
import type { InstancedItem } from '../types';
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
  CABLE_DROP,
  RACK_CABLE_START_Y,
  RACK_MODEL_SIZE,
  RackLeds,
  rackLedSlots,
} from './serverRackMesh';
import type { LedSlot } from './serverRackMesh';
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
      const stands = b.instanced(
        'candle-stands',
        standGeo,
        kit,
        layout.candles.map((p) => ({ position: [p[0], 0, p[2]] as Vec3 })),
      );

      // ---- props, each from its own model file ----
      const hidden: Record<'lever' | 'crt' | 'pedestal' | 'bookBase', THREE.Object3D[]> = { lever: [], crt: [], pedestal: [], bookBase: [] };
      let leverRoot: THREE.Group | null = null;
      let leverArm: THREE.Mesh | null = null;
      let leverNeedles: THREE.Mesh[] = [];
      let crtCabinet: THREE.Mesh | null = null;
      let crtRoot: THREE.Group | null = null;
      let bookRoot: THREE.Group | null = null;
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
            // The table and the monster come from finale-operating-table.glb and finale-monster.glb (see upgradeFromModels).
            const m = ctx.scope.object(mesh(spec.name, own(buildOperatingTableGeometry()), kit, [0, 0, 0], spec.hero));
            meshes.set(spec.name, m);
            solid(spec);
            break;
          }
          case 'monster': {
            const m = ctx.scope.object(mesh(spec.name, own(buildMonsterGeometry()), kit, spec.position, spec.hero));
            meshes.set(spec.name, m);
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
            // Only the cabinet of the CRT, shown when a loaded monitor model replaces the tube and bezel.
            crtCabinet = mesh('crt-cabinet', own(buildCrtCabinetGeometry()), kit, [0, 0, 0], false);
            crtCabinet.visible = false;
            crtRoot.add(crtCabinet);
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
            bookRoot = root;
            // The loaded pedestal model carries its own book, so the procedural book (and its cover) hide.
            hidden.bookBase.push(base, pages, pivot);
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
            leverArm = arm;
            leverNeedles = needles;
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
      // The visuals scale the chest mesh every tick, so a loaded monster model moves and shrinks its pivot instead.
      const chestPivot = group('monster-chest-pivot', CHEST_POS);
      const chest = mesh('monster-chest', own(buildChestGeometry()), kit, [0, 0, 0], false);
      chestPivot.add(chest);

      // ---- racks, their LEDs and their cables: three InstancedMesh groups, each with one shared geometry ----
      const rackGroup = layout.instanced.find((g) => g.name === 'server-racks');
      const cableGroup = layout.instanced.find((g) => g.name === 'rack-cables');
      const racks = rackGroup ? b.instanced(rackGroup.name, own(buildRackGeometry()), kit, rackGroup.items) : null;
      const cableMaterial = ctx.clay({ color: c.cable, emissive: 0x000000 });
      const cables = cableGroup ? b.instanced(cableGroup.name, own(buildCableGeometry()), cableMaterial, cableGroup.items) : null;

      const ledGeo = own(buildLedGeometry());
      const slots = rackLedSlots();
      const ledMaterials = [
        ctx.clay({ color: KIT.amberDark, emissive: PALETTE.amberCandle }),
        ctx.clay({ color: KIT.verdigrisDark, emissive: PALETTE.verdigris }),
      ];
      for (const m of ledMaterials) m.emissiveIntensity = 1.5;
      const ledGroups = [slots.amber, slots.green].map((row, gi) => {
        const base = ledMatrices(rackGroup?.items ?? [], row);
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
        const v = visuals;
        void upgradeFromModels(models, () => disposed, ctx, {
          hidden,
          racks,
          placements,
          rackItems: rackGroup?.items ?? [],
          ledGroups,
          cables: cables && cableGroup ? { mesh: cables, items: cableGroup.items } : null,
          roots: { lever: leverRoot, crt: crtRoot, pedestal: pedestalRoot, book: bookRoot },
          lever: leverArm ? { arm: leverArm, needles: leverNeedles } : null,
          crt: { cabinet: crtCabinet, screen: meshes.get('crt-screen') ?? null },
          stage: {
            table: meshes.get('operating-table') ?? null,
            monster: meshes.get('monster') ?? null,
            eyes: ['monster-eye-l', 'monster-eye-r'].map((n) => meshes.get(n)).filter((m): m is THREE.Mesh => m !== undefined),
            chestPivot,
            visuals: v,
          },
          stands: { mesh: stands, candles: layout.candles },
          bookMaterial,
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
  rackItems: readonly InstancedItem[];
  ledGroups: ReadonlyArray<{ mesh: THREE.InstancedMesh; base: THREE.Matrix4[] }>;
  cables: { mesh: THREE.InstancedMesh; items: readonly InstancedItem[] } | null;
  roots: { lever: THREE.Group | null; crt: THREE.Group | null; pedestal: THREE.Group | null; book: THREE.Group | null };
  lever: { arm: THREE.Object3D; needles: readonly THREE.Object3D[] } | null;
  crt: { cabinet: THREE.Mesh | null; screen: THREE.Mesh | null };
  stage: {
    table: THREE.Mesh | null;
    monster: THREE.Mesh | null;
    eyes: THREE.Mesh[];
    chestPivot: THREE.Object3D;
    visuals: FinaleVisuals;
  };
  stands: { mesh: THREE.InstancedMesh; candles: readonly Vec3[] };
  bookMaterial: THREE.MeshStandardMaterial | null;
}

/** The instance matrices of one LED row: every rack's matrix times the LED's local offset. */
function ledMatrices(items: readonly InstancedItem[], row: readonly LedSlot[]): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  for (const it of items) {
    const rack = new THREE.Matrix4().compose(
      new THREE.Vector3(it.position[0], it.position[1], it.position[2]),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.yaw ?? 0),
      new THREE.Vector3(1, 1, 1),
    );
    for (const s of row) out.push(rack.clone().multiply(new THREE.Matrix4().makeTranslation(s.x, s.y, s.z)));
  }
  return out;
}

/**
 * Lays every rack cable from the top of its rack to the monster chest. The cable geometry falls CABLE_DROP metres, so the
 * instance is stretched in Y until the fall is the real one. Same placement maths as BlockBuilder.instanced.
 */
function placeCables(mesh: THREE.InstancedMesh, items: readonly InstancedItem[], startY: number, chest: Vec3): void {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const fall = Math.max(0.05, startY - chest[1]);
  items.forEach((it, i) => {
    const dx = chest[0] - it.position[0];
    const dz = chest[2] - it.position[2];
    q.setFromAxisAngle(up, Math.atan2(-dz, dx));
    m.compose(
      new THREE.Vector3(it.position[0] + dx / 2, startY, it.position[2] + dz / 2),
      q,
      new THREE.Vector3(Math.hypot(dx, dz), fall / CABLE_DROP, 1),
    );
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

/** A soft round alpha map for the Grimoire glow. Null without a document (tests, node). */
function haloTexture(ctx: FloorContext): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return ctx.scope.texture(new THREE.CanvasTexture(canvas));
}

/**
 * Where the models stand, measured on the .glb files (model units, before the fit; every file is about 1 unit big).
 * The lever machine and the CRT are not centred on their bounding box, because a cable loops out of each.
 */
const MODEL_ANCHORS = {
  /** Table and monster. The monster lies with its head toward -X, the table is as long along X. */
  monsterChest: [0.02, 0] as const,
  monsterEyes: { x: -0.425, z: 0.06 },
  lever: { body: { cx: -0.116, backZ: -0.07 }, slot: [-0.104, 0.325] as const, dials: [[-0.26, 0.72], [0.047, 0.72]] as const },
  crt: { screen: { x: 0, y: 0.476, width: 0.616, height: 0.488 } },
} as const;

/** Scales, in metres per model unit. */
const STAGE = {
  tableBox: [1.2, 1.0, 2.6] as const,
  monsterBox: [1.0, 0.7, 1.4] as const,
  lever: 1.5,
  crt: 0.8,
} as const;

/**
 * Loads the optional models once each and swaps them in. A missing file leaves the procedural model, with no message.
 * Every part is swapped on its own, so a model that fails never takes another one with it. The rack and the candle are
 * loaded once and drawn many times. Never throws.
 */
async function upgradeFromModels(
  source: ModelSource,
  isDisposed: () => boolean,
  ctx: FloorContext,
  input: UpgradeInput,
): Promise<void> {
  const keys: FinaleModelKey[] = ['leverMachine', 'serverRack', 'crtMonitor', 'grimoirePedestal', 'monster', 'operatingTable', 'candle'];
  try {
    const loaded = await Promise.all(keys.map((k) => source.load(FINALE_MODEL_FILES[k])));
    if (isDisposed()) {
      for (const m of loaded) if (m) disposeModel(m);
      return;
    }
    const [leverModel, rackModel, crtModel, pedestalModel, monsterModel, tableModel, candleModel] = loaded;
    const hide = (list: THREE.Object3D[]): void => {
      for (const o of list) o.visible = false;
    };
    /** Runs one swap. A throw leaves that one procedural model in place. */
    const safely = (what: string, model: THREE.Object3D | null | undefined, fn: (m: THREE.Object3D) => boolean): void => {
      if (!model) return;
      try {
        if (!fn(model)) disposeModel(model);
      } catch (err) {
        console.warn(`[frankenet] finale ${what}: ${err instanceof Error ? err.message : String(err)}, keeping the procedural model`);
        disposeModel(model);
      }
    };
    const mount = (model: THREE.Object3D, root: THREE.Group | null, size: readonly [number, number, number], z = 0, shadow = false): boolean => {
      if (!root) return false;
      clayify(model, ctx, shadow);
      // The model's footprint is centred on the root, which stands where the collider and interactable are.
      fitModel(model, { x: 0, z, bottomY: 0, size, facing: [0, 1] });
      root.add(model);
      return true;
    };
    const down = new THREE.Vector3(0, -1, 0);
    const toRoot = (root: THREE.Object3D, p: THREE.Vector3): THREE.Vector3 => root.worldToLocal(p.clone());

    // ---- operating table and monster: swapped together, so the monster never floats over the old table ----
    let chest: Vec3 | null = null;
    const stage = input.stage;
    if (tableModel && monsterModel && stage.table && stage.monster) {
      try {
        clayify(tableModel, ctx, false);
        fitModel(tableModel, { x: 0, z: 0, bottomY: 0, size: STAGE.tableBox, facing: [-1, 0] }); // long axis along Z
        const tableTop = new THREE.Box3().setFromObject(tableModel).max.y;
        clayify(monsterModel, ctx, true);
        // The head is at -X in the file, so facing -X puts it at -Z, the head end of the table.
        fitModel(monsterModel, { x: 0, z: 0, bottomY: tableTop, size: STAGE.monsterBox, facing: [-1, 0] });
        ctx.scope.object(tableModel);
        ctx.scope.object(monsterModel);
        stage.table.visible = false;
        stage.monster.visible = false;

        // The chest: the round port on the monster's chest. The pulsing chest piece sits on it, and the cables end on it.
        // The port is a deep round socket. A ray down its middle finds the bottom, so the rim height is the highest of
        // four rays on a ring just outside it, and the pulsing chest piece sits in the opening at that height.
        const [cx, cz] = MODEL_ANCHORS.monsterChest;
        const ray = (dx: number, dz: number): THREE.Vector3 | null =>
          surfaceHit(monsterModel, monsterModel.localToWorld(new THREE.Vector3(cx + dx, 2, cz + dz)), down);
        // The socket is open all the way through, so a ray down its middle finds nothing: the middle comes from the model.
        const middle = monsterModel.localToWorld(new THREE.Vector3(cx, 0, cz));
        const ring = [ray(0.2, 0), ray(-0.2, 0), ray(0, 0.2), ray(0, -0.2)].filter((h): h is THREE.Vector3 => h !== null);
        if (ring.length > 0) {
          const rimY = Math.max(...ring.map((h) => h.y));
          stage.chestPivot.position.set(middle.x, rimY - 0.01, middle.z);
          stage.chestPivot.scale.setScalar(0.5);
          chest = [middle.x, rimY + 0.05, middle.z];
        }
        // The eyes sit on the face, which looks up (the monster lies on its back).
        const e = MODEL_ANCHORS.monsterEyes;
        stage.eyes.forEach((eye, i) => {
          const side = i === 0 ? -1 : 1;
          const hit = surfaceHit(monsterModel, monsterModel.localToWorld(new THREE.Vector3(e.x, 2, side * e.z)), down);
          if (hit) eye.position.set(hit.x, hit.y + 0.012, hit.z);
          eye.scale.setScalar(0.5);
        });
        // The straps arch over the monster, a little wider than it, and rest on the table.
        const monsterBox = new THREE.Box3().setFromObject(monsterModel);
        const halfWidth = (monsterBox.max.x - monsterBox.min.x) / 2;
        stage.visuals.placeStraps(tableTop + 0.3, [-0.28, 0.3, 0.55], (halfWidth + 0.05) / 0.45);
      } catch (err) {
        console.warn(`[frankenet] finale monster: ${err instanceof Error ? err.message : String(err)}, keeping the procedural monster`);
      }
    } else {
      if (tableModel) disposeModel(tableModel);
      if (monsterModel) disposeModel(monsterModel);
    }

    // ---- lever machine: the arm and the needles stay code built, on the real slot and dials ----
    safely('lever machine', leverModel, (model) => {
      const root = input.roots.lever;
      if (!root || !input.lever) return false;
      clayify(model, ctx, true);
      const s = STAGE.lever;
      const a = MODEL_ANCHORS.lever;
      model.scale.setScalar(s);
      model.rotation.set(0, 0, 0);
      // The body (not the cable that loops out of it) is centred on the root, with its back on the wall at z = -0.1.
      model.position.set(-s * a.body.cx, 0, -0.1 - s * a.body.backZ);
      root.add(model);
      root.updateMatrixWorld(true);
      const front = (mx: number, my: number): THREE.Vector3 | null => {
        const hit = surfaceHit(model, model.localToWorld(new THREE.Vector3(mx, my, 2)), new THREE.Vector3(0, 0, -1));
        return hit ? toRoot(root, hit) : null;
      };
      const pivot = front(a.slot[0], a.slot[1]);
      if (pivot) {
        input.lever.arm.position.set(pivot.x, pivot.y, pivot.z + 0.02);
        input.lever.arm.scale.setScalar(0.8);
      }
      input.lever.needles.forEach((needle, i) => {
        const d = a.dials[i];
        const at = d ? front(d[0], d[1]) : null;
        if (at) needle.position.set(at.x, at.y, at.z + 0.02);
        needle.scale.setScalar(0.8);
      });
      hide(input.hidden.lever);
      // The model reaches farther into the room than the old footprint, so the player cannot walk into it.
      const half = 0.5;
      ctx.registry.addCollider({ id: 'exorcism-lever-machine-model', minX: root.position.x - half, maxX: root.position.x + half, minZ: -6.0, maxZ: -5.2, enabled: true });
      return true;
    });

    // ---- CRT: the monitor stands on the cabinet, and the live chart sits on its glass ----
    safely('crt', crtModel, (model) => {
      const root = input.roots.crt;
      if (!root) return false;
      clayify(model, ctx, true);
      const s = STAGE.crt;
      // The back of the monitor leans on the wall (root z = -5.7, wall z = -6.0).
      placeModel(model, { x: 0, z: -0.3 + (s * 1.0) / 2, bottomY: CRT_CABINET_TOP, scale: s, yaw: 0 });
      root.add(model);
      root.updateMatrixWorld(true);
      const a = MODEL_ANCHORS.crt.screen;
      const hit = surfaceHit(model, model.localToWorld(new THREE.Vector3(a.x, a.y, 2)), new THREE.Vector3(0, 0, -1));
      if (input.crt.screen && hit) {
        const p = toRoot(root, hit);
        input.crt.screen.position.set(p.x, p.y, p.z + 0.004);
        input.crt.screen.scale.set((a.width * s) / CRT_SCREEN.width, (a.height * s) / CRT_SCREEN.height, 1);
      }
      hide(input.hidden.crt);
      if (input.crt.cabinet) input.crt.cabinet.visible = true;
      // The monitor is deeper than the old box, so the front of it is solid too.
      ctx.registry.addCollider({ id: 'crt-model', minX: root.position.x - 0.45, maxX: root.position.x + 0.45, minZ: -6.0, maxZ: -5.2, enabled: true });
      return true;
    });

    // ---- Grimoire pedestal and book: the model carries the book, a soft glow shows over it ----
    safely('pedestal', pedestalModel, (model) => {
      if (!mount(model, input.roots.pedestal, [PEDESTAL_MODEL_SIZE[0], PEDESTAL_MODEL_SIZE[1] + 0.1, PEDESTAL_MODEL_SIZE[2]])) return false;
      hide(input.hidden.pedestal);
      hide(input.hidden.bookBase);
      const mat = input.bookMaterial;
      const alpha = haloTexture(ctx);
      if (mat && alpha && input.roots.pedestal) {
        // The pages' material becomes an additive glow: the visuals keep driving its emissive colour and strength.
        mat.color.set(0x000000);
        mat.alphaMap = alpha;
        mat.transparent = true;
        mat.blending = THREE.AdditiveBlending;
        mat.depthWrite = false;
        mat.needsUpdate = true;
        const top = new THREE.Box3().setFromObject(model).max.y;
        const halo = new THREE.Mesh(ctx.scope.geometry(new THREE.PlaneGeometry(0.9, 0.9)), mat);
        halo.name = 'grimoire-glow';
        halo.rotation.x = -Math.PI / 2;
        halo.position.set(0, top + 0.03, 0);
        input.roots.pedestal.add(halo);
      }
      return true;
    });

    // ---- racks: one loaded copy, drawn ten times. The LEDs move onto the real front of the rack ----
    let rackTop = RACK_CABLE_START_Y;
    if (rackModel && input.racks) {
      try {
        await simplifyModel(rackModel, RACK_MODEL_TRIANGLES);
        if (isDisposed()) {
          disposeModel(rackModel);
          return;
        }
        const { fitted } = instanceModel(rackModel, input.placements, RACK_MODEL_SIZE, ctx);
        input.racks.visible = false;
        const box = new THREE.Box3().setFromObject(fitted);
        const height = box.max.y;
        rackTop = height + 0.04;
        // LEDs: two rows on the upper front, each on the surface the ray finds from the room side (+X).
        const rows = { amberY: height * 0.89, greenY: height * 0.835, zFrom: -0.17, zTo: 0.17 };
        const x = (z: number, y: number): number => {
          const hit = surfaceHit(fitted, new THREE.Vector3(3, y, z), new THREE.Vector3(-1, 0, 0));
          return (hit ? hit.x : box.max.x) + 0.006;
        };
        const slots = rackLedSlots({ x, ...rows });
        [slots.amber, slots.green].forEach((row, gi) => {
          const group = input.ledGroups[gi];
          if (!group) return;
          const next = ledMatrices(input.rackItems, row);
          group.base.length = 0;
          group.base.push(...next);
        });
      } catch (err) {
        input.racks.visible = true;
        console.warn(`[frankenet] finale racks: ${err instanceof Error ? err.message : String(err)}, keeping the procedural racks`);
      }
    } else if (rackModel) {
      disposeModel(rackModel);
    }

    // ---- cables: from the top of each rack to the chest, whatever was swapped ----
    if (input.cables) placeCables(input.cables.mesh, input.cables.items, rackTop, chest ?? [CHEST_POS[0], CHEST_POS[1], CHEST_POS[2]]);

    // ---- candles: the dish keeps its stand, the wax comes from the shared candle model ----
    safely('candles', candleModel, (model) => {
      const stands = input.stands;
      stands.mesh.geometry = ctx.scope.geometry(buildCandleStandGeometry(false));
      instanceCandles(
        model,
        stands.candles.map((p) => ({ x: p[0], y: DISH_TOP_Y, z: p[2] })),
        CANDLE_TOP_Y - DISH_TOP_Y,
        ctx,
        'finale-candles',
      );
      return true;
    });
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
