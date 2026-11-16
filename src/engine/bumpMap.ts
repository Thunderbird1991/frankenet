import { mulberry32 } from './prng';

const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * Seeded bump bytes for the clay look: tiling value noise plus 40 to 60 thumbprint ovals.
 * Pure and deterministic: same seed and size give identical bytes. Length is size * size.
 * Randomness is the seeded prng (clay grain), never Math.random.
 */
export function generateBumpBytes(seed: number, size: number): Uint8Array {
  const n = Math.max(1, Math.floor(size));
  const rng = mulberry32(seed);
  const field = new Float32Array(n * n);

  // Value noise on a tiling lattice.
  const cells = Math.max(2, Math.min(16, n));
  const lattice = new Float32Array(cells * cells);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rng();
  const at = (cx: number, cy: number): number =>
    lattice[(((cy % cells) + cells) % cells) * cells + (((cx % cells) + cells) % cells)] as number;
  for (let y = 0; y < n; y++) {
    const fy = (y / n) * cells;
    const y0 = Math.floor(fy);
    const ty = smooth(fy - y0);
    for (let x = 0; x < n; x++) {
      const fx = (x / n) * cells;
      const x0 = Math.floor(fx);
      const tx = smooth(fx - x0);
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
      const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      field[y * n + x] = (top * (1 - ty) + bottom * ty) * 0.6;
    }
  }

  // Thumbprint ovals: tilted concentric rings, added with wrap-around so the texture tiles.
  const ovals = 40 + Math.floor(rng() * 21);
  for (let k = 0; k < ovals; k++) {
    const cx = rng() * n;
    const cy = rng() * n;
    const rx = n * (0.03 + rng() * 0.05);
    const ry = rx * (0.6 + rng() * 0.5);
    const tilt = rng() * Math.PI;
    const amp = 0.15 + rng() * 0.25;
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);
    const reach = Math.ceil(Math.max(rx, ry) * 1.3);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const u = (dx * cos + dy * sin) / rx;
        const v = (-dx * sin + dy * cos) / ry;
        const d = Math.hypot(u, v);
        if (d > 1.3) continue;
        const ring = 0.5 + 0.5 * Math.sin(d * Math.PI * 5);
        const fade = 1 - d / 1.3;
        const px = (((Math.floor(cx) + dx) % n) + n) % n;
        const py = (((Math.floor(cy) + dy) % n) + n) % n;
        const idx = py * n + px;
        field[idx] = (field[idx] as number) + ring * fade * amp;
      }
    }
  }

  // Normalise to 0..255.
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < field.length; i++) {
    const v = field[i] as number;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  const out = new Uint8Array(n * n);
  for (let i = 0; i < out.length; i++) out[i] = Math.round((((field[i] as number) - lo) / span) * 255);
  return out;
}
