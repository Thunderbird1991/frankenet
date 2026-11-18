import * as THREE from 'three';
import { CONFIG } from './config';
import type { EngineEvents } from './events';
import { HoldTracker, validHoldSeconds } from './hold';
import { computeHud, EKey, type HudState, type HudTarget } from './hud';
import type { Interactable, Registry } from './registry';

export interface InteractionDeps {
  camera: THREE.PerspectiveCamera;
  registry: Registry;
  events: EngineEvents;
  /** Receives the HUD state every frame. HudView only writes when it changed. */
  hud: { apply(state: HudState): void };
  /** True while pointer lock is active. */
  isLocked: () => boolean;
  /** True when the controller accepts input (false during transitions and puzzles). */
  isEnabled: () => boolean;
  /** Development builds log interact events. */
  dev?: boolean;
  log?: (msg: string) => void;
}

/** One reused ray cast from the screen centre against enabled interactables only. */
export class InteractionSystem {
  private readonly raycaster = new THREE.Raycaster();
  private readonly center = new THREE.Vector2(0, 0);
  private readonly objects: THREE.Object3D[] = [];
  private readonly eKey = new EKey();
  private target: Interactable | null = null;
  private readonly hold = new HoldTracker();
  private holdTarget: Interactable | null = null;
  private holdPress = false;
  private readonly progressPayload = { name: '', progress: 0 };
  private readonly removers: Array<() => void> = [];
  private readonly log: (msg: string) => void;

  constructor(private readonly deps: InteractionDeps, doc: Document | null = typeof document === 'undefined' ? null : document) {
    this.raycaster.far = CONFIG.player.interactRange;
    this.log = deps.log ?? ((m) => console.info(m));
    if (doc) {
      const down = (e: KeyboardEvent): void => {
        if (e.code === 'KeyE') this.pressE(e.repeat);
      };
      const up = (e: KeyboardEvent): void => {
        if (e.code === 'KeyE') this.eKey.onKeyUp();
      };
      doc.addEventListener('keydown', down);
      doc.addEventListener('keyup', up);
      this.removers.push(
        () => doc.removeEventListener('keydown', down),
        () => doc.removeEventListener('keyup', up),
      );
    }
  }

  get currentTarget(): Interactable | null {
    return this.target;
  }

  /** Handles one keydown of E. Exposed so tests and the key listener share one path. */
  pressE(repeat: boolean): void {
    const first = this.eKey.onKeyDown(repeat);
    const t = this.target;
    if (first && t && t.enabled && validHoldSeconds(t.holdSeconds) !== null) {
      // Hold Interactables never emit interact. The tracker decides in update().
      this.holdPress = true;
      return;
    }
    if (!first || !t || t.locked || !t.enabled) return;
    if (!this.deps.isLocked() || !this.deps.isEnabled()) return;
    this.deps.events.emit('interact', { name: t.name });
    if (this.deps.dev ?? Boolean(import.meta.env?.DEV)) this.log(`[frankenet] interact: ${t.name}`);
  }

  update(dt = 0): void {
    const locked = this.deps.isLocked();
    this.target = locked && this.deps.isEnabled() ? this.cast() : null;
    this.deps.hud.apply(computeHud({ locked, target: this.toHudTarget(this.target) }));
    this.stepHold(dt, locked);
  }

  private stepHold(dt: number, locked: boolean): void {
    const t = this.target;
    const current = t && t.enabled && validHoldSeconds(t.holdSeconds) !== null ? t : null;
    const subject = this.hold.active ? this.holdTarget : current;
    if (!subject) {
      this.holdPress = false;
      return;
    }
    const seconds = validHoldSeconds(subject.holdSeconds);
    if (seconds === null) {
      this.hold.reset();
      this.holdTarget = null;
      this.holdPress = false;
      return;
    }
    const ev = this.hold.step({
      dt,
      pressed: this.holdPress,
      keyHeld: this.eKey.isHeld,
      targeted: subject === current,
      allowed: locked && this.deps.isEnabled() && !subject.locked && subject.enabled,
      holdSeconds: seconds,
    });
    this.holdPress = false;
    const events = this.deps.events;
    switch (ev) {
      case 'start':
        this.holdTarget = subject;
        events.emit('hold-start', { name: subject.name });
        break;
      case 'progress':
        this.progressPayload.name = subject.name;
        this.progressPayload.progress = this.hold.progress;
        events.emit('hold-progress', this.progressPayload);
        break;
      case 'cancel':
        this.holdTarget = null;
        events.emit('hold-cancel', { name: subject.name });
        break;
      case 'complete':
        this.holdTarget = null;
        events.emit('hold-complete', { name: subject.name });
        break;
      default:
        break;
    }
  }

  dispose(): void {
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.target = null;
    this.hold.reset();
    this.holdTarget = null;
  }

  private toHudTarget(t: Interactable | null): HudTarget | null {
    if (!t) return null;
    const out: HudTarget = { prompt: t.prompt, locked: t.locked };
    if (t.lockedPrompt !== undefined) out.lockedPrompt = t.lockedPrompt;
    return out;
  }

  private cast(): Interactable | null {
    const list = this.deps.registry.interactables;
    this.objects.length = 0;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (it && it.enabled && !this.objects.includes(it.object)) this.objects.push(it.object);
    }
    if (this.objects.length === 0) return null;

    this.deps.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.center, this.deps.camera);
    const hits = this.raycaster.intersectObjects(this.objects, true);
    for (const hit of hits) {
      const found = this.find(hit.object, hit.instanceId);
      if (found) return found;
    }
    return null;
  }

  /** Resolves a hit (including children of a registered object and InstancedMesh ids). */
  private find(hit: THREE.Object3D, instanceId: number | undefined): Interactable | null {
    const list = this.deps.registry.interactables;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || !it.enabled) continue;
      if (!isSameOrAncestor(it.object, hit)) continue;
      if (it.instanceId !== undefined && it.instanceId !== instanceId) continue;
      return it;
    }
    return null;
  }
}

function isSameOrAncestor(ancestor: THREE.Object3D, node: THREE.Object3D): boolean {
  for (let n: THREE.Object3D | null = node; n; n = n.parent) {
    if (n === ancestor) return true;
  }
  return false;
}
