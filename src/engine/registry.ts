import type * as THREE from 'three';
import type { Aabb } from './collision';

export interface Collider extends Aabb {
  id: string;
  enabled: boolean;
}

export interface Interactable {
  /** Prop_Name. */
  name: string;
  /** Mesh used for the ray cast. */
  object: THREE.Object3D;
  /** For InstancedMesh targets such as lanterns. */
  instanceId?: number;
  prompt: string;
  lockedPrompt?: string;
  locked: boolean;
  /** Seconds to hold E. When valid, hold-* events replace the interact event. */
  holdSeconds?: number;
  /** False for greybox lanterns: registered, but no prompt. */
  enabled: boolean;
}

export interface TriggerZone extends Aabb {
  name: string;
  inside: boolean;
}

/** What the scene manager needs from a Door. Implemented by `Door`. */
export interface DoorHandle {
  readonly name: string;
  readonly exit: boolean;
  /** Name of the trigger zone that starts the exit transition. */
  readonly zone: string | undefined;
  isLocked(): boolean;
  lock(): void;
  unlock(): void;
  update(clockTime: number): void;
}

export interface RegistryCounts {
  colliders: number;
  interactables: number;
  zones: number;
}

export class Registry {
  readonly colliders: Collider[] = [];
  readonly interactables: Interactable[] = [];
  readonly zones: TriggerZone[] = [];
  readonly doors: DoorHandle[] = [];

  addDoor(d: DoorHandle): void {
    this.doors.push(d);
  }

  addCollider(c: Collider): void {
    this.colliders.push(c);
  }

  removeCollider(id: string): void {
    for (let i = this.colliders.length - 1; i >= 0; i--) {
      if ((this.colliders[i] as Collider).id === id) this.colliders.splice(i, 1);
    }
  }

  addInteractable(i: Interactable): void {
    this.interactables.push(i);
  }

  addZone(z: TriggerZone): void {
    this.zones.push(z);
  }

  /** Called by the scene manager when a floor is disposed. */
  clear(): void {
    this.colliders.length = 0;
    this.interactables.length = 0;
    this.zones.length = 0;
    this.doors.length = 0;
  }

  counts(): RegistryCounts {
    return {
      colliders: this.colliders.length,
      interactables: this.interactables.length,
      zones: this.zones.length,
    };
  }
}
