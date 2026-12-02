// Converts the art-integration source images to WebP, each under 300 KB.
// Needs sharp, which is not a project dependency: `npm install --no-save sharp`, then `node scripts/convert-art.mjs`.
// Textures stay at 1024 px. Backgrounds are capped at 1920 px wide. Sprites keep their size.
import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
const LIMIT = 300 * 1024;

const files = [
  ['textures/brick-crypt.jpg', 1024],
  ['textures/stone-labyrinth.jpg', 1024],
  ['textures/wood-ouija.jpg', 1024],
  ['textures/tile-theater.jpg', 1024],
  ['textures/floor-flagstone.jpg', 1024],
  ['textures/ouija-world-map.jpg', 1024],
  ['sprites/tarot-power-cut.png', 1024],
  ['sprites/tarot-firewall.png', 1024],
  ['sprites/tarot-broken-route.png', 1024],
  ['bg/ending-dawn-mansion.jpg', 1920],
  ['bg/autopsy-clipboard.png', 1920],
  ['bg/grimoire-pages.png', 1920],
  ['bg/scroll-parchment.png', 1920],
];

for (const [rel, maxWidth] of files) {
  const src = join(root, rel);
  const out = src.replace(/\.(jpg|png)$/, '.webp');
  let quality = 85;
  let size = Infinity;
  while (quality >= 30) {
    const buf = await sharp(src)
      .resize({ width: maxWidth, withoutEnlargement: true })
      .webp({ quality, alphaQuality: 90, effort: 6 })
      .toBuffer();
    size = buf.length;
    if (size < LIMIT) {
      await sharp(buf).toFile(out);
      break;
    }
    quality -= 5;
  }
  if (size >= LIMIT) throw new Error(`${rel}: still ${size} bytes at quality ${quality}`);
  const meta = await sharp(out).metadata();
  console.log(`${rel.padEnd(36)} -> ${meta.width}x${meta.height} q${quality} ${(((await stat(out)).size) / 1024).toFixed(1)} KB`);
}
