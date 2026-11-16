export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Circle {
  x: number;
  z: number;
}

/**
 * Moves `pos` by (dx, dz), X axis first, then Z axis. Each axis is swept against every
 * collider expanded by `radius`, so a step longer than a thin wall cannot jump it.
 * A start inside an expanded collider is first pushed out along the shortest axis.
 * Writes the result into `out`. `out` may be the same object as `pos`. No allocations.
 */
export function resolveMove(
  pos: Circle,
  dx: number,
  dz: number,
  colliders: readonly Aabb[],
  radius: number,
  out: Circle,
): void {
  let x = pos.x;
  let z = pos.z;

  // Depenetration: push out of any expanded box along the shortest axis.
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i] as Aabb;
    const minX = c.minX - radius;
    const maxX = c.maxX + radius;
    const minZ = c.minZ - radius;
    const maxZ = c.maxZ + radius;
    if (x > minX && x < maxX && z > minZ && z < maxZ) {
      const left = x - minX;
      const right = maxX - x;
      const back = z - minZ;
      const front = maxZ - z;
      const m = Math.min(left, right, back, front);
      if (m === left) x = minX;
      else if (m === right) x = maxX;
      else if (m === back) z = minZ;
      else z = maxZ;
    }
  }

  // X axis sweep.
  if (dx !== 0) {
    let nx = x + dx;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i] as Aabb;
      const minX = c.minX - radius;
      const maxX = c.maxX + radius;
      if (!(z > c.minZ - radius && z < c.maxZ + radius)) continue;
      if (dx > 0 && x <= minX && nx > minX) nx = minX;
      else if (dx < 0 && x >= maxX && nx < maxX) nx = maxX;
    }
    x = nx;
  }

  // Z axis sweep.
  if (dz !== 0) {
    let nz = z + dz;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i] as Aabb;
      const minZ = c.minZ - radius;
      const maxZ = c.maxZ + radius;
      if (!(x > c.minX - radius && x < c.maxX + radius)) continue;
      if (dz > 0 && z <= minZ && nz > minZ) nz = minZ;
      else if (dz < 0 && z >= maxZ && nz < maxZ) nz = maxZ;
    }
    z = nz;
  }

  out.x = x;
  out.z = z;
}
