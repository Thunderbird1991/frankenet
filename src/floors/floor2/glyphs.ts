// A tiny stroke font for the lettering on the ouija board: A to Z, 0 to 9. Each glyph is a list of polylines on a
// grid 2 units wide and 4 units tall (y points up, which is toward -Z on the table). Every stroke becomes one
// raised clay bar, merged into the table geometry. Pure Three.js, no scene access.
import * as THREE from 'three';
import type { Parts } from '../finale/clayKit';

type Poly = readonly number[];

const GLYPHS: Readonly<Record<string, readonly Poly[]>> = {
  A: [[0, 0, 1, 4, 2, 0], [0.5, 1.4, 1.5, 1.4]],
  B: [[0, 0, 0, 4, 1.5, 3.6, 1.5, 2.4, 0, 2], [0, 2, 1.8, 1.5, 1.8, 0.4, 0, 0]],
  C: [[2, 0.6, 1, 0, 0, 0.8, 0, 3.2, 1, 4, 2, 3.4]],
  D: [[0, 0, 0, 4, 1.5, 3.4, 1.5, 0.6, 0, 0]],
  E: [[2, 4, 0, 4, 0, 0, 2, 0], [0, 2, 1.4, 2]],
  F: [[2, 4, 0, 4, 0, 0], [0, 2, 1.4, 2]],
  G: [[2, 3.4, 1, 4, 0, 3.2, 0, 0.8, 1, 0, 2, 0.6, 2, 1.8, 1.1, 1.8]],
  H: [[0, 0, 0, 4], [2, 0, 2, 4], [0, 2, 2, 2]],
  I: [[0.5, 4, 1.5, 4], [1, 4, 1, 0], [0.5, 0, 1.5, 0]],
  J: [[2, 4, 2, 0.8, 1, 0, 0, 0.8]],
  K: [[0, 0, 0, 4], [2, 4, 0, 2, 2, 0]],
  L: [[0, 4, 0, 0, 2, 0]],
  M: [[0, 0, 0, 4, 1, 1.8, 2, 4, 2, 0]],
  N: [[0, 0, 0, 4, 2, 0, 2, 4]],
  O: [[1, 0, 0, 0.8, 0, 3.2, 1, 4, 2, 3.2, 2, 0.8, 1, 0]],
  P: [[0, 0, 0, 4, 1.6, 3.8, 1.6, 2.2, 0, 1.8]],
  Q: [[1, 0, 0, 0.8, 0, 3.2, 1, 4, 2, 3.2, 2, 0.8, 1, 0], [1.2, 1, 2, -0.2]],
  R: [[0, 0, 0, 4, 1.6, 3.8, 1.6, 2.2, 0, 1.8], [0.8, 1.9, 2, 0]],
  S: [[2, 3.4, 1, 4, 0, 3.2, 0.2, 2.4, 1.8, 1.6, 2, 0.8, 1, 0, 0, 0.6]],
  T: [[0, 4, 2, 4], [1, 4, 1, 0]],
  U: [[0, 4, 0, 0.8, 1, 0, 2, 0.8, 2, 4]],
  V: [[0, 4, 1, 0, 2, 4]],
  W: [[0, 4, 0.5, 0, 1, 2.4, 1.5, 0, 2, 4]],
  X: [[0, 4, 2, 0], [2, 4, 0, 0]],
  Y: [[0, 4, 1, 2, 2, 4], [1, 2, 1, 0]],
  Z: [[0, 4, 2, 4, 0, 0, 2, 0]],
  '0': [[1, 0, 0, 0.8, 0, 3.2, 1, 4, 2, 3.2, 2, 0.8, 1, 0]],
  '1': [[0.4, 3.2, 1, 4, 1, 0], [0.4, 0, 1.6, 0]],
  '2': [[0, 3.2, 1, 4, 2, 3.2, 2, 2.4, 0, 0, 2, 0]],
  '3': [[0, 3.6, 1, 4, 2, 3.4, 1, 2.2, 2, 1.4, 1, 0, 0, 0.5]],
  '4': [[1.6, 0, 1.6, 4, 0, 1.2, 2, 1.2]],
  '5': [[2, 4, 0.2, 4, 0, 2.2, 1.4, 2.4, 2, 1.5, 1.6, 0.3, 0, 0.2]],
  '6': [[1.8, 4, 0.3, 2.8, 0, 1, 1, 0, 2, 1, 1.4, 2.2, 0, 1.6]],
  '7': [[0, 4, 2, 4, 0.8, 0]],
  '8': [[1, 2, 0, 3, 1, 4, 2, 3, 1, 2, 0, 1, 1, 0, 2, 1, 1, 2]],
  '9': [[0.2, 0, 1.7, 1.2, 2, 3, 1, 4, 0, 3, 0.6, 1.8, 2, 2.4]],
};

/** One raised bar from (x1, z1) to (x2, z2), `t` wide, standing on `y0` and `h` tall. */
export function addStroke(p: Parts, x1: number, z1: number, x2: number, z2: number, t: number, y0: number, h: number, color: THREE.ColorRepresentation): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const g = new THREE.BoxGeometry(len + t, h, t);
  g.rotateY(Math.atan2(-dz, dx));
  g.translate((x1 + x2) / 2, y0 + h / 2, (z1 + z2) / 2);
  p.add(g, color, { wobble: t * 0.06, jitter: 0.06 });
}

/** Strokes of one glyph, centred on (cx, cz), `height` tall, read from the +Z side of the table. Unknown characters are skipped. */
export function addGlyph(p: Parts, ch: string, cx: number, cz: number, height: number, t: number, y0: number, raise: number, color: THREE.ColorRepresentation): void {
  const polys = GLYPHS[ch];
  if (!polys) return;
  const s = height / 4;
  for (const poly of polys) {
    for (let i = 0; i + 3 < poly.length; i += 2) {
      const [ax, ay, bx, by] = [poly[i] as number, poly[i + 1] as number, poly[i + 2] as number, poly[i + 3] as number];
      addStroke(p, cx + (ax - 1) * s, cz - (ay - 2) * s, cx + (bx - 1) * s, cz - (by - 2) * s, t, y0, raise, color);
    }
  }
}

/** A word, left to right, centred on (cx, cz). Returns its width. */
export function addWord(p: Parts, word: string, cx: number, cz: number, height: number, spacing: number, t: number, y0: number, raise: number, color: THREE.ColorRepresentation): number {
  const width = (word.length - 1) * spacing;
  [...word].forEach((ch, i) => addGlyph(p, ch, cx - width / 2 + i * spacing, cz, height, t, y0, raise, color));
  return width;
}

/** Characters this font can draw. */
export const GLYPH_CHARS: readonly string[] = Object.keys(GLYPHS);
