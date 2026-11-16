// Copies the Draco decoder files from the installed `three` package into public/draco/.
// The GLB loader serves them from /draco/ and only fetches them when the first .glb arrives.
// Run through npm: `npm run copy:draco` (also runs before `npm run dev` and `npm run build`).
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join('node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
const DEST = join('public', 'draco');

if (!existsSync(SRC)) {
  console.error(
    `copy-draco: source folder not found: ${SRC}\n` +
      'Run `npm install` first so the `three` package is present, then try again.',
  );
  process.exit(1);
}

const files = readdirSync(SRC, { withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => e.name);

if (files.length === 0) {
  console.error(`copy-draco: no decoder files found in ${SRC}`);
  process.exit(1);
}

mkdirSync(DEST, { recursive: true });
for (const f of files) copyFileSync(join(SRC, f), join(DEST, f));
console.log(`copy-draco: copied ${files.length} files to ${DEST}`);
