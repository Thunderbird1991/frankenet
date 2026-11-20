import * as THREE from 'three';
import { Door, isUnlockFlagSet } from '../../engine/door';
import type { FloorContext } from '../../engine/floorContext';
import type { Collider, Interactable } from '../../engine/registry';
import type { FloorLayout, PropSpec, Vec3 } from '../types';
import { propCollider, zoneBounds } from './layoutColliders';

export interface BuiltBlock {
  mesh: THREE.Mesh;
  collider: Collider | null;
  interactable: Interactable | null;
}

const isDev = (): boolean => Boolean(import.meta.env?.DEV);

/**
 * Builds placeholder blocks for one floor. Geometries and clay materials are created once
 * per size and colour and reused (requirement 14.4). Everything is tracked in the floor scope.
 */
export class BlockBuilder {
  private readonly geometries = new Map<string, THREE.BoxGeometry>();
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();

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
  block(spec: PropSpec, color: number): BuiltBlock {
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

    ctx.glb.register({ name: spec.name, object: mesh, hero: spec.hero });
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
    const built = this.block({ ...spec, prompt: spec.prompt ?? '' }, color);
    if (!built.collider) throw new Error(`door ${spec.name} must be solid`);

    const options: ConstructorParameters<typeof Door>[0] = {
      name: spec.name,
      collider: built.collider,
      locked,
      exit: opts.exit,
      mesh: built.mesh,
      drop: spec.size[1],
      reducedMotion: ctx.reducedMotion,
      onOpened: (d) => {
        void d;
        ctx.registry.removeCollider(spec.name);
      },
    };
    if (opts.zone !== undefined) options.zone = opts.zone;
    if (opts.direction !== undefined) options.direction = opts.direction;
    if (built.interactable) options.interactable = built.interactable;
    const door = new Door(options);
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
  roomShell(room: FloorLayout['room'], colors: { floor: number; wall: number; ceiling: number }): void {
    const t = 0.3;
    const { width: w, depth: d, height: h } = room;
    this.visualBox('room-floor', [0, -t / 2, 0], [w + 2 * t, t, d + 2 * t], colors.floor);
    this.visualBox('room-ceiling', [0, h + t / 2, 0], [w + 2 * t, t, d + 2 * t], colors.ceiling);
    this.visualBox('wall-north', [0, h / 2, -d / 2 - t / 2], [w + 2 * t, h, t], colors.wall);
    this.visualBox('wall-south', [0, h / 2, d / 2 + t / 2], [w + 2 * t, h, t], colors.wall);
    this.visualBox('wall-west', [-w / 2 - t / 2, h / 2, 0], [t, h, d], colors.wall);
    this.visualBox('wall-east', [w / 2 + t / 2, h / 2, 0], [t, h, d], colors.wall);
  }
}
