// Procedural clay side table and the three Tarot cards for Floor 2.
// Side table local frame: footprint centred on the origin (0.8 m in X, 2.4 m in Z), floor at y = 0, top at y = 0.9.
// Its drawers face +X, toward the room. A card is 0.3 by 0.45 m. Its origin is the layout position of the card
// (2 cm above the table top), the slab ends at y = 0, so it lies on the table with a symbol standing on it.
import * as THREE from 'three';
import { KIT, Parts } from '../finale/clayKit';
import { addStroke } from './glyphs';

export const SIDE_TABLE_SIZE = [0.8, 0.9, 2.4] as const;
export const CARD_SIZE = [0.3, 0.04, 0.45] as const;

export type CardSymbol = 'bolt' | 'wall' | 'route';

export function buildSideTableGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const lx = 0.33;
  const lz = 1.1;
  // Top slab, with a lower shelf.
  p.box(0.8, 0.06, 2.4, 0, 0.87, 0, KIT.wood, 0.025);
  p.box(0.7, 0.03, 2.3, 0, 0.22, 0, KIT.wood, 0.012);
  // Four turned legs.
  const legProfile = [
    [0.001, 0], [0.05, 0], [0.058, 0.03], [0.04, 0.07], [0.035, 0.3], [0.05, 0.4], [0.034, 0.5], [0.034, 0.7], [0.05, 0.78], [0.052, 0.84], [0.001, 0.84],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.add(new THREE.LatheGeometry(legProfile, 7).translate(sx * lx, 0, sz * lz), KIT.wood, { wobble: 0.0015 });
  // Apron and three drawers on the room side.
  p.box(0.04, 0.12, 2.2, -lx, 0.78, 0, KIT.bloodDark, 0.01);
  p.box(0.04, 0.12, 2.2, lx, 0.78, 0, KIT.bloodDark, 0.01);
  for (const sz of [-1, 1]) p.box(0.62, 0.12, 0.04, 0, 0.78, sz * lz, KIT.bloodDark, 0.01);
  for (let i = -1; i <= 1; i++) {
    p.box(0.03, 0.09, 0.62, lx + 0.015, 0.78, i * 0.72, KIT.blood, 0.012);
    p.lump(0.022, 1, 1, 1, lx + 0.045, 0.78, i * 0.72, KIT.gold, 0);
  }
  // A runner cloth along the top with hanging tassels.
  p.flat(0.5, 0.005, 2.1, 0, 0.9025, 0, KIT.verdigrisDark);
  p.flat(0.47, 0.006, 2.05, 0, 0.9035, 0, KIT.verdigris);
  for (const sz of [-1, 1]) {
    for (let i = -2; i <= 2; i++) p.cyl(0.008, 0.012, 0.07, i * 0.09, 0.865, sz * 1.05, KIT.gold, 5);
  }
  // Dust: a few clay lumps on the shelf.
  p.lump(0.06, 1.2, 0.6, 1, 0.05, 0.265, -0.5, KIT.boneDark);
  p.lump(0.05, 1, 0.8, 1.4, -0.1, 0.26, 0.4, KIT.bloodDark);
  return p.build();
}

/** One Tarot card, flat, with a border and a simple symbol. The slab spans y -0.016 to 0, the symbol rises 6 mm. */
export function buildCardGeometry(symbol: CardSymbol): THREE.BufferGeometry {
  const p = new Parts();
  const [w, , d] = CARD_SIZE;
  p.flat(w, 0.016, d, 0, -0.008, 0, KIT.bone);
  // Border: four thin raised strips.
  const b = 0.012;
  const hw = w / 2 - 0.02;
  const hd = d / 2 - 0.02;
  p.flat(2 * hw, 0.003, b, 0, 0.0015, -hd, KIT.boneDark);
  p.flat(2 * hw, 0.003, b, 0, 0.0015, hd, KIT.boneDark);
  p.flat(b, 0.003, 2 * hd, -hw, 0.0015, 0, KIT.boneDark);
  p.flat(b, 0.003, 2 * hd, hw, 0.0015, 0, KIT.boneDark);
  // Title bar at the foot.
  p.flat(0.16, 0.004, 0.03, 0, 0.002, hd - 0.04, KIT.boneDark);

  const raise = 0.006;
  switch (symbol) {
    case 'bolt': {
      const pts: Array<[number, number]> = [[0.05, -0.15], [-0.03, -0.02], [0.04, -0.02], [-0.05, 0.13]];
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, c] = [pts[i] as [number, number], pts[i + 1] as [number, number]];
        addStroke(p, a[0], a[1], c[0], c[1], 0.032, 0, raise, KIT.amberDark);
      }
      break;
    }
    case 'wall': {
      // Three courses of bricks, with a flame lump above.
      for (let row = 0; row < 3; row++) {
        const n = row % 2 === 0 ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * 0.085;
          p.flat(0.075, raise, 0.04, x, raise / 2, 0.02 + row * 0.048, KIT.blood);
        }
      }
      p.lump(0.035, 0.8, 0.5, 1.5, 0, raise, -0.1, KIT.amber, 0);
      p.lump(0.02, 0.8, 0.5, 1.5, 0.05, raise, -0.07, KIT.amberDark, 0);
      break;
    }
    case 'route': {
      // Three nodes joined by two strokes, with a red cross where the route breaks.
      const nodes: Array<[number, number]> = [[-0.07, -0.11], [0.06, 0.0], [-0.04, 0.11]];
      addStroke(p, nodes[0]![0], nodes[0]![1], 0.0, -0.045, 0.014, 0, raise, KIT.verdigrisDark);
      addStroke(p, 0.03, 0.02, nodes[2]![0], nodes[2]![1], 0.014, 0, raise, KIT.verdigrisDark);
      for (const [x, z] of nodes) p.lump(0.026, 1, 0.45, 1, x, 0.002, z, KIT.verdigris, 0);
      addStroke(p, 0.0, 0.0, 0.05, 0.05, 0.012, 0, raise + 0.002, KIT.red);
      addStroke(p, 0.05, 0.0, 0.0, 0.05, 0.012, 0, raise + 0.002, KIT.red);
      break;
    }
  }
  return p.build();
}
