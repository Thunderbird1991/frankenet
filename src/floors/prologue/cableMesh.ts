// Procedural clay hanging cables for the Prologue: a jacket that sags in a lazy S from an iron collar in the ceiling, and a
// network plug at the loose end. The jacket is near white, so each instance takes its colour from the instance colour
// (one geometry, five colours). The plug is a separate geometry drawn with the same transforms.
// Local frame: origin at the middle of the cable, so it spans y = -0.7 .. 0.7 (CABLE_STUB.height 1.4).
import * as THREE from 'three';
import { KIT, Parts } from '../finale/clayKit';
import { CABLE_STUB } from './layout';

const HALF = CABLE_STUB.height / 2;
/** Where the plug starts, measured down from the middle. */
const PLUG_TOP = -HALF + 0.1;

/** Jacket colours handed out to the instances in turn. Palette colours, a little darkened. */
export const CABLE_COLORS: readonly number[] = [KIT.verdigris, KIT.blood, KIT.bone, KIT.amberDark, KIT.verdigrisDark, KIT.purple];

export function buildCableGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const white = 0xf2ecde;
  const curve = [
    new THREE.Vector3(0, HALF - 0.02, 0),
    new THREE.Vector3(0.03, HALF * 0.55, 0.01),
    new THREE.Vector3(-0.04, HALF * 0.1, -0.02),
    new THREE.Vector3(0.04, -HALF * 0.35, 0.02),
    new THREE.Vector3(-0.01, PLUG_TOP + 0.02, 0),
  ];
  p.tube(curve, CABLE_STUB.radius, white, 14, 5);
  // Iron collar where the cable enters the ceiling, with a lump of plaster around it.
  p.cyl(0.036, 0.046, 0.05, 0, HALF - 0.025, 0, KIT.iron, 7);
  p.lump(0.05, 1.2, 0.35, 1.2, 0, HALF, 0, KIT.boneDark, 1);
  // A kink in the jacket: a strain-relief bead.
  p.lump(0.03, 1, 1.1, 1, -0.01, PLUG_TOP + 0.04, 0, KIT.black, 1);
  return p.build();
}

/** The network plug, drawn at the end of every cable. Same local frame as the cable. */
export function buildPlugGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const y = PLUG_TOP - 0.005;
  // Boot, clear body, latch and the gold contacts on the front.
  p.box(0.05, 0.05, 0.04, -0.01, y - 0.02, 0, KIT.black, 0.01);
  p.box(0.07, 0.07, 0.05, -0.01, y - 0.07, 0, KIT.boneDark, 0.012);
  p.flat(0.03, 0.02, 0.012, -0.01, y - 0.115, 0.012, KIT.iron);
  for (let i = 0; i < 4; i++) p.flat(0.007, 0.03, 0.006, -0.025 + i * 0.0125, y - 0.1, 0.029, KIT.gold);
  return p.build();
}
