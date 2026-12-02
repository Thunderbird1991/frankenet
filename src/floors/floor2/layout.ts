import { PALETTE } from '../../engine/palette';
import { PROMPTS } from '../../engine/strings';
import { roomWallColliders } from '../shared/layoutColliders';
import type { FloorLayout, PropSpec, Vec3, ZoneSpec } from '../types';

/**
 * Seance Ward: a 12 m by 10 m room, ceiling 3.6 m, centred on the origin.
 * Yaw 0 looks toward -Z. The spawn is at the south end facing the ouija table.
 */
const ROOM = { width: 12, depth: 10, height: 3.6 } as const;

const TABLE_SIZE: Vec3 = [3, 0.9, 2];
const ZONE_MARGIN = 1.2;
const SIDE_TABLE_SIZE: Vec3 = [0.8, 0.9, 2.4];
const SIDE_TABLE_POS: Vec3 = [-5.3, 0.45, -3];

export type SignalCandleName = 'candle-bgp' | 'candle-probing' | 'candle-telescope';
export const SIGNAL_CANDLE_NAMES: readonly SignalCandleName[] = ['candle-bgp', 'candle-probing', 'candle-telescope'];

export const CANDLE_BODY: Vec3 = [0.12, 0.5, 0.12];
/** Candle body centres, around the ouija table. */
export const SIGNAL_CANDLE_POS: Readonly<Record<SignalCandleName, Vec3>> = {
  'candle-bgp': [-2.4, CANDLE_BODY[1] / 2, 1.6],
  'candle-probing': [2.4, CANDLE_BODY[1] / 2, 1.6],
  'candle-telescope': [0, CANDLE_BODY[1] / 2, -2.0],
};

/** Flame light positions, just above each candle body. */
export const SIGNAL_FLAME_POS: Readonly<Record<SignalCandleName, Vec3>> = {
  'candle-bgp': [-2.4, CANDLE_BODY[1] + 0.1, 1.6],
  'candle-probing': [2.4, CANDLE_BODY[1] + 0.1, 1.6],
  'candle-telescope': [0, CANDLE_BODY[1] + 0.1, -2.0],
};

/** Room candles on stands near the walls. They get lights through the rig. */
export const ROOM_CANDLES: Vec3[] = [
  [-5.4, 1.2, 4.2],
  [5.4, 1.2, 4.2],
  [5.4, 1.2, -1],
  [-5.4, 1.2, 1.5],
];

const planchetteY = TABLE_SIZE[1] + 0.04;

/** Centre of the entity sign: the text plate hangs here, 1.35 m north of the table's centre line. */
export const SIGN_POS: Vec3 = [0, 1.6, -1.35];
/** The sign is 2.6 m wide and 0.1 m deep. It hangs from chains and is thin, but a player could still walk into it. */
const SIGN_COLLIDER = { id: 'entity-sign', minX: -1.3, maxX: 1.3, minZ: -1.42, maxZ: -1.3 } as const;
/** Half width of a candle stand's floor collider, a little wider than its base. */
const STAND_HALF = 0.2;
/** Fireplace on the north wall: hearth 2.5 m wide, reaching 0.7 m into the room. The collider covers the mantel and hearth. */
const FIREPLACE_COLLIDER = { id: 'fireplace', minX: -3.85, maxX: -1.35, minZ: -5, maxZ: -4.3 } as const;

const props: PropSpec[] = [
  {
    name: 'ouija-table',
    kind: 'box',
    position: [0, TABLE_SIZE[1] / 2, 0],
    size: TABLE_SIZE,
    hero: true,
    solid: true,
  },
  {
    name: 'planchette',
    kind: 'box',
    position: [0, planchetteY, 0],
    size: [0.4, 0.08, 0.5],
    hero: true,
    solid: false,
  },
  {
    name: 'side-table',
    kind: 'box',
    position: SIDE_TABLE_POS,
    size: SIDE_TABLE_SIZE,
    hero: false,
    solid: true,
    prompt: PROMPTS.sideTable,
  },
  {
    name: 'tarot-power',
    kind: 'box',
    position: [SIDE_TABLE_POS[0], SIDE_TABLE_SIZE[1] + 0.02, SIDE_TABLE_POS[2] - 0.7],
    size: [0.3, 0.04, 0.45],
    hero: false,
    solid: false,
    prompt: PROMPTS.tarotPower,
  },
  {
    name: 'tarot-firewall',
    kind: 'box',
    position: [SIDE_TABLE_POS[0], SIDE_TABLE_SIZE[1] + 0.02, SIDE_TABLE_POS[2]],
    size: [0.3, 0.04, 0.45],
    hero: false,
    solid: false,
    prompt: PROMPTS.tarotFirewall,
  },
  {
    name: 'tarot-bgp',
    kind: 'box',
    position: [SIDE_TABLE_POS[0], SIDE_TABLE_SIZE[1] + 0.02, SIDE_TABLE_POS[2] + 0.7],
    size: [0.3, 0.04, 0.45],
    hero: false,
    solid: false,
    prompt: PROMPTS.tarotBgp,
  },
  ...SIGNAL_CANDLE_NAMES.map((name): PropSpec => ({
    name,
    kind: 'box',
    position: SIGNAL_CANDLE_POS[name],
    size: CANDLE_BODY,
    hero: false,
    solid: false,
  })),
  {
    // North wall, inner face. Locked and blocking until a later spec unlocks it.
    name: 'finale-door',
    kind: 'door',
    position: [3, 1.2, -4.85],
    size: [1.6, 2.4, 0.3],
    hero: false,
    solid: true,
    locked: true,
    lockedPrompt: PROMPTS.finaleDoorLocked,
  },
];

const zones: ZoneSpec[] = [
  {
    name: 'ouija-zone',
    center: [0, TABLE_SIZE[1] / 2, 0],
    size: [TABLE_SIZE[0] + 2 * ZONE_MARGIN, TABLE_SIZE[1], TABLE_SIZE[2] + 2 * ZONE_MARGIN],
  },
  {
    // In front of the finale door. Entering it while the door is unlocked starts the
    // transition to the Finale.
    name: 'finale-door-zone',
    center: [3, 1, -3.8],
    size: [2.4, 2, 2],
  },
];

export const FLOOR2_LAYOUT: FloorLayout = {
  id: 'floor2',
  room: ROOM,
  spawn: { position: [0, 0, 4], yaw: 0 },
  props,
  colliders: [
    ...roomWallColliders(ROOM.width, ROOM.depth),
    FIREPLACE_COLLIDER,
    SIGN_COLLIDER,
    ...ROOM_CANDLES.map((c, i) => ({
      id: `candle-stand-${i + 1}`,
      minX: c[0] - STAND_HALF,
      maxX: c[0] + STAND_HALF,
      minZ: c[2] - STAND_HALF,
      maxZ: c[2] + STAND_HALF,
    })),
  ],
  zones,
  candles: [...ROOM_CANDLES, ...SIGNAL_CANDLE_NAMES.map((n) => SIGNAL_FLAME_POS[n])],
  instanced: [],
};

export const FLOOR2_COLORS = {
  floor: PALETTE.bruisedPurple,
  wall: PALETTE.bruisedPurple,
  ceiling: PALETTE.bruisedPurple,
  table: PALETTE.bone,
  planchette: PALETTE.amberCandle,
  tarot: PALETTE.bone,
  candle: PALETTE.bone,
  flame: PALETTE.amberCandle,
  door: PALETTE.driedBlood,
} as const;

export const PLANCHETTE_BASE: Vec3 = [0, planchetteY, 0];
/** Tallest flame in metres, at a normalised height of 1. */
export const FLAME_MAX_HEIGHT = 0.2;
/** Smallest flame scale, so a flame at 0 is a tiny ember and not a zero-size mesh. */
export const FLAME_MIN_SCALE = 0.05;

/** Clamps a normalised flame height to 0..1. NaN gives 0. */
export function clampNormalised(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/** Flame height in metres for a normalised value. */
export function flameHeightMetres(n: number): number {
  return Math.max(FLAME_MIN_SCALE, clampNormalised(n)) * FLAME_MAX_HEIGHT;
}
