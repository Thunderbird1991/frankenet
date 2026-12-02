// The face of a Tarot card on the side table and on the planchette: the card art with the card name in readable text under it.
// The art is a loaded image. The text is drawn here in code, so it stays sharp and never depends on the art.
import { FONTS } from '../../ui/theme';

export const CARD_CANVAS: readonly [number, number] = [512, 768];
/** The name strip at the foot of the card, in canvas pixels. */
const NAME_STRIP = 118;

/** Draws the art (kept in proportion) above a dark name strip with the card name. */
export function drawCardFace(g: CanvasRenderingContext2D, art: CanvasImageSource & { width: number; height: number }, name: string, font: string = FONTS.display): void {
  const [w, h] = CARD_CANVAS;
  g.fillStyle = '#1c1a1f';
  g.fillRect(0, 0, w, h);
  const room = { w: w - 24, h: h - NAME_STRIP - 12 };
  const scale = Math.min(room.w / art.width, room.h / art.height);
  const dw = art.width * scale;
  const dh = art.height * scale;
  g.drawImage(art, (w - dw) / 2, 12 + (room.h - dh) / 2, dw, dh);
  g.fillStyle = '#d9cfb8';
  g.font = `700 46px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, w / 2, h - NAME_STRIP / 2 + 2, w - 32);
}
