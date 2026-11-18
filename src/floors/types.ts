// Plain data types for floor layouts. No Three.js import.

export type FloorId = 'prologue' | 'floor1' | 'floor2' | 'finale';

export type Vec3 = readonly [number, number, number];

export interface PropSpec {
  /** Prop_Name: /^[a-z0-9]+(-[a-z0-9]+)*$/, unique within the floor. */
  name: string;
  kind: 'box' | 'door' | 'instanced-member';
  position: Vec3;
  size: Vec3;
  yaw?: number;
  hero: boolean;
  solid: boolean;
  prompt?: string;
  lockedPrompt?: string;
  /** Seconds the player must hold E. Emits hold-* events instead of interact. */
  holdSeconds?: number;
  locked?: boolean;
}

export interface ZoneSpec {
  name: string;
  center: Vec3;
  size: Vec3;
}

export interface ColliderSpec {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface InstancedItem {
  position: Vec3;
  scale?: Vec3;
  yaw?: number;
}

/** A set of repeated props drawn as one InstancedMesh. */
export interface InstancedGroupSpec {
  /** Group name, for example `candles` or `hanging-cables`. */
  name: string;
  items: InstancedItem[];
}

export interface FloorLayout {
  id: FloorId;
  room: { width: number; depth: number; height: number };
  spawn: { position: Vec3; yaw: number };
  props: PropSpec[];
  colliders: ColliderSpec[];
  zones: ZoneSpec[];
  candles: Vec3[];
  instanced: InstancedGroupSpec[];
}
