import { PALETTE } from '../../engine/palette';
import { PROMPTS } from '../../engine/strings';
import { roomWallColliders } from '../shared/layoutColliders';
import type { ColliderSpec, FloorLayout, InstancedItem, PropSpec, Vec3, ZoneSpec } from '../types';

/** Cable Crypt: a 10 m by 8 m cellar, ceiling 3.2 m. Room centred on the origin. */
const ROOM = { width: 10, depth: 8, height: 3.2 } as const;

const CANDLE_HEIGHT = 0.3;
/** Flame position, just above each candle stub. */
const CANDLE_FLAMES: Vec3[] = [
  [-4.2, CANDLE_HEIGHT + 0.05, -3.2],
  [4.2, CANDLE_HEIGHT + 0.05, -3.2],
  [-4.2, CANDLE_HEIGHT + 0.05, 0],
  [4.2, CANDLE_HEIGHT + 0.05, 0],
  [-4.2, CANDLE_HEIGHT + 0.05, 3.2],
  [4.2, CANDLE_HEIGHT + 0.05, 3.2],
]; // 6 candles, the requirement minimum, keeps the per-pixel light count low

const CABLE_LENGTH = 1.4;
const CABLE_XZ: ReadonlyArray<readonly [number, number]> = [
  [-3.6, -2.2], [-2.4, 1.8], [-1.2, -3.0], [-0.4, 2.6], [1.0, -1.8],
  // The last cable stood at x 0.2, where the 2.5 m patient now stands (his arms reach the cable's plug). Moved west.
  [2.2, 2.4], [3.4, -0.8], [3.8, 2.8], [-3.8, 0.6], [-0.6, -3.4],
];

const MACHINE_SIZE: Vec3 = [2.2, 1.6, 1.6];
const ZONE_MARGIN = 1.5;

const props: PropSpec[] = [
  {
    name: 'heart-machine',
    kind: 'box',
    position: [0, MACHINE_SIZE[1] / 2, 0],
    size: MACHINE_SIZE,
    hero: true,
    solid: true,
    prompt: PROMPTS.rewireHeart,
  },
  {
    // In the north wall, on the inner face. Locked and blocking until unlocked.
    name: 'crypt-door',
    kind: 'door',
    position: [3, 1.1, -3.85],
    size: [1.6, 2.2, 0.6],
    hero: false,
    solid: true,
    locked: true,
    lockedPrompt: PROMPTS.cryptDoorLocked,
  },
];

const zones: ZoneSpec[] = [
  {
    name: 'heart-machine-zone',
    center: [0, MACHINE_SIZE[1] / 2, 0],
    size: [MACHINE_SIZE[0] + 2 * ZONE_MARGIN, MACHINE_SIZE[1], MACHINE_SIZE[2] + 2 * ZONE_MARGIN],
  },
  {
    // In front of the crypt door, reachable by the player. Entering it while the door is
    // unlocked starts the transition to Floor 1.
    name: 'crypt-door-zone',
    center: [3, 1, -2.8],
    size: [2, 2, 2],
  },
];

const candleStubs: InstancedItem[] = CANDLE_FLAMES.map((f) => ({
  position: [f[0], CANDLE_HEIGHT / 2, f[2]] as Vec3,
}));

const cables: InstancedItem[] = CABLE_XZ.map(([x, z]) => ({
  position: [x, ROOM.height - CABLE_LENGTH / 2, z] as Vec3,
}));

export const PROLOGUE_LAYOUT: FloorLayout = {
  id: 'prologue',
  room: ROOM,
  // At the south end, opposite the heart machine, facing it (yaw 0 looks toward -Z).
  spawn: { position: [0, 0, 3], yaw: 0 },
  props,
  colliders: roomWallColliders(ROOM.width, ROOM.depth),
  zones,
  candles: CANDLE_FLAMES,
  instanced: [
    { name: 'candles', items: candleStubs },
    { name: 'hanging-cables', items: cables },
  ],
};

export const PROLOGUE_COLORS = {
  floor: PALETTE.bruisedPurple,
  wall: PALETTE.driedBlood,
  ceiling: PALETTE.bruisedPurple,
  machine: PALETTE.bone,
  door: PALETTE.bone,
  candle: PALETTE.bone,
  cable: PALETTE.bruisedPurple,
} as const;

/**
 * Anchors on the front (south, +Z) face of the heart machine. Plain data, not props: the LED and the
 * sparks are visual only, so they get no collider, prompt or glb registration.
 */
export const HEART_LED = { position: [0.7, 1.2, MACHINE_SIZE[2] / 2 + 0.03] as Vec3, radius: 0.1 } as const;
export const SPARK_ANCHOR: Vec3 = [0, MACHINE_SIZE[1] + 0.1, MACHINE_SIZE[2] / 2];

/**
 * Anchors once heart-machine.glb has replaced the greybox. Model-local metres, before the loader's fit.
 * Read with `gltf-transform inspect`: bounds x -0.366..0.366, y 0..1.0, z -0.360..0.360, with the front
 * panel on +Z (flat at z 0.354). The RJ45 socket centre is about (-0.04, 0.16) on that panel, found from the
 * vertices that carry the socket's UV patch. The model is not a box: that front panel is a low base (top at
 * y 0.34), and the heart body stands behind it (front face z ~0.15 at y 0.5, top vertex (-0.125, 1.0, -0.161)).
 * An LED by the socket sat half inside the panel at knee height, below the camera's view, so the LED stands
 * proud of the heart body's front face instead. The sparks come off the real top of the heart.
 * `ledScale` shrinks the LED sphere after the loader's uniform scale (about 1.6).
 */
export const HEART_GLB_ANCHORS = {
  led: [0.1, 0.5, 0.18] as Vec3,
  ledScale: 0.5,
  spark: [-0.125, 1.0, -0.161] as Vec3,
  /** World metres above the top anchor, as the greybox anchor sits above its box. */
  sparkLift: 0.1,
} as const;

/**
 * The cable workbench along the north wall, west of the door. Decoration with a collider, so it is not a prop:
 * no prompt, no hero shadow and no registration with the props loader (its optional model has its own file).
 * `size` is the box the model must fit in. The front (+Z) faces the player. The back leans on the wall at z = -4.
 */
export const WORKBENCH = {
  name: 'workbench',
  position: [-2.2, 0, -3.6] as Vec3,
  size: [2.0, 1.4, 0.7] as Vec3,
} as const;

/** The workbench footprint, registered by the floor next to the layout colliders. */
export const WORKBENCH_COLLIDER: ColliderSpec = {
  id: WORKBENCH.name,
  minX: WORKBENCH.position[0] - WORKBENCH.size[0] / 2,
  maxX: WORKBENCH.position[0] + WORKBENCH.size[0] / 2,
  minZ: WORKBENCH.position[2] - WORKBENCH.size[2] / 2,
  maxZ: WORKBENCH.position[2] + WORKBENCH.size[2] / 2,
};

export const CANDLE_STUB = { radius: 0.05, height: CANDLE_HEIGHT } as const;
export const CABLE_STUB = { radius: 0.02, height: CABLE_LENGTH } as const;

/**
 * The patient on its feet, standing dormant beside the crypt door until the heart machine wakes. He towers over the
 * player (eye height 1.6 m): 2.5 m tall. The model is a wide pose (about 0.67 wide for every 1.0 tall, 0.37 deep), so at
 * that height it needs 1.7 m along the wall. The 1.2 m of wall east of the door is too narrow, so he stands WEST of the
 * door, against the north wall, between the workbench (east edge x -1.2) and the door's trigger zone
 * (`crypt-door-zone`, x 2..4, z -3.8..-1.8): his footprint is x 0.05..1.75, z -3.975..-3.025, 0.25 m from the zone
 * and 0.45 m from the door leaf (x 2.2..3.8), and the player's path to the zone comes from the south. Facing south.
 * `width`, `depth` and `height` are the box the model is fitted into (the height is the one that limits the scale).
 */
export const PROLOGUE_FRANKENSTEIN = {
  name: 'prologue-frankenstein',
  position: [0.9, 0, -3.5] as Vec3,
  height: 2.5,
  width: 1.7,
  depth: 0.95,
} as const;

/** The patient's footprint (the same box the model is fitted into), registered as a collider so the player cannot walk through it. */
export const PROLOGUE_FRANKENSTEIN_COLLIDER: ColliderSpec = {
  id: PROLOGUE_FRANKENSTEIN.name,
  minX: PROLOGUE_FRANKENSTEIN.position[0] - PROLOGUE_FRANKENSTEIN.width / 2,
  maxX: PROLOGUE_FRANKENSTEIN.position[0] + PROLOGUE_FRANKENSTEIN.width / 2,
  minZ: PROLOGUE_FRANKENSTEIN.position[2] - PROLOGUE_FRANKENSTEIN.depth / 2,
  maxZ: PROLOGUE_FRANKENSTEIN.position[2] + PROLOGUE_FRANKENSTEIN.depth / 2,
};

/**
 * Uniform scale of the eye glow mesh, after it is seated on the model's face by a surface ray cast. It was 0.4 when the
 * model stood 1.34 m tall (the old box was limited by its width), so it grows with the height: 0.4 * 2.5 / 1.34.
 */
export const FRANKENSTEIN_EYE_SCALE = 0.75;
