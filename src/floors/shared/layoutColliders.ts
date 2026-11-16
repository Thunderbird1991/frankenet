import type { ColliderSpec, FloorLayout, PropSpec, ZoneSpec } from '../types';

/** Axis-aligned box of a solid prop. `position` is the box centre. Yaw is ignored. */
export function propCollider(p: PropSpec): ColliderSpec {
  const [x, , z] = p.position;
  const [w, , d] = p.size;
  return { id: p.name, minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
}

/** Wall thickness used by the room shell colliders. */
export const WALL_THICKNESS = 0.3;

/**
 * Four wall colliders just outside the room rectangle, centred on the origin.
 * Ids: wall-north, wall-south, wall-west, wall-east.
 */
export function roomWallColliders(width: number, depth: number, t: number = WALL_THICKNESS): ColliderSpec[] {
  const hw = width / 2;
  const hd = depth / 2;
  return [
    { id: 'wall-north', minX: -hw - t, maxX: hw + t, minZ: -hd - t, maxZ: -hd },
    { id: 'wall-south', minX: -hw - t, maxX: hw + t, minZ: hd, maxZ: hd + t },
    { id: 'wall-west', minX: -hw - t, maxX: -hw, minZ: -hd, maxZ: hd },
    { id: 'wall-east', minX: hw, maxX: hw + t, minZ: -hd, maxZ: hd },
  ];
}

/** Every collider a floor registers: layout colliders plus the box of each solid prop. */
export function allColliders(layout: FloorLayout): ColliderSpec[] {
  const props = layout.props.filter((p) => p.solid).map(propCollider);
  return [...layout.colliders, ...props];
}

/** Zone rectangle on the XZ plane. */
export function zoneBounds(z: ZoneSpec): { minX: number; maxX: number; minZ: number; maxZ: number } {
  return {
    minX: z.center[0] - z.size[0] / 2,
    maxX: z.center[0] + z.size[0] / 2,
    minZ: z.center[2] - z.size[2] / 2,
    maxZ: z.center[2] + z.size[2] / 2,
  };
}

/** Whether the point (x, z) with the given radius overlaps the box. */
export function circleOverlapsBox(x: number, z: number, radius: number, b: ColliderSpec): boolean {
  return x > b.minX - radius && x < b.maxX + radius && z > b.minZ - radius && z < b.maxZ + radius;
}
