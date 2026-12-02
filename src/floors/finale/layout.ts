import { PALETTE } from '../../engine/palette';
import { PROMPTS } from '../../engine/strings';
import { FINALE_CONFIG } from './config';
import { roomWallColliders } from '../shared/layoutColliders';
import type { ColliderSpec, FloorLayout, InstancedItem, PropSpec, Vec3, ZoneSpec } from '../types';

/**
 * Operating Theater: a 14 m by 12 m room, ceiling 4 m, centred on the origin.
 * Yaw 0 looks toward -Z. The spawn is at the south entrance facing the operating table.
 * There is no exit door.
 */
const ROOM = { width: 14, depth: 12, height: 4 } as const;

const TABLE_SIZE: Vec3 = [1.2, 1.0, 2.6];
const MONSTER_SIZE: Vec3 = [0.7, 0.6, 2.0]; // about 2 m long, along Z
const MONSTER_Y = TABLE_SIZE[1] + MONSTER_SIZE[1] / 2;
/** Where the rack cables meet the monster. */
export const CHEST_POS: Vec3 = [0, MONSTER_Y + MONSTER_SIZE[1] / 2, 0.2];
export const CHEST_SIZE: Vec3 = [0.6, 0.18, 0.5];

const LECTERN_POS: Vec3 = [3.5, 0.55, -3];
const LECTERN_SIZE: Vec3 = [0.8, 1.1, 0.6];
const LEVER_POS: Vec3 = [5.5, 1.3, -5.9];
const LEVER_SIZE: Vec3 = [0.3, 0.8, 0.2];
const ZONE_MARGIN = 1.2;
const STRAP_Z: readonly number[] = [-0.6, 0, 0.6];
const STRAP_SIZE: Vec3 = [MONSTER_SIZE[0] + 0.2, MONSTER_SIZE[1] + 0.1, 0.08];
const EYE_SIZE: Vec3 = [0.08, 0.08, 0.06];

const props: PropSpec[] = [
  {
    name: 'operating-table',
    kind: 'box',
    position: [0, TABLE_SIZE[1] / 2, 0],
    size: TABLE_SIZE,
    hero: false,
    solid: true,
  },
  { name: 'monster', kind: 'box', position: [0, MONSTER_Y, 0], size: MONSTER_SIZE, hero: true, solid: false },
  {
    name: 'crt-oscilloscope',
    kind: 'box',
    position: [-3, 0.8, -5.7],
    size: [1, 1.6, 0.6],
    hero: true,
    solid: true,
  },
  { name: 'lectern', kind: 'box', position: LECTERN_POS, size: LECTERN_SIZE, hero: false, solid: true },
  {
    name: 'grimoire',
    kind: 'box',
    position: [LECTERN_POS[0], LECTERN_SIZE[1] + 0.05, LECTERN_POS[2]],
    size: [0.5, 0.1, 0.4],
    hero: false,
    solid: false,
    prompt: PROMPTS.openGrimoire,
    locked: true,
    lockedPrompt: PROMPTS.grimoireLocked,
  },
  {
    name: 'exorcism-lever',
    kind: 'box',
    position: LEVER_POS,
    size: LEVER_SIZE,
    hero: true,
    solid: false,
    prompt: PROMPTS.pullLever,
    locked: true,
    lockedPrompt: PROMPTS.leverLocked,
    holdSeconds: FINALE_CONFIG.lever.holdSeconds,
  },
  // Straps across the monster. Decorative: no collider, no prompt.
  ...STRAP_Z.map(
    (z, i): PropSpec => ({
      name: `strap-${i + 1}`,
      kind: 'box',
      position: [0, MONSTER_Y, z],
      size: STRAP_SIZE,
      hero: false,
      solid: false,
    }),
  ),
  // Eyes on the head end of the monster.
  ...([-1, 1] as const).map(
    (side): PropSpec => ({
      name: side < 0 ? 'monster-eye-l' : 'monster-eye-r',
      kind: 'box',
      position: [side * 0.15, MONSTER_Y + 0.12, -0.95],
      size: EYE_SIZE,
      hero: false,
      solid: false,
    }),
  ),
  // Thin screen on the front face of the CRT block (front face at z = -5.4).
  {
    name: 'crt-screen',
    kind: 'box',
    position: [-3, 1.0, -5.38],
    size: [0.8, 0.6, 0.04],
    hero: false,
    solid: false,
  },
];

const zones: ZoneSpec[] = [
  {
    name: 'lectern-zone',
    center: LECTERN_POS,
    size: [LECTERN_SIZE[0] + 2 * ZONE_MARGIN, LECTERN_SIZE[1], LECTERN_SIZE[2] + 2 * ZONE_MARGIN],
  },
  {
    name: 'lever-zone',
    center: LEVER_POS,
    size: [LEVER_SIZE[0] + 2 * ZONE_MARGIN, LEVER_SIZE[1], LEVER_SIZE[2] + 2 * ZONE_MARGIN],
  },
];

// Server racks along the west and east walls, five per wall.
const RACK_X = 6.5;
const RACK_Z: readonly number[] = [-4, -2, 0, 2, 4];
export const RACK_SIZE: Vec3 = [0.9, 2.2, 0.8]; // x is the depth, facing the room
const RACKS: Array<{ id: string; x: number; z: number }> = [
  ...RACK_Z.map((z, i) => ({ id: `rack-west-${i + 1}`, x: -RACK_X, z })),
  ...RACK_Z.map((z, i) => ({ id: `rack-east-${i + 1}`, x: RACK_X, z })),
];

/**
 * The rack model is built at its real size (RACK_SIZE) with its origin on the floor and its front toward +X.
 * West wall racks use it as it is, east wall racks are turned by PI so every front faces the room.
 */
const rackItems: InstancedItem[] = RACKS.map((r) => ({
  position: [r.x, 0, r.z] as Vec3,
  yaw: r.x > 0 ? Math.PI : 0,
}));

/**
 * A cable from the top of each rack to the monster chest. Unit-length geometry along X whose far end drops to the
 * chest, so the instance scale is [length, 1, 1]. The cable starts at CABLE_HEIGHT.
 */
export const CABLE_HEIGHT = 2.3;
const cableItems: InstancedItem[] = RACKS.map((r) => {
  const dx = CHEST_POS[0] - r.x;
  const dz = CHEST_POS[2] - r.z;
  const length = Math.hypot(dx, dz);
  return {
    position: [r.x + dx / 2, CABLE_HEIGHT, r.z + dz / 2] as Vec3,
    scale: [length, 1, 1] as Vec3,
    yaw: Math.atan2(-dz, dx),
  };
});

const rackColliders: ColliderSpec[] = RACKS.map((r) => ({
  id: r.id,
  minX: r.x - RACK_SIZE[0] / 2,
  maxX: r.x + RACK_SIZE[0] / 2,
  minZ: r.z - RACK_SIZE[2] / 2,
  maxZ: r.z + RACK_SIZE[2] / 2,
}));

/**
 * The lever machine's footprint: 1.0 m wide, from the wall (z = -6.0) out to z = -5.75. The lever prop itself stays a
 * small non-solid interactable, so the prompt and the hold work as before; this only stops the player walking in.
 */
const leverMachineCollider: ColliderSpec = {
  id: 'exorcism-lever-machine',
  minX: LEVER_POS[0] - 0.5,
  maxX: LEVER_POS[0] + 0.5,
  minZ: -ROOM.depth / 2,
  maxZ: -ROOM.depth / 2 + 0.25,
};

export const FINALE_LAYOUT: FloorLayout = {
  id: 'finale',
  room: ROOM,
  spawn: { position: [0, 0, 5], yaw: 0 },
  props,
  colliders: [...roomWallColliders(ROOM.width, ROOM.depth), ...rackColliders, leverMachineCollider],
  zones,
  candles: [
    [-5.5, 1.5, 5.2],
    [5.5, 1.5, 5.2],
    [-5.5, 1.5, -5.2],
    [5.5, 1.5, -2.5],
  ],
  instanced: [
    { name: 'server-racks', items: rackItems },
    { name: 'rack-cables', items: cableItems },
  ],
};

export const FINALE_COLORS = {
  floor: PALETTE.bone,
  wall: PALETTE.verdigris,
  ceiling: PALETTE.verdigris,
  table: PALETTE.bone,
  monster: PALETTE.verdigris,
  chest: PALETTE.driedBlood,
  crt: PALETTE.bruisedPurple,
  lectern: PALETTE.bruisedPurple,
  grimoire: PALETTE.driedBlood,
  lever: PALETTE.amberCandle,
  rack: PALETTE.bruisedPurple,
  cable: PALETTE.driedBlood,
} as const;

/** Chest pulse. The scale factor stays inside 1 +/- PULSE_AMPLITUDE. */
export const PULSE_AMPLITUDE = 0.06;
export const PULSE_HZ = 0.5;

/** Pure chest pulse factor for a stepped clock time. 1 when reduced motion is on. */
export function chestPulse(clockTime: number, reducedMotion: boolean): number {
  if (reducedMotion) return 1;
  return 1 + PULSE_AMPLITUDE * Math.sin(clockTime * Math.PI * 2 * PULSE_HZ);
}
