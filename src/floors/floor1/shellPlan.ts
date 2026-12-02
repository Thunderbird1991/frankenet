// Where the visible wall faces, trim, beams and cable runs of Floor 1 go. Pure data, no Three.js.
// Every number is derived from the layout, so the faces always match the colliders: what you see is what blocks you.
import {
  CORRIDORS,
  CORRIDOR_WIDTH,
  CORRIDOR_X,
  END_Z,
  FLOOR1_LAYOUT,
  NORTH_Z,
  type CorridorLetter,
} from './layout';

const HALL = FLOOR1_LAYOUT.room;
export const WALL_HEIGHT = HALL.height;
const HALF_CORRIDOR = CORRIDOR_WIDTH / 2;
const HALL_HALF_W = HALL.width / 2;
const HALL_HALF_D = HALL.depth / 2;
/** Width of the stone pilasters either side of an archway. */
export const PILASTER_WIDTH = 0.25;
/** Door width, as in the layout's target doors. */
export const DOOR_OPENING = 2;

/** A flat wall face. `axis` is the axis the face plane is perpendicular to: 'x' faces run along z, 'z' faces along x. */
export interface WallFace {
  readonly axis: 'x' | 'z';
  /** Coordinate of the face plane on its axis. */
  readonly at: number;
  /** +1 when the walkable side is at larger coordinates than the face, else -1. */
  readonly normal: 1 | -1;
  readonly from: number;
  readonly to: number;
}

const face = (axis: 'x' | 'z', at: number, normal: 1 | -1, a: number, b: number): WallFace => ({
  axis,
  at,
  normal,
  from: Math.min(a, b),
  to: Math.max(a, b),
});

/** Opening ranges (x) of the three archways on the hall's north wall. */
export const ARCH_RANGES: ReadonlyArray<readonly [number, number]> = CORRIDORS.map(
  (c) => [CORRIDOR_X[c] - HALF_CORRIDOR, CORRIDOR_X[c] + HALF_CORRIDOR] as const,
);

/** Solid stretches of the hall's north wall between the archways, left to right. */
export const NORTH_SEGMENTS: ReadonlyArray<readonly [number, number]> = [
  [-HALL_HALF_W, ARCH_RANGES[0]![0]],
  [ARCH_RANGES[0]![1], ARCH_RANGES[1]![0]],
  [ARCH_RANGES[1]![1], ARCH_RANGES[2]![0]],
  [ARCH_RANGES[2]![1], HALL_HALF_W],
];

/** The parts of the north wall that get stone blocks: what is left of each segment after its pilasters. */
const NORTH_BLOCK_RANGES: ReadonlyArray<readonly [number, number]> = NORTH_SEGMENTS.map(([a, b], i) => {
  const left = i === 0 ? 0 : PILASTER_WIDTH;
  const right = i === NORTH_SEGMENTS.length - 1 ? 0 : PILASTER_WIDTH;
  return [a + left, b - right] as const;
}).filter(([a, b]) => b - a > 0.2);

/** Pilaster x ranges: one on each side of every archway. */
export const PILASTERS: ReadonlyArray<readonly [number, number]> = ARCH_RANGES.flatMap(([a, b]) => [
  [a - PILASTER_WIDTH, a] as const,
  [b, b + PILASTER_WIDTH] as const,
]);

/** Faces that get stone blocks. */
export const BLOCK_FACES: readonly WallFace[] = [
  face('z', HALL_HALF_D, -1, -HALL_HALF_W, HALL_HALF_W),
  face('x', -HALL_HALF_W, 1, -HALL_HALF_D, HALL_HALF_D),
  face('x', HALL_HALF_W, -1, -HALL_HALF_D, HALL_HALF_D),
  ...NORTH_BLOCK_RANGES.map(([a, b]) => face('z', NORTH_Z, 1, a, b)),
  ...CORRIDORS.flatMap((c) => [
    face('x', CORRIDOR_X[c] - HALF_CORRIDOR, 1, END_Z, NORTH_Z),
    face('x', CORRIDOR_X[c] + HALF_CORRIDOR, -1, END_Z, NORTH_Z),
  ]),
  // End wall: only the strips beside the door opening. The wall above the door stays smooth for the door text plate.
  ...CORRIDORS.flatMap((c) => [
    face('z', END_Z, 1, CORRIDOR_X[c] - HALF_CORRIDOR, CORRIDOR_X[c] - DOOR_OPENING / 2),
    face('z', END_Z, 1, CORRIDOR_X[c] + DOOR_OPENING / 2, CORRIDOR_X[c] + HALF_CORRIDOR),
  ]),
];

/** Faces that get a stone plinth at the bottom and a cornice at the top. */
export const TRIM_FACES: readonly WallFace[] = [
  face('z', HALL_HALF_D, -1, -HALL_HALF_W, HALL_HALF_W),
  face('x', -HALL_HALF_W, 1, -HALL_HALF_D, HALL_HALF_D),
  face('x', HALL_HALF_W, -1, -HALL_HALF_D, HALL_HALF_D),
  ...NORTH_SEGMENTS.map(([a, b]) => face('z', NORTH_Z, 1, a, b)),
  ...CORRIDORS.flatMap((c) => [
    face('x', CORRIDOR_X[c] - HALF_CORRIDOR, 1, END_Z, NORTH_Z),
    face('x', CORRIDOR_X[c] + HALF_CORRIDOR, -1, END_Z, NORTH_Z),
  ]),
];

/** Walkable rectangles: the hall and the three corridors. */
export interface Rect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}
export const WALKABLE: readonly Rect[] = [
  { minX: -HALL_HALF_W, maxX: HALL_HALF_W, minZ: -HALL_HALF_D, maxZ: HALL_HALF_D },
  ...CORRIDORS.map((c) => ({ minX: CORRIDOR_X[c] - HALF_CORRIDOR, maxX: CORRIDOR_X[c] + HALF_CORRIDOR, minZ: END_Z, maxZ: NORTH_Z })),
];

/** A cross beam under the ceiling. `along` is the axis it runs along. */
export interface BeamSpec {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly along: 'x' | 'z';
}

/** Beams: across every corridor each 3 m, and across the hall each 2 m. Spacing and ends are fixed, not random. */
export const BEAMS: readonly BeamSpec[] = [
  ...CORRIDORS.flatMap((c) =>
    Array.from({ length: 6 }, (_, i): BeamSpec => ({ x: CORRIDOR_X[c], z: NORTH_Z - 3 * (i + 1) + 0.5, length: CORRIDOR_WIDTH + 0.2, along: 'x' })),
  ),
  ...[-3, -1, 1, 3].map((z): BeamSpec => ({ x: 0, z, length: HALL.width + 0.2, along: 'x' })),
];

/** A cable run along a wall face, from `from` to `to` along the face, at heights `ys`. */
export interface CableRun {
  readonly face: WallFace;
  readonly ys: readonly number[];
}

export const CABLE_RUNS: readonly CableRun[] = [
  ...CORRIDORS.flatMap((c): CableRun[] => [
    { face: face('x', CORRIDOR_X[c] - HALF_CORRIDOR, 1, END_Z + 0.3, NORTH_Z - 0.3), ys: [2.62, 2.42] },
    { face: face('x', CORRIDOR_X[c] + HALF_CORRIDOR, -1, END_Z + 0.3, NORTH_Z - 0.3), ys: [2.62, 2.42] },
  ]),
  { face: face('z', HALL_HALF_D, -1, -HALL_HALF_W + 0.3, HALL_HALF_W - 0.3), ys: [2.62] },
  { face: face('x', -HALL_HALF_W, 1, -HALL_HALF_D + 0.3, HALL_HALF_D - 0.3), ys: [2.62] },
  { face: face('x', HALL_HALF_W, -1, -HALL_HALF_D + 0.3, HALL_HALF_D - 0.3), ys: [2.62] },
];

/** Where each corridor's door text plate sits on the end wall (the plate itself is drawn by Floor1Visuals). */
export const DOOR_PLATE = Object.freeze({ y: 2.85, w: 1.5, h: 0.5 });

export function endWallCentreX(c: CorridorLetter): number {
  return CORRIDOR_X[c];
}
