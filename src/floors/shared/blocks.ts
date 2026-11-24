import * as THREE from 'three';
import { Door, isUnlockFlagSet } from '../../engine/door';
import type { FloorContext, PlaceholderRef } from '../../engine/floorContext';
import type { Collider, Interactable } from '../../engine/registry';
import type { FloorLayout, InstancedItem, PropSpec, Vec3 } from '../types';
import { propCollider, zoneBounds } from './layoutColliders';

export interface BuiltBlock {
  mesh: THREE.Mesh;
  collider: Collider | null;
  interactable: Interactable | null;
}

const isDev = (): boolean => Boolean(import.meta.env?.DEV);

/** How far an 'up' door pushes into the ceiling slab, so its bottom face is never visible. */
const CEILING_OVERLAP = 0.05;
/** The dark passage behind an exit door: length along -Z and shell thickness, in metres. */
const PASSAGE = { length: 4, shell: 0.2, darken: 0.3 } as const;

/** A wall along the X axis. `z` is the centre line, `t` the thickness. */
export interface WallRun {
  x0: number;
  x1: number;
  z: number;
  t: number;
}
/**
 * Builds placeholder blocks for one floor. Geometries and clay materials are created once
 * per size and colour and reused (requirement 14.4). Everything is tracked in the floor scope.
 */
export class BlockBuilder {
  private readonly geometries = new Map<string, THREE.BoxGeometry>();
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();
  /** Set by roomShell. Exit doors that rise use it to reach the ceiling. */
  private roomHeight: number | null = null;

  constructor(readonly ctx: FloorContext) {}

  geometry(w: number, h: number, d: number): THREE.BoxGeometry {
    const key = `${w}x${h}x${d}`;
    let g = this.geometries.get(key);
    if (!g) {
      g = this.ctx.scope.geometry(new THREE.BoxGeometry(w, h, d));
      this.geometries.set(key, g);
    }
    return g;
  }

  material(color: number): THREE.MeshStandardMaterial {
    let m = this.materials.get(color);
    if (!m) {
      m = this.ctx.clay({ color });
      this.materials.set(color, m);
    }
    return m;
  }

  /** A box with no collider, prompt or glb registration (walls, floor, ceiling, decoration). */
  visualBox(name: string, position: Vec3, size: Vec3, color: number, hero = false): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(size[0], size[1], size[2]), this.material(color));
    mesh.name = name;
    mesh.position.set(position[0], position[1], position[2]);
    mesh.castShadow = hero;
    mesh.receiveShadow = true;
    this.ctx.scope.object(mesh);
    return mesh;
  }

  /**
   * A placeholder block. Registers a collider for solid props, an interactable when the spec
   * has a prompt, and the block with the glb loader so a model can replace it later.
   */
  block(spec: PropSpec, color: number, onSwap?: (model: THREE.Object3D) => void): BuiltBlock {
    const { ctx } = this;
    const mesh = this.visualBox(spec.name, spec.position, spec.size, color, spec.hero);
    if (spec.yaw) mesh.rotation.y = spec.yaw;

    let collider: Collider | null = null;
    if (spec.solid) {
      collider = { ...propCollider(spec), enabled: true };
      ctx.registry.addCollider(collider);
    }

    let interactable: Interactable | null = null;
    if (spec.prompt !== undefined || spec.lockedPrompt !== undefined) {
      interactable = {
        name: spec.name,
        object: mesh,
        prompt: spec.prompt ?? '',
        locked: spec.locked ?? false,
        enabled: true,
      };
      if (spec.lockedPrompt !== undefined) interactable.lockedPrompt = spec.lockedPrompt;
      if (spec.holdSeconds !== undefined) interactable.holdSeconds = spec.holdSeconds;
      ctx.registry.addInteractable(interactable);
    }

    const ref: PlaceholderRef = { name: spec.name, object: mesh, hero: spec.hero };
    if (onSwap) ref.onSwap = onSwap;
    ctx.glb.register(ref);
    return { mesh, collider, interactable };
  }

  /**
   * A door block with its state machine. Locked unless the spec says `locked: false`
   * or the `?unlock=1` developer flag is set.
   */
  door(spec: PropSpec, color: number, opts: { exit: boolean; zone?: string; direction?: 'up' | 'down' }): Door {
    const { ctx } = this;
    const flag = typeof location !== 'undefined' && isUnlockFlagSet(location.search, isDev());
    const locked = spec.locked !== false && !flag;
    // The door animates whatever object stands in for the placeholder, so a .glb swap re-points it.
    let door: Door | null = null;
    const built = this.block({ ...spec, prompt: spec.prompt ?? '' }, color, (model) => door?.setMesh(model));
    if (!built.collider) throw new Error(`door ${spec.name} must be solid`);

    // An 'up' door rises until its bottom is inside the ceiling slab, so it is hidden when open.
    let drop = spec.size[1];
    if (opts.direction === 'up' && this.roomHeight !== null) {
      drop = this.roomHeight - (spec.position[1] - spec.size[1] / 2) + CEILING_OVERLAP;
    }

    const options: ConstructorParameters<typeof Door>[0] = {
      name: spec.name,
      collider: built.collider,
      locked,
      exit: opts.exit,
      mesh: built.mesh,
      drop,
      reducedMotion: ctx.reducedMotion,
      onOpened: (d) => {
        void d;
        ctx.registry.removeCollider(spec.name);
      },
    };
    if (opts.zone !== undefined) options.zone = opts.zone;
    if (opts.direction !== undefined) options.direction = opts.direction;
    if (built.interactable) options.interactable = built.interactable;
    door = new Door(options);
    ctx.registry.addDoor(door);
    return door;
  }

  /** One InstancedMesh for many copies of a shared geometry and material. */
  instanced(
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    items: ReadonlyArray<{ position: Vec3; scale?: Vec3; yaw?: number }>,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = name;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    items.forEach((it, i) => {
      p.set(it.position[0], it.position[1], it.position[2]);
      q.setFromAxisAngle(up, it.yaw ?? 0);
      s.set(it.scale?.[0] ?? 1, it.scale?.[1] ?? 1, it.scale?.[2] ?? 1);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // Bounding sphere over all instances, so culling works for the whole group.
    mesh.computeBoundingSphere();
    this.ctx.scope.object(mesh);
    return mesh;
  }

  /** Registers the layout colliders (not solid props, `block` does those) and all zones. */
  registerLayoutBasics(layout: FloorLayout): void {
    for (const c of layout.colliders) this.ctx.registry.addCollider({ ...c, enabled: true });
    for (const z of layout.zones) {
      this.ctx.registry.addZone({ name: z.name, ...zoneBounds(z), inside: false });
    }
  }

  /** The six visual boxes of a room: floor, ceiling and four walls. No colliders. */
  roomShell(
    room: FloorLayout['room'],
    colors: { floor: number; wall: number; ceiling: number },
    exitDoors: readonly PropSpec[] = [],
  ): void {
    const t = 0.3;
    const { width: w, depth: d, height: h } = room;
    this.roomHeight = h;
    this.visualBox('room-floor', [0, -t / 2, 0], [w + 2 * t, t, d + 2 * t], colors.floor);
    this.visualBox('room-ceiling', [0, h + t / 2, 0], [w + 2 * t, t, d + 2 * t], colors.ceiling);
    if (exitDoors.length === 0) {
      this.visualBox('wall-north', [0, h / 2, -d / 2 - t / 2], [w + 2 * t, h, t], colors.wall);
    } else {
      this.doorways('wall-north', [{ x0: -w / 2 - t, x1: w / 2 + t, z: -d / 2 - t / 2, t }], h, exitDoors, colors.wall);
    }
    this.visualBox('wall-south', [0, h / 2, d / 2 + t / 2], [w + 2 * t, h, t], colors.wall);
    this.visualBox('wall-west', [-w / 2 - t / 2, h / 2, 0], [t, h, d], colors.wall);
    this.visualBox('wall-east', [w / 2 + t / 2, h / 2, 0], [t, h, d], colors.wall);
  }

  /**
   * Draws wall runs with an opening where each exit door stands, plus a short dark passage behind each
   * opening (running toward -Z). Two InstancedMeshes in total: the wall pieces and the passages.
   * Visual only. Colliders, zones and doors are untouched, so movement and floor change stay as they were.
   * A door belongs to the run whose X range contains its centre.
   */
  doorways(name: string, runs: readonly WallRun[], height: number, doors: readonly PropSpec[], wallColor: number): void {
    const wall: InstancedItem[] = [];
    const passage: InstancedItem[] = [];
    const { length, shell } = PASSAGE;
    const piece = (xa: number, xb: number, ya: number, yb: number, run: WallRun): InstancedItem => ({
      position: [(xa + xb) / 2, (ya + yb) / 2, run.z],
      scale: [xb - xa, yb - ya, run.t],
    });

    for (const run of runs) {
      const mine = doors
        .filter((d) => d.position[0] >= run.x0 && d.position[0] <= run.x1)
        .sort((a, b) => a.position[0] - b.position[0]);
      let cursor = run.x0;
      for (const d of mine) {
        const [dx] = d.position;
        const [dw, dh] = d.size;
        if (dx - dw / 2 > cursor) wall.push(piece(cursor, dx - dw / 2, 0, height, run));
        if (dh < height) wall.push(piece(dx - dw / 2, dx + dw / 2, dh, height, run)); // lintel
        cursor = dx + dw / 2;

        // Passage: floor, ceiling, two sides and an end cap, starting at the wall's outer face.
        const zo = run.z - run.t / 2;
        const zc = zo - length / 2;
        passage.push(
          { position: [dx, -shell / 2, zc], scale: [dw + 2 * shell, shell, length] },
          { position: [dx, dh + shell / 2, zc], scale: [dw + 2 * shell, shell, length] },
          { position: [dx - dw / 2 - shell / 2, dh / 2, zc], scale: [shell, dh, length] },
          { position: [dx + dw / 2 + shell / 2, dh / 2, zc], scale: [shell, dh, length] },
          { position: [dx, dh / 2, zo - length - shell / 2], scale: [dw + 2 * shell, dh + 2 * shell, shell] },
        );
      }
      if (run.x1 > cursor) wall.push(piece(cursor, run.x1, 0, height, run));
    }

    // Same hue as the wall, darkened. Candle light barely reaches in.
    const dark = new THREE.Color(wallColor).multiplyScalar(PASSAGE.darken).getHex();
    // Own unit box, not the size cache: a placeholder of exactly 1x1x1 is disposed when its .glb swaps in.
    const unit = this.ctx.scope.geometry(new THREE.BoxGeometry(1, 1, 1));
    this.instanced(name, unit, this.material(wallColor), wall);
    if (passage.length > 0) this.instanced(`${name}-passage`, unit, this.material(dark), passage);
  }
}
