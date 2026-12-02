import * as THREE from 'three';
import { CONFIG } from '../../engine/config';
import type { Door } from '../../engine/door';
import type { FloorContext, FloorModule } from '../../engine/floorContext';
import { flickerFactor, tickOf } from '../../engine/flicker';
import { disposeModel } from '../../engine/glbLoader';
import { PALETTE } from '../../engine/palette';
import { createBrowserTextureSource } from '../../engine/textureSource';
import type { Collider } from '../../engine/registry';
import { ART_FILES, buildFloorPanel, createArtTextureSource, fitTexture, loadArt, skin } from '../shared/artTextures';
import type { TextureSource } from '../shared/artTextures';
import { KIT, useVertexColors } from '../shared/clayKit';
import { BlockBuilder } from '../shared/blocks';
import { propCollider } from '../shared/layoutColliders';
import type { PropSpec, Vec3 } from '../types';
import { buildCandleStandGeometry, buildFlameGeometry, buildSignalCandleGeometry } from './candleMesh';
import { Floor2Controller } from './controller';
import type { CardId, Floor2Deps } from './deps';
import { buildDoorGeometry } from './doorMesh';
import { clayify, createFloor2ModelSource, FIREPLACE_MODEL_SIZE, FLOOR2_MODEL_FILES, fitModel, instanceCandleModel } from './floor2Models';
import type { CandlePlacement, ModelSource } from './floor2Models';
import { drawBoardLetters, LETTER_CANVAS, LETTERS_Y, MAP_SIZE, MAP_Y } from './boardTop';
import { CARD_CANVAS, drawCardFace } from './cardFace';
import { buildOuijaLetteringGeometry, buildOuijaTableGeometry, buildPlanchetteGeometry } from './ouijaTableMesh';
import { buildPlaqueGeometry, PLAQUE_SIZE } from './plaqueMesh';
import { buildRoomGeometry, FIREPLACE } from './roomMesh';
import { buildCardGeometry, buildSideTableGeometry } from './sideTableMesh';
import type { CardSymbol } from './sideTableMesh';
import { CARD_TITLE } from './strings';
import { Floor2Visuals } from './visuals';
import {
  CANDLE_BODY,
  FLAME_MAX_HEIGHT,
  FLOOR2_COLORS,
  FLOOR2_LAYOUT,
  PLANCHETTE_BASE,
  ROOM_CANDLES,
  SIGNAL_CANDLE_NAMES,
  SIGNAL_CANDLE_POS,
  SIGNAL_FLAME_POS,
  SIGN_POS,
  flameHeightMetres,
  type SignalCandleName,
} from './layout';

export type { SignalCandleName };

interface Flame {
  mesh: THREE.Mesh;
  baseY: number;
}

/** Flame meshes of the mounted Floor 2. Empty when it is not mounted. */
const flames = new Map<SignalCandleName, Flame>();

/**
 * Sets the height of a signal candle flame. `normalised` is clamped to 0..1.
 * A later spec drives this from data. Does nothing when Floor 2 is not mounted.
 */
export function setFlameHeight(name: SignalCandleName, normalised: number): void {
  const f = flames.get(name);
  if (!f) return;
  const h = flameHeightMetres(normalised);
  f.mesh.scale.y = h; // the flame geometry is 1 m tall
  f.mesh.position.y = f.baseY + h / 2;
}

/** Hides a flame (missing signal) or sets its height. */
function setFlameState(name: SignalCandleName, n01: number | null): void {
  const f = flames.get(name);
  if (!f) return;
  f.mesh.visible = n01 !== null;
  if (n01 !== null) setFlameHeight(name, n01);
}

const CARD_OF_MESH: Readonly<Record<string, CardId>> = {
  'tarot-power': 'power-cut',
  'tarot-bgp': 'broken-route',
  'tarot-firewall': 'firewall',
};

const CARD_SYMBOL: Readonly<Record<string, CardSymbol>> = {
  'tarot-power': 'bolt',
  'tarot-bgp': 'route',
  'tarot-firewall': 'wall',
};

export interface Floor2Options {
  /** Where optional .glb models come from. Default: the page's own `/assets/models/`, or none outside a browser. */
  models?: ModelSource | null;
  /** Where the wall, floor and ouija map textures come from. Default: the page's `/assets/textures/`, or none outside a browser. */
  textures?: TextureSource | null;
  /** Where the Tarot card art comes from. Default: the page's `/assets/sprites/`, or none outside a browser. */
  sprites?: TextureSource | null;
}

/** Folder of the Tarot card art, and the file of each card. */
const SPRITE_DIR = '/assets/sprites/';
const CARD_ART: Readonly<Record<CardId, string>> = {
  'power-cut': 'tarot-power-cut.webp',
  'broken-route': 'tarot-broken-route.webp',
  firewall: 'tarot-firewall.webp',
};
/** Colour gains for the textured surfaces. The textures are darker than bare clay and the ward is lit by candles. */
const WALL_GAIN = 1.5;
const FLOOR_GAIN = 1.5;
const MAP_GAIN = 1.6;
const CARD_GAIN = 1.5;
/** The floor panel stands this high: above the planks (top at 2 mm), below the rug (14 mm). */
const FLOOR_PANEL_Y = 0.005;
/** The card face is a plane laid on the card, a little inside its border. */
const CARD_FACE_SIZE: readonly [number, number] = [0.27, 0.405];
const CARD_FACE_Y = 0.0085;
/** Flame glow at a flicker factor of 1. */
const FLAME_EMISSIVE = 1.3;

/**
 * Floor 2 (Seance Ward). Without `deps` it is the inert scene: no IODA call, verdict or card placement.
 * With `deps` the Floor2Controller drives the floor and Floor2Visuals shows the real outage case.
 * Every prop is a procedural clay model (one file each, next to this one). A matching .glb in
 * `public/assets/models/` replaces the static model of the ouija table, the side table and the candles when it exists.
 */
export function createFloor2(deps?: Floor2Deps, options: Floor2Options = {}): FloorModule {
  let scope: { disposeAll(): void } | null = null;
  let planchette: THREE.Object3D | null = null;
  let clock: { time: number } | null = null;
  let camera: { position: { x: number; z: number } } | null = null;
  let controller: Floor2Controller | null = null;
  let visuals: Floor2Visuals | null = null;
  let offInteract: (() => void) | null = null;
  let source: ModelSource | null = null;
  const textureSources: TextureSource[] = [];
  let disposed = false;
  let flameMaterial: THREE.MeshStandardMaterial | null = null;
  let flickerTick = Number.NaN;
  let calm = false;
  const layout = FLOOR2_LAYOUT;

  return {
    layout,
    mount(scene, ctx) {
      scope = ctx.scope;
      clock = ctx.clock;
      camera = ctx.camera;
      disposed = false;
      flickerTick = Number.NaN;
      calm = ctx.reducedMotion;
      flames.clear();
      const b = new BlockBuilder(ctx);
      const c = FLOOR2_COLORS;
      let door: Door | null = null;
      const cards = new Map<CardId, THREE.Object3D>();

      // One clay material with vertex colours serves every static model.
      const kit = useVertexColors(ctx.clay({ color: 0xffffff }));
      const wallSkin = useVertexColors(ctx.clay({ color: 0xffffff }));
      let wallGeometry: THREE.BufferGeometry | null = null;
      const own = <G extends THREE.BufferGeometry>(g: G): G => ctx.scope.geometry(g);
      const mesh = (name: string, geometry: THREE.BufferGeometry, at: Vec3, cast = false): THREE.Mesh => {
        const m = new THREE.Mesh(geometry, kit);
        m.name = name;
        m.position.set(at[0], at[1], at[2]);
        m.castShadow = cast;
        m.receiveShadow = true;
        return ctx.scope.object(m);
      };
      const solid = (spec: PropSpec): void => {
        if (spec.solid) ctx.registry.addCollider({ ...propCollider(spec), enabled: true } satisfies Collider);
      };
      const interactable = (spec: PropSpec, object: THREE.Object3D): void => {
        if (spec.prompt === undefined) return;
        ctx.registry.addInteractable({ name: spec.name, object, prompt: spec.prompt, locked: false, enabled: true });
      };
      /** A prop that is one merged clay mesh, with its collider, prompt and place in the .glb loader. */
      const prop = (spec: PropSpec, geometry: THREE.BufferGeometry, at: Vec3): THREE.Mesh => {
        const m = mesh(spec.name, own(geometry), at, spec.hero);
        ctx.glb.register({ name: spec.name, object: m, hero: spec.hero });
        solid(spec);
        interactable(spec, m);
        return m;
      };

      b.registerLayoutBasics(layout);

      // ---- optional .glb art: created once, up front, so the room shell below can tell whether a fireplace
      // model is coming and leave the procedural hearth out of its one merged geometry ----
      const models = options.models === undefined ? createFloor2ModelSource() : options.models;
      source = models;

      // ---- the room: floor, rug, walls, trim, fireplace, windows, frames and the doorway ----
      const doorSpec = layout.props.find((p) => p.kind === 'door');
      if (doorSpec) {
        const room = buildRoomGeometry(layout.room, { x: doorSpec.position[0], width: doorSpec.size[0], height: doorSpec.size[1] }, !models);
        mesh('room-shell', own(room.shell), [0, 0, 0]);
        // The walls and wainscot panels are their own mesh and material, so wood-ouija.webp can go on them alone.
        const wallMesh = new THREE.Mesh(own(room.walls), wallSkin);
        wallMesh.name = 'room-walls';
        wallMesh.receiveShadow = true;
        ctx.scope.object(wallMesh);
        wallGeometry = room.walls;
      }

      // ---- props ----
      let tableBody: THREE.Mesh | null = null;
      let oldLettering: THREE.Mesh | null = null;
      let sideTableBody: THREE.Mesh | null = null;
      for (const spec of layout.props) {
        const [px, , pz] = spec.position;
        if (spec.kind === 'door') {
          // The door keeps its state machine, collider and prompt from the shared builder. Only its shape changes.
          door = b.door(spec, c.door, { exit: true, zone: 'finale-door-zone' });
          const doorMesh = scene.getObjectByName(spec.name) as THREE.Mesh | undefined;
          if (doorMesh) {
            doorMesh.geometry = own(buildDoorGeometry());
            doorMesh.material = kit;
          }
        } else if (spec.name === 'ouija-table') {
          tableBody = prop(spec, buildOuijaTableGeometry(), [0, 0, 0]);
          // The raised lettering rides on the table, so a model that replaces the table takes it away too.
          const lettering = new THREE.Mesh(own(buildOuijaLetteringGeometry()), kit);
          lettering.name = 'ouija-lettering';
          lettering.receiveShadow = true;
          tableBody.add(lettering);
          oldLettering = lettering;
        } else if (spec.name === 'planchette') {
          planchette = mesh(spec.name, own(buildPlanchetteGeometry()), spec.position, spec.hero);
          ctx.glb.register({ name: spec.name, object: planchette, hero: spec.hero });
        } else if (spec.name === 'side-table') {
          sideTableBody = prop(spec, buildSideTableGeometry(), [px, 0, pz]);
        } else if (spec.name.startsWith('tarot')) {
          const symbol = CARD_SYMBOL[spec.name] ?? 'bolt';
          const m = prop(spec, buildCardGeometry(symbol), spec.position);
          const id = CARD_OF_MESH[spec.name];
          if (id) cards.set(id, m);
        } else if (spec.name.startsWith('candle')) {
          // The signal candles are drawn together below as one InstancedMesh.
        } else {
          // A prop this file has no model for stays a plain box, so it is never invisible.
          b.block(spec, c.table);
        }
      }

      // ---- the board top: a plane laid over the table top (not the legs). It is dried blood red until the map loads. ----
      // With data (deps) it is always there, as before. Without data it appears only when the map arrives.
      const mapMaterial = ctx.clay({ color: PALETTE.driedBlood });
      const mapPlane = new THREE.Mesh(own(new THREE.PlaneGeometry(MAP_SIZE[0], MAP_SIZE[1])), mapMaterial);
      mapPlane.name = 'map-plane';
      mapPlane.rotation.x = -Math.PI / 2;
      mapPlane.position.set(0, MAP_Y, 0);
      mapPlane.receiveShadow = true;
      if (deps) ctx.scope.object(mapPlane);

      // ---- candles: three signal candles and four stands, each one InstancedMesh with one shared geometry ----
      const candleGeo = own(buildSignalCandleGeometry());
      const signalItems = SIGNAL_CANDLE_NAMES.map((n) => ({ position: [SIGNAL_CANDLE_POS[n][0], 0, SIGNAL_CANDLE_POS[n][2]] as Vec3 }));
      const signalCandles = b.instanced('signal-candles', candleGeo, kit, signalItems);
      b.instanced(
        'candle-stands',
        own(buildCandleStandGeometry()),
        kit,
        ROOM_CANDLES.map((p) => ({ position: [p[0], 0, p[2]] as Vec3 })),
      );

      // ---- the entity sign: an oak plaque in a brass frame, hung from the ceiling. The text plate is drawn in front of it ----
      const chain = layout.room.height - (SIGN_POS[1] + PLAQUE_SIZE[1] / 2) + 0.05;
      mesh('entity-sign', own(buildPlaqueGeometry(chain)), SIGN_POS);

      // ---- flames: one shared teardrop geometry and one shared emissive material, so one flicker drives all of them ----
      const flameGeo = own(buildFlameGeometry());
      const flameMat = ctx.clay({ color: KIT.amberDark, emissive: PALETTE.amberCandle });
      flameMat.emissiveIntensity = FLAME_EMISSIVE;
      flameMaterial = flameMat;
      // Room candle flames: one InstancedMesh, one draw call, short and still. The rig lights them.
      b.instanced(
        'room-flames',
        flameGeo,
        flameMat,
        ROOM_CANDLES.map((p) => ({ position: [p[0], p[1] + 0.02, p[2]] as Vec3, scale: [1, 0.12, 1] as Vec3 })),
      );

      // One flame per signal candle. Each has a point light registered with the rig, which flickers them.
      for (const name of SIGNAL_CANDLE_NAMES) {
        const pos = SIGNAL_FLAME_POS[name];
        const baseY = CANDLE_BODY[1];
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.name = `flame-${name.slice('candle-'.length)}`;
        flame.position.set(pos[0], baseY + FLAME_MAX_HEIGHT / 2, pos[2]);
        flame.scale.y = FLAME_MAX_HEIGHT;
        ctx.scope.object(flame);
        flames.set(name, { mesh: flame, baseY });

        const light = new THREE.PointLight(
          PALETTE.amberCandle,
          CONFIG.lighting.candleIntensity,
          CONFIG.lighting.candleDistance,
          CONFIG.lighting.candleDecay,
        );
        light.name = `light-${name}`;
        light.position.set(pos[0], pos[1] + FLAME_MAX_HEIGHT, pos[2]);
        ctx.rig.addCandleLight(light);
      }

      // Room candles light through the rig. With the three signal lights the floor stays at
      // 7 point lights, under the limit of 8.
      ctx.rig.build({ candles: ROOM_CANDLES, spawn: layout.spawn.position, room: layout.room });

      // ---- optional .glb art: replaces the static model, never the planchette, cards or flames ----
      if (models) {
        const sideSpec = layout.props.find((p) => p.name === 'side-table');
        const tableSpec = layout.props.find((p) => p.name === 'ouija-table');
        void upgradeFromModels(models, () => disposed, ctx, {
          table: tableBody && tableSpec ? { body: tableBody, spec: tableSpec } : null,
          side: sideTableBody && sideSpec ? { body: sideTableBody, spec: sideSpec } : null,
          candles: signalCandles,
          placements: signalItems.map((i) => ({ x: i.position[0], z: i.position[2] })),
          fireplace: { x: FIREPLACE.x, z: -layout.room.depth / 2 },
        });
      }

      // ---- optional image art, loaded with this floor: walls, floor, the ouija map and the Tarot card faces ----
      const textures = options.textures === undefined ? createArtTextureSource() : options.textures;
      const sprites = options.sprites === undefined ? createBrowserTextureSource(SPRITE_DIR) : options.sprites;
      for (const t of [textures, sprites]) if (t) textureSources.push(t);
      if (textures) {
        void upgradeTextures(textures, () => disposed, ctx, {
          wallSkin,
          wallGeometry,
          mapPlane,
          mapMaterial,
          oldLettering,
          room: layout.room,
        });
      }
      if (sprites) void upgradeCards(sprites, () => disposed, ctx, cards);

      if (deps && planchette && door) {
        const vis = new Floor2Visuals({
          ctx,
          builder: b,
          scene,
          planchette,
          cards,
          door,
          flames: { set: setFlameState },
        });
        const ctl = new Floor2Controller(deps, vis);
        visuals = vis;
        controller = ctl;
        // E at the side table (or one of its cards) reopens the card overlay after Escape closed it.
        offInteract = ctx.events.on('interact', ({ name }) => {
          if (name === 'side-table' || name.startsWith('tarot')) ctl.reopenCards();
        });
        ctl.mount();
      }
    },

    /** Planchette idle sway until a case is shown. Reads the stepped Stop_Motion_Clock, never raw frame time. */
    update() {
      if (!planchette || !clock) return;
      const tick = tickOf(clock.time);
      if (tick !== flickerTick) {
        flickerTick = tick;
        flickFlames(tick, calm, flameMaterial);
      }
      if (controller && visuals && deps) {
        controller.tick(deps.now());
        // Judge Tour: the script walks the camera to the Finale door zone on the injected clock.
        const pose = controller.tourPose;
        if (pose && camera) {
          camera.position.x = pose.x;
          camera.position.z = pose.z;
        }
        visuals.update(clock.time);
        if (visuals.controlsPlanchette) return;
      }
      const t = clock.time;
      planchette.position.x = PLANCHETTE_BASE[0] + Math.sin(t * 0.9) * 0.25;
      planchette.position.z = PLANCHETTE_BASE[2] + Math.sin(t * 0.7 + 1) * 0.15;
      planchette.rotation.y = Math.sin(t * 1.3) * 0.3;
    },

    dispose() {
      disposed = true;
      source?.dispose();
      source = null;
      for (const t of textureSources) t.dispose();
      textureSources.length = 0;
      offInteract?.();
      offInteract = null;
      controller?.dispose();
      controller = null;
      visuals = null;
      flames.clear();
      flameMaterial = null;
      planchette = null;
      clock = null;
      camera = null;
      scope?.disposeAll();
    },
  };
}

/**
 * One flicker for every flame: the same stepped factor the rig uses for its first light, so all flames dim and
 * brighten together, 12 times a second. With reduced motion the flames hold still.
 */
function flickFlames(tick: number, calm: boolean, material: THREE.MeshStandardMaterial | null): void {
  if (!material) return;
  const k = calm ? 1 : flickerFactor(tick, 0);
  material.emissiveIntensity = FLAME_EMISSIVE * k;
  for (const f of flames.values()) {
    // Width follows the flame's height, so an ember stays slim. Height is left to setFlameHeight.
    const w = (0.55 + 0.45 * (f.mesh.scale.y / FLAME_MAX_HEIGHT)) * k;
    f.mesh.scale.x = w;
    f.mesh.scale.z = w;
  }
}

interface UpgradeInput {
  table: { body: THREE.Mesh; spec: PropSpec } | null;
  side: { body: THREE.Mesh; spec: PropSpec } | null;
  candles: THREE.InstancedMesh;
  placements: CandlePlacement[];
  /** Footprint centre of the fireplace, on the inner face of the north wall. */
  fireplace: { x: number; z: number };
}

/**
 * Loads the optional models once each and swaps them in. A missing file leaves the procedural model (the room
 * shell already left the procedural fireplace out, by the time this call starts, so a missing fireplace file
 * would leave a bare patch of wall; see `createFloor2` where the shell's `withFireplace` flag mirrors whether
 * a model source exists at all, not whether this particular file loads). The loaded candle is reused for all
 * three signal candles through `instanceCandleModel`. Never throws.
 */
async function upgradeFromModels(source: ModelSource, isDisposed: () => boolean, ctx: FloorContext, input: UpgradeInput): Promise<void> {
  try {
    const [tableModel, sideModel, candleModel, fireplaceModel] = await Promise.all([
      source.load(FLOOR2_MODEL_FILES.ouijaTable),
      source.load(FLOOR2_MODEL_FILES.sideTable),
      source.load(FLOOR2_MODEL_FILES.candle),
      source.load(FLOOR2_MODEL_FILES.fireplace),
    ]);
    if (isDisposed()) {
      for (const m of [tableModel, sideModel, candleModel, fireplaceModel]) if (m) disposeModel(m);
      return;
    }
    /** Fits a model inside the collider of `target` (facing the room), stands it on the floor and hides the clay body. */
    const swap = (model: THREE.Object3D | null, target: UpgradeInput['table'], facing: readonly [number, number], shadow: boolean): void => {
      if (!model) return;
      if (!target) {
        disposeModel(model);
        return;
      }
      clayify(model, ctx, shadow);
      const [x, , z] = target.spec.position;
      fitModel(model, { x, z, bottomY: 0, size: target.spec.size, facing });
      ctx.scope.object(model);
      target.body.visible = false; // the body stays in the scene so the prompt ray and the .glb loader still find it
    };
    swap(tableModel, input.table, [0, 1], true); // the player stands south of the table
    swap(sideModel, input.side, [1, 0], false); // the side table's drawers face east, into the room
    if (candleModel) {
      instanceCandleModel(candleModel, input.placements, CANDLE_BODY, ctx);
      input.candles.visible = false;
    }
    if (fireplaceModel) {
      // The room shell already left the hearth out: nothing to hide, just stand the model against the wall.
      clayify(fireplaceModel, ctx, false);
      fitModel(fireplaceModel, { x: input.fireplace.x, z: input.fireplace.z, bottomY: 0, size: FIREPLACE_MODEL_SIZE, facing: [0, 1] });
      ctx.scope.object(fireplaceModel);
    }
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] floor 2 models: ${err instanceof Error ? err.message : String(err)}, keeping the procedural models`);
  }
}

interface TextureTargets {
  wallSkin: THREE.MeshStandardMaterial;
  wallGeometry: THREE.BufferGeometry | null;
  mapPlane: THREE.Mesh;
  mapMaterial: THREE.MeshStandardMaterial;
  oldLettering: THREE.Mesh | null;
  room: { readonly width: number; readonly depth: number };
}

/**
 * Loads wood-ouija.webp, floor-flagstone.webp and ouija-world-map.webp. The wood goes on the walls and wainscot panels, the
 * flagstone on a floor panel laid just over the planks, and the map on the board top with the letters A to Z, YES and NO
 * drawn around its edge. A file that fails leaves its surface as it was. Never throws.
 */
async function upgradeTextures(source: TextureSource, isDisposed: () => boolean, ctx: FloorContext, t: TextureTargets): Promise<void> {
  const loaded = await loadArt(source, isDisposed, 'floor2', [ART_FILES.wood, ART_FILES.flagstone, ART_FILES.map]);
  if (!loaded) return;
  const [wood, flagstone, map] = loaded;
  if (wood && t.wallGeometry) skin(ctx, wood, { material: t.wallSkin, geometries: [t.wallGeometry], gain: WALL_GAIN });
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
  if (map) {
    ctx.scope.texture(fitTexture(map));
    t.mapMaterial.map = map;
    t.mapMaterial.color.setScalar(MAP_GAIN);
    t.mapMaterial.needsUpdate = true;
    if (!t.mapPlane.parent) ctx.scope.object(t.mapPlane);
    addBoardLetters(ctx);
    if (t.oldLettering) t.oldLettering.visible = false;
  }
}

/** The letters A to Z, YES and NO on a transparent plane over the map. Unlit, so they stay readable in the dark ward. */
function addBoardLetters(ctx: FloorContext): void {
  const canvas = document.createElement('canvas');
  canvas.width = LETTER_CANVAS[0];
  canvas.height = LETTER_CANVAS[1];
  const g = canvas.getContext('2d');
  if (!g) return;
  drawBoardLetters(g);
  const tex = ctx.scope.texture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const material = ctx.scope.material(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  const plane = new THREE.Mesh(ctx.scope.geometry(new THREE.PlaneGeometry(MAP_SIZE[0], MAP_SIZE[1])), material);
  plane.name = 'board-letters';
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(0, LETTERS_Y, 0);
  ctx.scope.object(plane);
}

/**
 * Loads the three card faces and lays each on its card: the art with the card name in readable text under it, as one
 * plane that is a child of the card, so it moves with the card and burning the card hides it. A file that fails leaves the
 * procedural card. Never throws.
 */
async function upgradeCards(source: TextureSource, isDisposed: () => boolean, ctx: FloorContext, cards: ReadonlyMap<CardId, THREE.Object3D>): Promise<void> {
  const ids = [...cards.keys()];
  const loaded = await loadArt(source, isDisposed, 'floor2 cards', ids.map((id) => CARD_ART[id]));
  if (!loaded) return;
  ids.forEach((id, i) => {
    const art = loaded[i];
    const card = cards.get(id);
    if (!art || !card) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = CARD_CANVAS[0];
      canvas.height = CARD_CANVAS[1];
      const g = canvas.getContext('2d');
      const image = art.image as CanvasImageSource & { width: number; height: number };
      if (!g || !image) return;
      drawCardFace(g, image, CARD_TITLE[id]);
      // The image was only a source for the canvas, so it never goes to the GPU.
      art.dispose();
      const tex = ctx.scope.texture(new THREE.CanvasTexture(canvas));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.anisotropy = 8;
      const material = ctx.clay({ color: 0xffffff, map: tex });
      material.color.setScalar(CARD_GAIN);
      const face = new THREE.Mesh(ctx.scope.geometry(new THREE.PlaneGeometry(CARD_FACE_SIZE[0], CARD_FACE_SIZE[1])), material);
      face.name = `card-face-${id}`;
      face.rotation.x = -Math.PI / 2;
      face.position.y = CARD_FACE_Y;
      card.add(face);
    } catch (err) {
      console.warn(`[frankenet] floor2 card "${id}": ${err instanceof Error ? err.message : String(err)}, keeping the procedural card`);
    }
  });
}
