// Procedural clay pedestal and Grimoire for the Finale: a carved stone lectern with a slanted desk, and a thick
// old book with a leather cover, gold corners, raised bands, a clasp and pages that glow a little.
// Pedestal frame: origin on the floor at the middle of the lectern, the front faces +Z.
// Size 0.8 (x) by 1.1 (y) by 0.6 (z): the layout's `lectern` box and collider.
// Book frame: origin at the middle of the book's underside, the spine on the -X side, the cover opens toward +Y.
// The book is about 0.46 x 0.115 x 0.36 and sits on the desk inside the layout's `grimoire` box (0.5 x 0.1 x 0.4).
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

export const PEDESTAL_MODEL_SIZE = [0.8, 1.1, 0.6] as const;

/** Slope of the desk about X, in radians. The back edge is higher. */
export const DESK_TILT = 0.2;
/** Height of the desk surface at the middle of the lectern. */
export const DESK_SURFACE_Y = 1.05;

const BOOK_W = 0.46;
const BOOK_D = 0.36;
const BASE_H = 0.025; // bottom cover
const PAGES_H = 0.07;
/** Top of the closed book, local. */
export const BOOK_HEIGHT = BASE_H + PAGES_H + 0.025;
/** Where the cover hinges, local (on the spine). */
export const COVER_PIVOT = Object.freeze({ x: -BOOK_W / 2, y: BASE_H + PAGES_H, z: 0 });
/** How far the cover lifts when the book is unlocked, in radians. */
export const COVER_AJAR = 0.3;

/** Carved stone pedestal with a slanted desk. */
export function buildPedestalGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Plinth and lower block.
  p.box(0.8, 0.12, 0.6, 0, 0.06, 0, KIT.boneDark, 0.03);
  p.box(0.7, 0.2, 0.5, 0, 0.22, 0, KIT.bone, 0.03);
  // Column: a tapered block that narrows toward the middle, then widens into a collar.
  p.add(new THREE.CylinderGeometry(0.2, 0.25, 0.5, 4, 1).rotateY(Math.PI / 4).scale(1.25, 1, 1.15).translate(0, 0.57, 0), KIT.bone, { wobble: 0.006 });
  p.box(0.56, 0.05, 0.42, 0, 0.35, 0, KIT.boneDark, 0.02);
  p.box(0.58, 0.05, 0.44, 0, 0.84, 0, KIT.boneDark, 0.02);
  // Carvings on the front and sides: dark grooves, a gold ring and a small relief eye.
  for (const x of [-0.12, 0, 0.12]) p.flat(0.02, 0.36, 0.014, x, 0.58, 0.188, KIT.bloodDark);
  p.add(new THREE.TorusGeometry(0.055, 0.012, 5, 10).translate(0, 0.58, 0.195), KIT.gold, { wobble: 0 });
  p.lump(0.022, 1, 1, 0.5, 0, 0.58, 0.195, KIT.black, 0);
  for (const s of [-1, 1]) {
    p.flat(0.014, 0.3, 0.02, s * 0.2, 0.6, 0.0, KIT.bloodDark);
    p.flat(0.014, 0.3, 0.02, s * 0.2, 0.6, 0.1, KIT.bloodDark);
    p.flat(0.014, 0.3, 0.02, s * 0.2, 0.6, -0.1, KIT.bloodDark);
  }
  // Corner lumps on the collar, like worn stone knobs.
  for (const x of [-0.27, 0.27]) for (const z of [-0.2, 0.2]) p.lump(0.04, 1, 0.9, 1, x, 0.9, z, KIT.bone, 1);

  // The slanted desk and its front lip, built flat then turned about X.
  const desk = new Parts();
  desk.box(0.8, 0.08, 0.6, 0, 0, 0, KIT.wood, 0.02);
  desk.box(0.8, 0.05, 0.04, 0, 0.05, 0.28, KIT.iron, 0.012);
  desk.flat(0.74, 0.01, 0.5, 0, 0.042, -0.02, KIT.bloodDark);
  const deskGeo = desk.build();
  deskGeo.rotateX(DESK_TILT).translate(0, DESK_SURFACE_Y - 0.04, 0);
  p.addPainted(deskGeo);
  return p.build();
}

/** Bottom cover, spine, latch plate and the text-block bands that stay put when the cover lifts. */
export function buildBookBaseGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.box(BOOK_W + 0.02, BASE_H, BOOK_D + 0.02, 0, BASE_H / 2, 0, KIT.blood, 0.008);
  // Rounded spine along Z, with raised bands.
  p.add(
    new THREE.CylinderGeometry((BASE_H + PAGES_H + 0.02) / 2, (BASE_H + PAGES_H + 0.02) / 2, BOOK_D + 0.02, 8, 1).rotateX(Math.PI / 2).translate(-BOOK_W / 2 - 0.005, (BASE_H + PAGES_H) / 2, 0),
    KIT.bloodDark,
  );
  for (const z of [-0.12, -0.04, 0.04, 0.12]) {
    p.add(new THREE.CylinderGeometry(0.056, 0.056, 0.016, 8, 1).rotateX(Math.PI / 2).translate(-BOOK_W / 2 - 0.005, (BASE_H + PAGES_H) / 2, z), KIT.goldDark);
  }
  // The keeper the clasp hooks onto, on the front edge.
  p.box(0.03, 0.035, 0.05, BOOK_W / 2 + 0.014, BASE_H + 0.02, 0, KIT.gold, 0.006);
  return p.build();
}

/** The page block. A separate mesh, so its material can glow. */
export function buildBookPagesGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.box(BOOK_W - 0.02, PAGES_H, BOOK_D - 0.02, 0.005, BASE_H + PAGES_H / 2, 0, KIT.bone, 0.006);
  // Page edges: thin darker lines on the three open sides.
  for (let i = 1; i < 4; i++) {
    const y = BASE_H + (i * PAGES_H) / 4;
    p.flat(0.004, 0.003, BOOK_D - 0.015, BOOK_W / 2 - 0.005, y, 0, KIT.boneDark);
  }
  return p.build();
}

/** The top cover with gold corners, bands, a sigil and the clasp. The origin is the hinge, the cover extends along +X. */
export function buildBookCoverGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const w = BOOK_W + 0.02;
  const d = BOOK_D + 0.02;
  const t = 0.025;
  const y = t / 2;
  const cx = w / 2 + 0.005;
  p.box(w, t, d, cx, y, 0, KIT.blood, 0.008);
  // Gold corner plates.
  for (const sx of [0.04, w - 0.04]) for (const sz of [-1, 1]) p.box(0.07, 0.008, 0.07, sx + 0.005, t + 0.002, sz * (d / 2 - 0.04), KIT.gold, 0.004);
  // Raised bands and a ring sigil with a lump gem.
  for (const z of [-0.12, 0.12]) p.box(w - 0.1, 0.007, 0.016, cx, t + 0.002, z, KIT.bloodDark, 0.003);
  p.add(new THREE.TorusGeometry(0.07, 0.008, 5, 14).rotateX(Math.PI / 2).translate(cx, t + 0.004, 0), KIT.gold, { wobble: 0 });
  p.lump(0.022, 1, 0.6, 1, cx, t + 0.008, 0, KIT.red, 1);
  // Clasp: a gold strap on the front edge, bent over the edge with a small hasp.
  p.box(0.07, 0.01, 0.06, w - 0.03, t + 0.003, 0, KIT.gold, 0.004);
  p.box(0.012, 0.045, 0.06, w + 0.0, 0.0, 0, KIT.gold, 0.004);
  p.lump(0.016, 1, 1, 1, w - 0.03, t + 0.012, 0, KIT.goldDark, 0);
  return p.build();
}

/** Glow level of the pages for a stop-motion tick. A slow breath, brighter when the cover is ajar. Pure. */
export function bookGlow(tick: number, ajar: boolean): number {
  const breath = 0.5 + 0.5 * Math.sin((Math.floor(tick) * Math.PI * 2) / 24);
  return ajar ? 0.55 + 0.35 * breath : 0.12 + 0.08 * breath;
}

/** Moving part of the book: the cover. */
export class BookRig {
  private open = 0;

  constructor(readonly coverPivot: THREE.Object3D) {}

  /** `unlocked` lifts the cover a crack; locked closes it. Under reduced motion the cover only jumps. */
  setUnlocked(unlocked: boolean): void {
    this.open = unlocked ? COVER_AJAR : 0;
  }

  /** One stop-motion tick: moves the cover a third of the way to its target, so it opens in a few frames. */
  step(): void {
    const r = this.coverPivot.rotation;
    const next = r.z + (this.open - r.z) * 0.34;
    r.z = Math.abs(this.open - next) < 0.004 ? this.open : next;
  }

  get angle(): number {
    return this.coverPivot.rotation.z;
  }
}
