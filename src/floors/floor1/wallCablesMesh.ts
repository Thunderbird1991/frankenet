// Procedural clay network cabling for Floor 1: thick cables run along the corridor and hall walls on iron brackets,
// sagging between them, in the colours of twisted-pair cable (verdigris blue, amber, dried blood).
// All runs and brackets are merged into ONE geometry.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';
import { CABLE_RUNS } from './shellPlan';
import type { CableRun } from './shellPlan';

const BRACKET_SPACING = 3;
const OUT = 0.13; // how far the cable stands off the wall face
const COLORS: readonly number[] = [KIT.verdigris, KIT.amber, KIT.blood];

function point(run: CableRun, along: number, y: number, outward: number): THREE.Vector3 {
  const { face } = run;
  const o = face.at + face.normal * outward;
  return face.axis === 'x' ? new THREE.Vector3(o, y, along) : new THREE.Vector3(along, y, o);
}

export function buildWallCablesGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  CABLE_RUNS.forEach((run, ri) => {
    const len = run.face.to - run.face.from;
    const spans = Math.max(1, Math.round(len / BRACKET_SPACING));
    run.ys.forEach((y, yi) => {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= spans; s++) {
        const a = run.face.from + (len * s) / spans;
        pts.push(point(run, a, y, OUT));
        if (s < spans) pts.push(point(run, a + len / spans / 2, y - 0.1, OUT + 0.01));
      }
      p.tube(pts, yi === 0 ? 0.032 : 0.024, COLORS[(ri + yi) % COLORS.length] as number, spans * 3, 4);
    });
    // Brackets: a small iron plate on the wall at each support, with an arm out to the cable.
    for (let s = 0; s <= spans; s++) {
      const a = run.face.from + (len * s) / spans;
      const top = Math.max(...run.ys);
      const bottom = Math.min(...run.ys);
      const c = point(run, a, (top + bottom) / 2, 0.07);
      // Plate flat on the wall, tall enough to hold every cable of the run.
      const w = run.face.axis === 'x' ? new THREE.Vector3(0.1, top - bottom + 0.16, 0.08) : new THREE.Vector3(0.08, top - bottom + 0.16, 0.1);
      p.flat(w.x, w.y, w.z, c.x, c.y, c.z, KIT.iron);
    }
  });
  return p.build();
}
