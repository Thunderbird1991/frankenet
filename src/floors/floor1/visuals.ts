// Floor 1 visuals: lanterns (one InstancedMesh), archway labels and door text (one canvas atlas, one draw call),
// wall closures for unused archways, door locks. Three.js lives here, never in the controller.
// The render loop reads only the corridor models: the traceroute is read once when the models are built.
import * as THREE from 'three';
import type { Door } from '../../engine/door';
import type { FloorContext } from '../../engine/floorContext';
import { CONFIG } from '../../engine/config';
import { flickerFactor, tickOf } from '../../engine/flicker';
import { PALETTE } from '../../engine/palette';
import type { Collider } from '../../engine/registry';
import type { BlockBuilder } from '../shared/blocks';
import type { Target } from './config';
import type { CorridorModel, LanternState } from './corridorModel';
import type { FlashMode, Floor1VisualsPort } from './deps';
import {
  CORRIDORS,
  CORRIDOR_X,
  CORRIDOR_WIDTH,
  END_Z,
  FLOOR1_COLORS,
  FLOOR1_LAYOUT,
  HALL_SCONCES,
  NORTH_Z,
  corridorLayout,
  type CorridorLetter,
} from './layout';
import { LANTERN_IRON_COLOR, buildLanternCoreGeometry, buildLanternFrameGeometry } from './lanternMesh';
import type { NearestLantern } from './controller';

const ATLAS = { width: 1024, rows: 3, cellW: 512, cellH: 170 } as const;
const ATLAS_HEIGHT = ATLAS.rows * ATLAS.cellH;
const PLATE = { w: 1.5, h: 0.5 } as const;
const LABEL_Y = 2.75;
const LABEL_Z = NORTH_Z + 0.16; // in front of the route-sign block (front face at NORTH_Z + 0.15)
const DOOR_TEXT_Y = 2.85; // between the door top (2.4 m) and the ceiling (3.2 m), on the corridor end wall
const DOOR_TEXT_Z = END_Z + 0.02;
const MIN_CAPACITY = 64;
/** Largest letter size on a sign (px of the atlas cell) and on a door text. */
const LABEL_PX = 44;
const DOOR_PX = 64;
/** Sign background: near black, so the bone text has a contrast ratio above 10:1. */
const PLATE_BACKGROUND = '#150f1c';
const CLOSURE_DEPTH = 0.27;
/** cos(40 degrees): a lantern counts as looked at when it is within 40 degrees of the view direction. */
const LOOK_MIN_DOT = 0.766;

/** Brightness factors. All of them are plain numbers, never telemetry. */
const LEVEL = { dim: 0.6, flickerStatic: 0.85, dark: 0.45 } as const;

/** Strobe level at a stop-motion tick: 1 or `dim`. Strobe flips every 4 ticks (3 times a second), pulse once a second. */
export function strobeLevel(tick: number, mode: FlashMode): number {
  const period = mode === 'pulse' ? 12 : 4;
  return Math.floor(tick / period) % 2 === 0 ? 1 : LEVEL.dim;
}

export interface Floor1VisualsOptions {
  ctx: FloorContext;
  builder: BlockBuilder;
  doors: ReadonlyMap<CorridorLetter, Door>;
  /** Meshes of the route-sign blocks and the doors, hidden for an unused corridor. */
  signs: ReadonlyMap<CorridorLetter, THREE.Object3D>;
  doorMeshes: ReadonlyMap<CorridorLetter, THREE.Object3D>;
  wallHeight: number;
  /** The scene the lantern mesh is added to. */
  scene: THREE.Object3D;
  /** Stone plug model for the closures. Without it they stay plain boxes. */
  closure?: { geometry: THREE.BufferGeometry; material: THREE.Material };
}

export class Floor1Visuals implements Floor1VisualsPort {
  private readonly ctx: FloorContext;
  private readonly g2d: CanvasRenderingContext2D | null;
  private readonly atlas: THREE.CanvasTexture | null;
  private readonly plateGeo: THREE.BufferGeometry;
  private readonly plateMesh: THREE.Mesh;
  // One geometry and one material per part, shared by every lantern: an iron frame and a glowing core.
  private readonly frameGeo: THREE.BufferGeometry;
  private readonly frameMat: THREE.MeshStandardMaterial;
  private readonly coreGeo: THREE.BufferGeometry;
  private readonly coreMat: THREE.MeshBasicMaterial;
  // A soft additive halo around each core, so a lantern glows even where no point light reaches it.
  private readonly haloGeo: THREE.BufferGeometry;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private halos: THREE.InstancedMesh | null = null;
  private lanterns: THREE.InstancedMesh | null = null;
  private frames: THREE.InstancedMesh | null = null;
  private ly: number[] = [];
  /** Scratch for the nearest-lantern pick, so the per-frame light move allocates nothing. */
  private readonly pickIdx: number[] = [];
  private readonly pickDist: number[] = [];
  private playerX = FLOOR1_LAYOUT.spawn.position[0];
  private playerZ = FLOOR1_LAYOUT.spawn.position[2];
  private lightsDirty = true;
  /** Point lights that sit inside the lanterns nearest the spawn. The rig flickers them. */
  private readonly lanternLights: THREE.PointLight[] = [];
  private capacity = 0;
  private readonly closures = new Map<CorridorLetter, { mesh: THREE.Object3D; collider: Collider }>();
  private readonly used = new Set<CorridorLetter>();
  private archOpen = false;

  private states: LanternState[] = [];
  private lx: number[] = [];
  private lz: number[] = [];
  private lLetter: CorridorLetter[] = [];
  private lIndex: number[] = [];
  private animated: number[] = [];
  private lastTick = Number.NaN;
  private reducedMotion = false;
  private flashMode: FlashMode = 'strobe';
  private readonly base = {
    amber: new THREE.Color(PALETTE.amberCandle),
    red: new THREE.Color(PALETTE.cursedRed),
    dark: new THREE.Color(PALETTE.bruisedPurple),
  };
  private readonly tmp = new THREE.Color();
  private readonly nearestOut: { letter: CorridorLetter; index: number; distance: number } = { letter: 'a', index: 0, distance: 0 };

  constructor(private readonly o: Floor1VisualsOptions) {
    this.ctx = o.ctx;
    const { ctx } = o;

    // Atlas: 6 cells (a label and a door text for each corridor) drawn on one canvas, one texture, one mesh.
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = ATLAS.width;
      canvas.height = ATLAS_HEIGHT;
      this.g2d = canvas.getContext('2d');
      this.atlas = ctx.scope.texture(new THREE.CanvasTexture(canvas));
      this.atlas.colorSpace = THREE.SRGBColorSpace;
      this.atlas.generateMipmaps = false; // re-uploaded whenever the Target changes: skip the mip chain
      this.atlas.minFilter = THREE.LinearFilter;
    } else {
      this.g2d = null;
      this.atlas = null;
    }
    this.plateGeo = ctx.scope.geometry(this.buildPlateGeometry());
    // Unlit, so the three signs and the three door texts are exactly as bright whatever the lanterns and sconces do around them.
    const plateMat = ctx.scope.material(new THREE.MeshBasicMaterial({ map: this.atlas }));
    this.plateMesh = new THREE.Mesh(this.plateGeo, plateMat);
    this.plateMesh.name = 'floor1-plates';
    this.plateMesh.frustumCulled = false; // positions are rewritten when the corridors change
    ctx.scope.object(this.plateMesh);

    // Lanterns: a dark iron clay frame and a glowing core. The core is unlit, so it glows like the rig's flames,
    // and its per-instance colour carries the hop state (steady, flicker, strobe, dark).
    this.frameGeo = ctx.scope.geometry(buildLanternFrameGeometry());
    this.frameMat = ctx.clay({ color: LANTERN_IRON_COLOR });
    this.coreGeo = ctx.scope.geometry(buildLanternCoreGeometry());
    this.coreMat = ctx.scope.material(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.haloGeo = ctx.scope.geometry(new THREE.IcosahedronGeometry(0.12, 1).translate(0, -0.02, 0));
    this.haloMat = ctx.scope.material(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );

    // Lantern lights share the point light budget with the hall sconces. The rig flickers them (stop motion).
    // They stay hidden until buildCorridors reads the real lantern positions.
    const lightCount = Math.max(0, CONFIG.lighting.maxPointLights - HALL_SCONCES.length);
    for (let i = 0; i < lightCount; i++) {
      const light = new THREE.PointLight(
        PALETTE.amberCandle,
        CONFIG.lighting.candleIntensity,
        CONFIG.lighting.candleDistance,
        CONFIG.lighting.candleDecay,
      );
      light.name = `lantern-light-${i}`;
      light.visible = false;
      ctx.rig.addCandleLight(light);
      this.lanternLights.push(light);
    }

    // Closures for the archways. All closed until the first models arrive.
    const h = o.wallHeight;
    for (const letter of CORRIDORS) {
      const x = CORRIDOR_X[letter];
      const mesh = o.builder.visualBox(
        `closure-${letter}`,
        [x, h / 2, NORTH_Z - CLOSURE_DEPTH / 2],
        [CORRIDOR_WIDTH, h, CLOSURE_DEPTH],
        FLOOR1_COLORS.wall,
      );
      if (o.closure) {
        mesh.geometry = o.closure.geometry;
        mesh.material = o.closure.material;
      }
      const collider: Collider = {
        id: `closure-${letter}`,
        minX: x - CORRIDOR_WIDTH / 2,
        maxX: x + CORRIDOR_WIDTH / 2,
        minZ: NORTH_Z - CLOSURE_DEPTH,
        maxZ: NORTH_Z,
        enabled: true,
      };
      ctx.registry.addCollider(collider);
      this.closures.set(letter, { mesh, collider });
    }
    this.applyClosures();
    // No sign and no door until the corridors are known.
    for (const letter of CORRIDORS) {
      const sign = o.signs.get(letter);
      const door = o.doorMeshes.get(letter);
      if (sign) sign.visible = false;
      if (door) door.visible = false;
    }
    this.writePlatePositions();
  }

  setMotion(m: { reducedMotion: boolean; flashMode: FlashMode }): void {
    this.reducedMotion = m.reducedMotion;
    this.flashMode = m.flashMode;
    this.lastTick = Number.NaN;
    this.paintStatic();
  }

  openArchways(open: boolean): void {
    this.archOpen = open;
    this.applyClosures();
  }

  setDoorLocked(letter: CorridorLetter, locked: boolean): void {
    const door = this.o.doors.get(letter);
    if (!door) return;
    if (locked) door.lock();
    else door.unlock();
  }

  buildCorridors(models: readonly CorridorModel[], target: Target): void {
    this.used.clear();
    for (const m of models) this.used.add(m.letter);
    this.applyClosures();

    for (const letter of CORRIDORS) {
      const on = this.used.has(letter);
      const sign = this.o.signs.get(letter);
      const door = this.o.doorMeshes.get(letter);
      if (sign) sign.visible = on;
      if (door) door.visible = on;
    }
    this.buildLanterns(models);
    this.drawAtlas(models, target);
    this.writePlatePositions();
  }

  /** Frees the lantern mesh. The geometry, material, texture and plates are freed by the floor scope. */
  dispose(): void {
    for (const mesh of [this.lanterns, this.frames, this.halos]) {
      if (!mesh) continue;
      mesh.parent?.remove(mesh);
      mesh.dispose();
    }
    this.lanterns = null;
    this.frames = null;
    this.halos = null;
  }

  /**
   * The lantern nearest to (x, z) in the floor plan, or null when there is none. The returned object is reused
   * by the next call, so read it before calling again.
   */
  nearest(x: number, z: number, facing?: { readonly x: number; readonly z: number }): NearestLantern | null {
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.lx.length; i++) {
      const dx = (this.lx[i] as number) - x;
      const dz = (this.lz[i] as number) - z;
      const d = dx * dx + dz * dz;
      // Only lanterns the player is looking at: inside the view cone, measured in the floor plan.
      if (facing && d > 1e-6 && (dx * facing.x + dz * facing.z) / Math.sqrt(d) < LOOK_MIN_DOT) continue;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return null;
    const out = this.nearestOut;
    out.letter = this.lLetter[best] as CorridorLetter;
    out.index = this.lIndex[best] as number;
    out.distance = Math.sqrt(bestD);
    return out;
  }

  /** Per frame, on the stop-motion clock. Does nothing unless the 12 FPS tick changed and a lantern moves. */
  update(clockTime: number): void {
    const mesh = this.lanterns;
    if (!mesh || this.animated.length === 0 || this.reducedMotion) return;
    const tick = tickOf(clockTime);
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    for (const i of this.animated) this.paint(mesh, i, tick);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // ---- internals ----

  private applyClosures(): void {
    for (const letter of CORRIDORS) {
      const c = this.closures.get(letter);
      if (!c) continue;
      const closed = !this.archOpen || !this.used.has(letter);
      c.mesh.visible = closed;
      c.collider.enabled = closed;
    }
  }

  private buildLanterns(models: readonly CorridorModel[]): void {
    const positions: Array<{ letter: CorridorLetter; index: number; p: readonly [number, number, number] }> = [];
    this.states = [];
    for (const m of models) {
      const pts = corridorLayout(m.hops.length, m.letter);
      pts.forEach((p, index) => {
        positions.push({ letter: m.letter, index, p });
        this.states.push((m.cards[index] as { state: LanternState }).state);
      });
    }
    const total = positions.length;
    if (!this.lanterns || !this.frames || !this.halos || total > this.capacity) {
      this.dispose();
      this.capacity = Math.max(total, MIN_CAPACITY);
      const core = new THREE.InstancedMesh(this.coreGeo, this.coreMat, this.capacity);
      core.name = 'lanterns';
      core.castShadow = false;
      core.frustumCulled = false; // the instance set changes with the Target
      const colors = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
      colors.setUsage(THREE.DynamicDrawUsage); // re-uploaded on every 12 FPS tick
      core.instanceColor = colors;
      const frame = new THREE.InstancedMesh(this.frameGeo, this.frameMat, this.capacity);
      frame.name = 'lantern-frames';
      frame.castShadow = false;
      frame.receiveShadow = true;
      frame.frustumCulled = false;
      const halo = new THREE.InstancedMesh(this.haloGeo, this.haloMat, this.capacity);
      halo.name = 'lantern-halos';
      halo.castShadow = false;
      halo.frustumCulled = false;
      halo.renderOrder = 1; // after the opaque lanterns
      halo.instanceColor = colors; // same colours as the cores, so a halo follows the hop state
      // Not tracked by the floor scope, which cannot release one object: `dispose()` of this class frees them.
      this.o.scene.add(core, frame, halo);
      this.lanterns = core;
      this.frames = frame;
      this.halos = halo;
    }
    const mesh = this.lanterns;
    const frames = this.frames;
    const halos = this.halos;
    mesh.count = total;
    frames.count = total;
    halos.count = total;
    const m4 = new THREE.Matrix4();
    const m4Halo = new THREE.Matrix4();
    this.lx = [];
    this.ly = [];
    this.lz = [];
    this.lLetter = [];
    this.lIndex = [];
    positions.forEach((e, i) => {
      m4.makeTranslation(e.p[0], e.p[1], e.p[2]);
      mesh.setMatrixAt(i, m4);
      frames.setMatrixAt(i, m4);
      // A timed-out hop stays dark: its halo has zero size.
      if (this.states[i] === 'dark') m4Halo.makeScale(0, 0, 0).setPosition(e.p[0], e.p[1], e.p[2]);
      else m4Halo.copy(m4);
      halos.setMatrixAt(i, m4Halo);
      this.lx.push(e.p[0]);
      this.ly.push(e.p[1]);
      this.lz.push(e.p[2]);
      this.lLetter.push(e.letter);
      this.lIndex.push(e.index);
    });
    mesh.instanceMatrix.needsUpdate = true;
    frames.instanceMatrix.needsUpdate = true;
    halos.instanceMatrix.needsUpdate = true;
    this.lightsDirty = true;
    this.placeLights();
    this.animated = this.states.map((s, i) => (s === 'flicker' || s === 'strobe' ? i : -1)).filter((i) => i >= 0);
    this.lastTick = Number.NaN;
    this.paintStatic();
  }

  /**
   * Puts the lantern lights inside the real lanterns nearest the spawn. The positions are read back from the lantern
   * instance matrices, not from the greybox candle list. A dark lantern (timed out hop) gives no light.
   */
  private placeLights(): void {
    const k = this.lanternLights.length;
    const idx = this.pickIdx;
    const dist = this.pickDist;
    idx.length = 0;
    dist.length = 0;
    // Insertion into a short sorted list: the k nearest lanterns that are not dark. No allocation per call.
    for (let i = 0; i < this.lx.length && k > 0; i++) {
      if (this.states[i] === 'dark') continue;
      const dx = (this.lx[i] as number) - this.playerX;
      const dz = (this.lz[i] as number) - this.playerZ;
      const d = dx * dx + dz * dz;
      if (idx.length === k && d >= (dist[k - 1] as number)) continue;
      let at = idx.length < k ? idx.length : k - 1;
      while (at > 0 && (dist[at - 1] as number) > d) {
        idx[at] = idx[at - 1] as number;
        dist[at] = dist[at - 1] as number;
        at--;
      }
      idx[at] = i;
      dist[at] = d;
    }
    this.lanternLights.forEach((light, n) => {
      const chosen = idx[n];
      light.visible = chosen !== undefined;
      if (chosen !== undefined) light.position.set(this.lx[chosen] as number, this.ly[chosen] as number, this.lz[chosen] as number);
    });
    this.lightsDirty = false;
  }

  /**
   * Moves the few lantern point lights to the lanterns nearest the player. Call once per frame: it only does work
   * after the player moved a little or the corridors changed. The light count stays the same.
   */
  followPlayer(x: number, z: number): void {
    const moved = Math.hypot(x - this.playerX, z - this.playerZ) > 0.05;
    if (!moved && !this.lightsDirty) return;
    this.playerX = x;
    this.playerZ = z;
    this.placeLights();
  }

  /** Writes every lantern colour for the current tick 0 (or the static look under reduced motion). */
  private paintStatic(): void {
    const mesh = this.lanterns;
    if (!mesh) return;
    for (let i = 0; i < this.states.length; i++) this.paint(mesh, i, 0);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private paint(mesh: THREE.InstancedMesh, i: number, tick: number): void {
    const state = this.states[i] as LanternState;
    const c = this.tmp;
    switch (state) {
      case 'steady':
        c.copy(this.base.amber);
        break;
      case 'flicker': {
        // Slow flicker: a new seeded factor every 3 ticks (4 times a second).
        const f = this.reducedMotion ? LEVEL.flickerStatic : flickerFactor(Math.floor(tick / 3), i);
        c.copy(this.base.amber).multiplyScalar(f);
        break;
      }
      case 'strobe':
        c.copy(this.base.red).multiplyScalar(this.reducedMotion ? 1 : strobeLevel(tick, this.flashMode));
        break;
      case 'dark':
        c.copy(this.base.dark).multiplyScalar(LEVEL.dark);
        break;
    }
    mesh.setColorAt(i, c);
  }

  // ---- plates (labels and door text) ----

  private buildPlateGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const quads = CORRIDORS.length * 2;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(quads * 4 * 3), 3));
    const normals = new Float32Array(quads * 4 * 3);
    const uvs = new Float32Array(quads * 4 * 2);
    const index: number[] = [];
    for (let q = 0; q < quads; q++) {
      const letterRow = Math.floor(q / 2);
      const col = q % 2;
      const u0 = (col * ATLAS.cellW) / ATLAS.width;
      const u1 = u0 + ATLAS.cellW / ATLAS.width;
      const vTop = 1 - (letterRow * ATLAS.cellH) / ATLAS_HEIGHT;
      const vBottom = 1 - ((letterRow + 1) * ATLAS.cellH) / ATLAS_HEIGHT;
      const uv = [u0, vBottom, u1, vBottom, u1, vTop, u0, vTop];
      uvs.set(uv, q * 8);
      for (let v = 0; v < 4; v++) normals.set([0, 0, 1], (q * 4 + v) * 3);
      const b = q * 4;
      index.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex(index);
    return g;
  }

  /** Quads of the unused corridors collapse to nothing, so no empty plate is drawn. */
  private writePlatePositions(): void {
    const pos = this.plateGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    CORRIDORS.forEach((letter, row) => {
      const on = this.used.has(letter);
      const x = CORRIDOR_X[letter];
      this.writeQuad(arr, row * 2, on, x, LABEL_Y, LABEL_Z);
      this.writeQuad(arr, row * 2 + 1, on, x, DOOR_TEXT_Y, DOOR_TEXT_Z);
    });
    pos.needsUpdate = true;
  }

  private writeQuad(arr: Float32Array, q: number, on: boolean, cx: number, cy: number, z: number): void {
    const hw = on ? PLATE.w / 2 : 0;
    const hh = on ? PLATE.h / 2 : 0;
    arr.set([cx - hw, cy - hh, z, cx + hw, cy - hh, z, cx + hw, cy + hh, z, cx - hw, cy + hh, z], q * 12);
  }

  private drawAtlas(models: readonly CorridorModel[], target: Target): void {
    const g = this.g2d;
    if (!g || !this.atlas) return;
    g.clearRect(0, 0, ATLAS.width, ATLAS_HEIGHT);
    const family = bodyFont();
    // One text size for all three signs: the smallest size at which every label fits, so no sign has bigger letters.
    const labels = CORRIDORS.map((letter) => models.find((m) => m.letter === letter)).filter((m): m is CorridorModel => m !== undefined);
    const texts = labels.map((m) => `${m.letter.toUpperCase()}: ${m.archway}`);
    const labelPx = Math.min(LABEL_PX, ...texts.map((text) => this.fitPx(g, text, family, LABEL_PX)));
    const doorPx = this.fitPx(g, `TARGET ${target}`, family, DOOR_PX);
    CORRIDORS.forEach((letter, row) => {
      const model = models.find((m) => m.letter === letter);
      if (!model) return;
      const y = row * ATLAS.cellH;
      this.drawCell(g, 0, y, `${letter.toUpperCase()}: ${model.archway}`, family, labelPx);
      this.drawCell(g, ATLAS.cellW, y, `TARGET ${target}`, family, doorPx);
    });
    this.atlas.needsUpdate = true;
  }

  /** The largest font size, from `size` down, at which `text` fits the cell in at most two lines. */
  private fitPx(g: CanvasRenderingContext2D, text: string, family: string, size: number): number {
    const pad = 12;
    let px = size;
    for (; px >= 18; px -= 2) {
      g.font = `700 ${px}px ${family}`;
      if (wrap(g, text, ATLAS.cellW - 2 * pad).length * px * 1.15 <= ATLAS.cellH - 2 * pad) break;
    }
    return px;
  }

  private drawCell(g: CanvasRenderingContext2D, x: number, y: number, text: string, family: string, size: number): void {
    const pad = 12;
    // A near black plum, not the wall purple: the bone letters keep a strong contrast on every sign.
    g.fillStyle = PLATE_BACKGROUND;
    g.fillRect(x, y, ATLAS.cellW, ATLAS.cellH);
    g.strokeStyle = '#' + PALETTE.amberCandle.toString(16).padStart(6, '0');
    g.lineWidth = 4;
    g.strokeRect(x + 3, y + 3, ATLAS.cellW - 6, ATLAS.cellH - 6);
    g.fillStyle = '#' + PALETTE.bone.toString(16).padStart(6, '0');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Shrink until the wrapped text fits the cell. Two lines at most for a label.
    let px = size;
    let lines: string[] = [];
    for (; px >= 18; px -= 2) {
      g.font = `700 ${px}px ${family}`;
      lines = wrap(g, text, ATLAS.cellW - 2 * pad);
      if (lines.length * px * 1.15 <= ATLAS.cellH - 2 * pad) break;
    }
    const lineH = px * 1.15;
    const top = y + ATLAS.cellH / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((l, i) => g.fillText(l, x + ATLAS.cellW / 2, top + i * lineH));
  }
}

function bodyFont(): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--fn-font-body').trim();
    return v !== '' ? v : 'sans-serif';
  } catch {
    return 'sans-serif';
  }
}

function wrap(g: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur === '' ? w : `${cur} ${w}`;
    if (cur !== '' && g.measureText(next).width > maxWidth) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur !== '') lines.push(cur);
  return lines;
}
