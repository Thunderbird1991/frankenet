import { PALETTE } from '../../engine/palette';
import { roomWallColliders } from '../shared/layoutColliders';
import type { ColliderSpec, FloorLayout, InstancedItem, PropSpec, Vec3, ZoneSpec } from '../types';

/**
 * Routing Labyrinth. The entrance hall is 10 m by 8 m centred on the origin, with three
 * archways in the north wall (z = -4). Three straight corridors, 2.5 m wide and 18 m long,
 * lead north from the archways. Yaw 0 looks toward -Z, so the spawn faces the archways.
 */
const HALL = { width: 10, depth: 8, height: 3.2 } as const;
const CORRIDOR = { width: 2.5, length: 18 } as const;
const T = 0.3; // wall thickness

export type CorridorLetter = 'a' | 'b' | 'c';
export const CORRIDORS: readonly CorridorLetter[] = ['a', 'b', 'c'];
export const CORRIDOR_X: Readonly<Record<CorridorLetter, number>> = { a: -3.5, b: 0, c: 3.5 };
export const LANTERNS_PER_CORRIDOR = 8;

const NORTH_Z = -HALL.depth / 2; // hall north wall, the archway line
const END_Z = NORTH_Z - CORRIDOR.length; // far end of every corridor
const half = CORRIDOR.width / 2;

/** Prop_Name of a lantern. `hop` starts at 1. */
export function lanternName(corridor: CorridorLetter, hop: number): string {
  return `lantern-${corridor}-${hop}`;
}

/** Lantern names in instance order: a1..a8, b1..b8, c1..c8. */
export const LANTERN_NAMES: readonly string[] = CORRIDORS.flatMap((c) =>
  Array.from({ length: LANTERNS_PER_CORRIDOR }, (_, i) => lanternName(c, i + 1)),
);

/**
 * Lantern positions for a corridor with `hopCount` hops, in hop order from the archway to the far end.
 * Spacing is `corridorLength / (hopCount + 1)`, so every hop gets a lantern whatever the hop count.
 * With 8 hops this is the greybox layout.
 */
export function corridorLayout(hopCount: number, letter: CorridorLetter): Vec3[] {
  const n = Number.isFinite(hopCount) && hopCount > 0 ? Math.floor(hopCount) : 0;
  const spacing = CORRIDOR.length / (n + 1);
  // Hanging near the left wall at head height.
  return Array.from({ length: n }, (_, i): Vec3 => [CORRIDOR_X[letter] - 0.9, 1.7, NORTH_Z - (i + 1) * spacing]);
}

const lanternItems: InstancedItem[] = CORRIDORS.flatMap((c) =>
  corridorLayout(LANTERNS_PER_CORRIDOR, c).map((position): InstancedItem => ({ position })),
);

/** Where the player stands: in the hall, in one corridor, or outside every walkable area (null). */
export function locate(x: number, z: number): CorridorLetter | 'hall' | null {
  if (z >= NORTH_Z) return Math.abs(x) <= HALL.width / 2 && z <= HALL.depth / 2 ? 'hall' : null;
  if (z < END_Z) return null;
  for (const c of CORRIDORS) if (Math.abs(x - CORRIDOR_X[c]) <= CORRIDOR.width / 2) return c;
  return null;
}

/** Hall sconces. In the greybox every lantern is a candle too and the rig lights the 8 nearest the spawn. */
export const HALL_SCONCES: Vec3[] = [
  [-4.6, 2.2, -3.4],
  [4.6, 2.2, -3.4],
  [-4.6, 2.2, 3.4],
  [4.6, 2.2, 3.4],
];

const colliders: ColliderSpec[] = [
  // Hall: south, west and east walls. The north wall is split into segments between archways.
  ...roomWallColliders(HALL.width, HALL.depth, T).filter((c) => c.id !== 'wall-north'),
  { id: 'wall-north-w', minX: -HALL.width / 2 - T, maxX: CORRIDOR_X.a - half, minZ: NORTH_Z - T, maxZ: NORTH_Z },
  { id: 'wall-north-ab', minX: CORRIDOR_X.a + half, maxX: CORRIDOR_X.b - half, minZ: NORTH_Z - T, maxZ: NORTH_Z },
  { id: 'wall-north-bc', minX: CORRIDOR_X.b + half, maxX: CORRIDOR_X.c - half, minZ: NORTH_Z - T, maxZ: NORTH_Z },
  { id: 'wall-north-e', minX: CORRIDOR_X.c + half, maxX: HALL.width / 2 + T, minZ: NORTH_Z - T, maxZ: NORTH_Z },
  // Corridor side walls. Dividers are shared between neighbouring corridors.
  { id: 'corridor-a-west', minX: CORRIDOR_X.a - half - T, maxX: CORRIDOR_X.a - half, minZ: END_Z - T, maxZ: NORTH_Z },
  { id: 'divider-ab', minX: CORRIDOR_X.a + half, maxX: CORRIDOR_X.b - half, minZ: END_Z - T, maxZ: NORTH_Z },
  { id: 'divider-bc', minX: CORRIDOR_X.b + half, maxX: CORRIDOR_X.c - half, minZ: END_Z - T, maxZ: NORTH_Z },
  { id: 'corridor-c-east', minX: CORRIDOR_X.c + half, maxX: CORRIDOR_X.c + half + T, minZ: END_Z - T, maxZ: NORTH_Z },
  // Far end of each corridor.
  ...CORRIDORS.map((c): ColliderSpec => ({
    id: `corridor-end-${c}`,
    minX: CORRIDOR_X[c] - half,
    maxX: CORRIDOR_X[c] + half,
    minZ: END_Z - T,
    maxZ: END_Z,
  })),
];

const DOOR_Z = END_Z + 0.5;

const props: PropSpec[] = [
  ...CORRIDORS.map((c): PropSpec => ({
    name: `corridor-${c}`,
    kind: 'box',
    // A runner on the corridor floor. Later specs find the corridor by this name.
    position: [CORRIDOR_X[c], 0.02, NORTH_Z - CORRIDOR.length / 2],
    size: [CORRIDOR.width * 0.5, 0.04, CORRIDOR.length],
    hero: false,
    solid: false,
  })),
  ...CORRIDORS.map((c): PropSpec => ({
    name: `route-sign-${c}`,
    kind: 'box',
    // Flat block above the archway, sized for a later text plate.
    position: [CORRIDOR_X[c], 2.75, NORTH_Z + 0.1],
    size: [1.8, 0.5, 0.1],
    hero: false,
    solid: false,
  })),
  {
    name: 'packet-ghost',
    kind: 'box',
    position: [0, 1.4, 0.5],
    size: [0.6, 0.6, 0.6],
    hero: true,
    solid: false,
  },
  ...CORRIDORS.map((c): PropSpec => ({
    name: `target-door-${c}`,
    kind: 'door',
    position: [CORRIDOR_X[c], 1.2, DOOR_Z],
    size: [2, 2.4, 0.3],
    hero: false,
    solid: true,
    locked: false, // the corridor choice is scored by a later spec and is not gated
  })),
];

const zones: ZoneSpec[] = CORRIDORS.map((c) => ({
  name: `target-zone-${c}`,
  // In front of the door, reachable by the player.
  center: [CORRIDOR_X[c], 1, DOOR_Z + 0.15 + 1.25] as Vec3,
  size: [CORRIDOR.width, 2, 2.5] as Vec3,
}));

export const FLOOR1_LAYOUT: FloorLayout = {
  id: 'floor1',
  room: HALL,
  spawn: { position: [0, 0, 2.5], yaw: 0 },
  props,
  colliders,
  zones,
  candles: [...HALL_SCONCES, ...lanternItems.map((i) => i.position)],
  instanced: [{ name: 'lanterns', items: lanternItems }],
};

export const FLOOR1_COLORS = {
  floor: PALETTE.bone,
  wall: PALETTE.bruisedPurple,
  ceiling: PALETTE.bruisedPurple,
  sign: PALETTE.amberCandle,
  ghost: PALETTE.verdigris,
  door: PALETTE.driedBlood,
  lantern: PALETTE.amberCandle,
} as const;

export const LANTERN_SIZE: Vec3 = [0.22, 0.32, 0.22];
/** Total extent the floor and ceiling boxes must cover (hall plus corridors, with walls). */
export const FLOOR1_EXTENT = {
  minX: -HALL.width / 2 - T,
  maxX: HALL.width / 2 + T,
  minZ: END_Z - T,
  maxZ: HALL.depth / 2 + T,
} as const;
export const CORRIDOR_WIDTH = CORRIDOR.width;
export const DOOR_FRONT_Z = DOOR_Z + 0.15;
export const ARCH_LINTEL = { bottom: 2.5, width: CORRIDOR.width, depth: T } as const;
export { NORTH_Z, END_Z };
