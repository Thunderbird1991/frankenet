// Shared helpers for the procedural clay models of the Finale (same approach as floor1/lanternMesh.ts).
// Pure Three.js geometry, no scene access. A model is a list of coloured parts merged into ONE geometry, so a whole
// prop costs one draw call and one shared material (the clay material with vertex colours switched on).
// Wobble and colour jitter are pure functions of the vertex position, so shared corners move together
// and no seam opens (no Math.random).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../../engine/palette';

/** Palette colours, darkened or lightened for iron, wood and plaster. Still derived from the seven Palette colours. */
export const KIT = Object.freeze({
  iron: new THREE.Color(PALETTE.bruisedPurple).multiplyScalar(0.45).getHex(),
  ironLight: new THREE.Color(PALETTE.bruisedPurple).multiplyScalar(0.8).getHex(),
  purple: PALETTE.bruisedPurple,
  wood: new THREE.Color(PALETTE.driedBlood).lerp(new THREE.Color(PALETTE.bruisedPurple), 0.45).multiplyScalar(0.8).getHex(),
  blood: PALETTE.driedBlood,
  bloodDark: new THREE.Color(PALETTE.driedBlood).multiplyScalar(0.55).getHex(),
  verdigris: PALETTE.verdigris,
  verdigrisDark: new THREE.Color(PALETTE.verdigris).multiplyScalar(0.6).getHex(),
  amber: PALETTE.amberCandle,
  amberDark: new THREE.Color(PALETTE.amberCandle).multiplyScalar(0.5).getHex(),
  bone: PALETTE.bone,
  boneDark: new THREE.Color(PALETTE.bone).multiplyScalar(0.62).getHex(),
  gold: PALETTE.rpkiGold,
  goldDark: new THREE.Color(PALETTE.rpkiGold).multiplyScalar(0.6).getHex(),
  red: PALETTE.cursedRed,
  black: new THREE.Color(PALETTE.bruisedPurple).multiplyScalar(0.18).getHex(),
});

/** Metres of hand-pressed unevenness. */
const WOBBLE = 0.004;
/** Bump map repeats per metre. */
const UV_PER_METRE = 1.1;
/** Smallest bevel radius that gets a rounded box. */
const SOFT_MIN_RADIUS = 0.025;

/** Deterministic 0..1 value for a point, quantised to 0.1 mm so shared corners agree. */
export function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(Math.round(x * 1e4) * 12.9898 + Math.round(y * 1e4) * 78.233 + Math.round(z * 1e4) * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

function wobble(g: THREE.BufferGeometry, amount: number): void {
  if (amount <= 0) return;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setXYZ(
      i,
      x + Math.sin(y * 137 + z * 91) * amount,
      y + Math.sin(x * 113 + z * 67) * amount,
      z + Math.sin(x * 79 + y * 151) * amount,
    );
  }
}

/** Collects coloured parts and merges them into one geometry with position, normal, colour and uv. */
export class Parts {
  private readonly list: THREE.BufferGeometry[] = [];

  /**
   * Adds a part. `g` is consumed (disposed after the merge). `jitter` is the colour variation in 0..1,
   * `wobble` the position wobble in metres (0 for round shapes that already look soft).
   */
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, opts: { jitter?: number; wobble?: number } = {}): this {
    g.deleteAttribute('uv');
    wobble(g, opts.wobble ?? WOBBLE);
    g.computeVertexNormals();
    const base = new THREE.Color(color);
    const jitter = opts.jitter ?? 0.09;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const k = 1 + (hash3(pos.getX(i), pos.getY(i), pos.getZ(i)) - 0.5) * 2 * jitter;
      c.copy(base).multiplyScalar(k);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.list.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
    return this;
  }

  /** Adds a geometry that already has colours (for example another Parts.build()). Consumed. */
  addPainted(g: THREE.BufferGeometry): this {
    g.deleteAttribute('uv');
    this.list.push(g.index ? g.toNonIndexed() : g);
    return this;
  }

  /** A soft bevelled box centred at (x, y, z). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, radius = 0.012): this {
    const r = Math.min(radius, w / 2.01, h / 2.01, d / 2.01);
    // A rounded box costs 108 triangles, a plain one 12. Only big, hand-held shapes are worth the bevel.
    if (r < SOFT_MIN_RADIUS) return this.flat(w, h, d, x, y, z, color);
    return this.add(new RoundedBoxGeometry(w, h, d, 1, r).translate(x, y, z), color);
  }

  /** A flat-faced box for tiny parts where a bevel would only cost triangles. */
  flat(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation): this {
    return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  }

  /** A cylinder along Y (use `rotate` first to point it elsewhere). */
  cyl(rTop: number, rBottom: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, seg = 10): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1).translate(x, y, z), color);
  }

  /** A lump of clay: a wobbled, scaled low-poly sphere. */
  lump(r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, detail = 1): this {
    return this.add(new THREE.IcosahedronGeometry(r, detail).scale(sx, sy, sz).translate(x, y, z), color, { wobble: 0.07 * r * Math.min(sx, sy, sz), jitter: 0.12 });
  }

  /** A tube along a curve. */
  tube(points: THREE.Vector3[], radius: number, color: THREE.ColorRepresentation, tubular = 16, radial = 5): this {
    const curve = new THREE.CatmullRomCurve3(points);
    return this.add(new THREE.TubeGeometry(curve, tubular, radius, radial, false), color, { wobble: radius * 0.1 });
  }

  /** Merges every part. The parts are disposed. Adds uv from the position, so the bump map has the same size everywhere. */
  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list.length = 0;
    if (!merged) throw new Error('clayKit: nothing to merge');
    triplanarUv(merged);
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  }
}

/** Box-projects uv: each vertex uses the two axes across its dominant normal axis. */
export function triplanarUv(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ay >= ax && ay >= az) {
      u = pos.getX(i);
      v = pos.getZ(i);
    } else if (ax >= az) {
      u = pos.getZ(i);
      v = pos.getY(i);
    } else {
      u = pos.getX(i);
      v = pos.getY(i);
    }
    uv[i * 2] = u * UV_PER_METRE;
    uv[i * 2 + 1] = v * UV_PER_METRE;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Turns on vertex colours for a clay material made through ctx.clay. */
export function useVertexColors(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.vertexColors = true;
  m.needsUpdate = true;
  return m;
}

/** Triangles in a geometry. */
export function triangleCount(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;
}

/** Local bounds of a model, for tests and for fitting a .glb. */
export interface Footprint {
  /** Centre x and z, bottom y, and full size of the box the model must stay inside. */
  readonly center: readonly [number, number, number];
  readonly size: readonly [number, number, number];
}
