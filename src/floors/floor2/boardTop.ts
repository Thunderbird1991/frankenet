// The top of the ouija board: the world map the planchette slides over, and the letters around its edge.
// The map is ouija-world-map.webp on a plane laid over the table top (never on the legs). The letters A to Z, YES and NO
// are drawn in code onto a transparent canvas, in the display font, on a second plane just above the map. They sit in the
// carved border of the map, so the map itself and the planchette's landing spots (the inner part) stay clear.
import * as THREE from 'three';
import { FONTS } from '../../ui/theme';

/** The map plane, in metres (x by z). The table top is 3 m by 2 m, so a 0.1 m margin is left around it. */
export const MAP_SIZE: readonly [number, number] = [2.8, 1.8];
/** Height of the map plane above the floor: the table top plus 4 mm. */
export const MAP_Y = 0.904;
/** The letters stand 3.5 mm above the map. */
export const LETTERS_Y = MAP_Y + 0.0035;
/** Canvas pixels per metre of the letter plane. */
export const PIXELS_PER_METRE = 640;
export const LETTER_CANVAS: readonly [number, number] = [MAP_SIZE[0] * PIXELS_PER_METRE, MAP_SIZE[1] * PIXELS_PER_METRE];

/** Letter height in metres, and the distance of the two letter rows from the middle line. */
const LETTER_HEIGHT = 0.12;
const ROW_Z = MAP_SIZE[1] / 2 - 0.135;
const LETTER_STEP = 0.155;

export interface BoardLabel {
  readonly text: string;
  /** Metres from the centre of the map: x to the right, z toward the player (south). */
  readonly x: number;
  readonly z: number;
}

/** Where every label goes. A to M and the two answers on the north edge, N to Z on the south edge. */
export function boardLetterLayout(): BoardLabel[] {
  const first = [...'ABCDEFGHIJKLM'];
  const second = [...'NOPQRSTUVWXYZ'];
  const x0 = (-(first.length - 1) / 2) * LETTER_STEP;
  return [
    { text: 'YES', x: -1.2, z: -ROW_Z },
    ...first.map((text, i) => ({ text, x: x0 + i * LETTER_STEP, z: -ROW_Z })),
    { text: 'NO', x: 1.2, z: -ROW_Z },
    ...second.map((text, i) => ({ text, x: x0 + i * LETTER_STEP, z: ROW_Z })),
  ];
}

/** Draws the labels. Bone letters with a dark outline, on a dark strip so they stay readable on the carved border. */
export function drawBoardLetters(g: CanvasRenderingContext2D, font: string = FONTS.display): void {
  const [w, h] = LETTER_CANVAS;
  g.clearRect(0, 0, w, h);
  const px = (m: number): number => m * PIXELS_PER_METRE;
  const size = Math.round(px(LETTER_HEIGHT));
  // Strips behind the two rows.
  g.fillStyle = 'rgba(28, 26, 31, 0.6)';
  const stripH = px(LETTER_HEIGHT * 1.45);
  const stripW = px(MAP_SIZE[0] - 0.5);
  for (const z of [-ROW_Z, ROW_Z]) {
    const cy = px(z + MAP_SIZE[1] / 2);
    g.beginPath();
    g.roundRect(w / 2 - stripW / 2, cy - stripH / 2, stripW, stripH, stripH / 2);
    g.fill();
  }
  g.font = `700 ${size}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = Math.round(size * 0.14);
  g.strokeStyle = '#1c1a1f';
  g.fillStyle = '#d9cfb8';
  for (const l of boardLetterLayout()) {
    const x = px(l.x + MAP_SIZE[0] / 2);
    const y = px(l.z + MAP_SIZE[1] / 2);
    g.strokeText(l.text, x, y);
    g.fillText(l.text, x, y);
  }
}
