// Floor 2 visuals: Map_Plane with a label, stepped planchette slide, three flames, region glow, card burn and door unlock.
// No telemetry is decided here and no randomness is used for telemetry: the landing spot is a hash of the entity.
// GPU resources are made through the floor scope, so the floor's dispose frees them (threejs-conventions).
import * as THREE from 'three';
import type { Door } from '../../engine/door';
import type { FloorContext } from '../../engine/floorContext';
import { PALETTE } from '../../engine/palette';
import type { BlockBuilder } from '../shared/blocks';
import type { CardId, Floor2VisualsPort } from './deps';
import { FLOOR2_CONFIG } from './config';
import { PLANCHETTE_BASE, SIGN_POS, type SignalCandleName } from './layout';

/** The ouija table top is 3 m by 2 m, 0.9 m high. The map sits just above it. */
const TABLE_TOP_Y = 0.9;
const MAP_SIZE: readonly [number, number] = [2.8, 1.8];
const LABEL_SIZE: readonly [number, number] = [2.4, 0.6];
const LABEL_POS: readonly [number, number, number] = SIGN_POS;
const GLOW_RADIUS = 0.28;
const CANVAS: readonly [number, number] = [768, 192];

/** Fixed landing spots on the map (x, z). The planchette stops on the one chosen by the entity hash. */
export const LANDING_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [-1.0, -0.5],
  [-0.35, -0.55],
  [0.35, -0.5],
  [1.0, -0.45],
  [-1.0, 0.45],
  [-0.35, 0.5],
  [0.35, 0.55],
  [1.0, 0.45],
];

/** FNV-1a. Deterministic, so one entity always lands on the same spot. */
export function landingSpot(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % LANDING_SPOTS.length;
}

export interface FlameControl {
  /** `n01` is 0..1, or null to hide the flame (the signal is missing). */
  set(name: SignalCandleName, n01: number | null): void;
}

export interface Floor2VisualsOptions {
  ctx: FloorContext;
  builder: BlockBuilder;
  scene: THREE.Scene;
  planchette: THREE.Object3D;
  /** The tarot card meshes by card id. */
  cards: ReadonlyMap<CardId, THREE.Object3D>;
  door: Door;
  flames: FlameControl;
}

export class Floor2Visuals implements Floor2VisualsPort {
  private readonly mapPlane: THREE.Mesh;
  private readonly label: THREE.Mesh;
  private readonly glow: THREE.Mesh;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly labelMat: THREE.MeshBasicMaterial;
  private readonly labelTex: THREE.CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private spot = 0;
  private reduced = false;
  private lit = false;
  private active = false;

  constructor(private readonly o: Floor2VisualsOptions) {
    const { scope } = o.ctx;

    const mapGeo = scope.geometry(new THREE.PlaneGeometry(MAP_SIZE[0], MAP_SIZE[1]));
    this.mapPlane = new THREE.Mesh(mapGeo, o.builder.material(PALETTE.driedBlood));
    this.mapPlane.name = 'map-plane';
    this.mapPlane.rotation.x = -Math.PI / 2;
    this.mapPlane.position.set(0, TABLE_TOP_Y + 0.004, 0);
    this.mapPlane.receiveShadow = true;
    scope.object(this.mapPlane);

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS[0];
    this.canvas.height = CANVAS[1];
    this.labelTex = scope.texture(new THREE.CanvasTexture(this.canvas));
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.labelTex.generateMipmaps = false; // a flat UI plate: no mipmap rebuild on each redraw
    this.labelTex.minFilter = THREE.LinearFilter;
    // Unlit on purpose: a text plate and a glow disc must not take clay lighting.
    this.labelMat = scope.material(new THREE.MeshBasicMaterial({ map: this.labelTex, transparent: true, depthWrite: false }));
    const labelGeo = scope.geometry(new THREE.PlaneGeometry(LABEL_SIZE[0], LABEL_SIZE[1]));
    this.label = new THREE.Mesh(labelGeo, this.labelMat);
    this.label.name = 'map-label';
    this.label.position.set(LABEL_POS[0], LABEL_POS[1], LABEL_POS[2]);
    this.label.visible = false;
    scope.object(this.label);

    const glowGeo = scope.geometry(new THREE.CircleGeometry(GLOW_RADIUS, 24));
    this.glowMat = scope.material(new THREE.MeshBasicMaterial({ color: PALETTE.amberCandle, transparent: true, opacity: 0.55, depthWrite: false }));
    this.glow = new THREE.Mesh(glowGeo, this.glowMat);
    this.glow.name = 'region-glow';
    this.glow.rotation.x = -Math.PI / 2;
    this.glow.visible = false;
    scope.object(this.glow);
  }

  /** True once a case is shown: the floor then stops the idle planchette sway. */
  get controlsPlanchette(): boolean {
    return this.active;
  }

  setCase(label: string, entityKey: string): void {
    this.active = true;
    this.spot = landingSpot(entityKey);
    const spot = LANDING_SPOTS[this.spot] as readonly [number, number];
    this.glow.position.set(spot[0], TABLE_TOP_Y + 0.012, spot[1]);
    this.drawLabel(label);
    this.label.visible = true;
  }

  setSlide(progress: number): void {
    const p = Math.min(1, Math.max(0, progress));
    // Stepped, like stop motion: the planchette jumps between `steps` positions.
    const steps = FLOOR2_CONFIG.slide.steps;
    const k = Math.floor(p * steps) / steps;
    const spot = LANDING_SPOTS[this.spot] as readonly [number, number];
    const at = p >= 1 ? 1 : k;
    this.o.planchette.position.x = PLANCHETTE_BASE[0] + (spot[0] - PLANCHETTE_BASE[0]) * at;
    this.o.planchette.position.z = PLANCHETTE_BASE[2] + (spot[1] - PLANCHETTE_BASE[2]) * at;
    this.o.planchette.position.y = PLANCHETTE_BASE[1];
    this.o.planchette.rotation.y = 0;
  }

  setFlames(bgp01: number | null, probing01: number | null, telescope01: number | null): void {
    this.o.flames.set('candle-bgp', bgp01);
    this.o.flames.set('candle-probing', probing01);
    this.o.flames.set('candle-telescope', telescope01);
  }

  placeCard(id: CardId): void {
    const card = this.o.cards.get(id);
    if (!card) return;
    card.position.set(this.o.planchette.position.x, PLANCHETTE_BASE[1] + 0.08, this.o.planchette.position.z);
    card.rotation.y = 0;
  }

  burnCard(id: CardId): void {
    const card = this.o.cards.get(id);
    if (card) card.visible = false;
  }

  relight(): void {
    this.lit = true;
    this.setFlames(1, 1, 1);
    this.glow.visible = true;
  }

  unlockDoor(): void {
    this.o.door.unlock();
  }

  setMotion(reducedMotion: boolean): void {
    this.reduced = reducedMotion;
  }

  /** Stepped Stop_Motion_Clock time in seconds. The glow pulses slowly unless motion is reduced. */
  update(timeS: number): void {
    if (!this.lit) return;
    this.glowMat.opacity = this.reduced ? 0.55 : 0.45 + 0.15 * Math.sin(timeS * 2.5);
  }

  private drawLabel(text: string): void {
    const g = this.canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, CANVAS[0], CANVAS[1]);
    g.fillStyle = 'rgba(28, 26, 31, 0.85)';
    g.fillRect(0, 0, CANVAS[0], CANVAS[1]);
    g.fillStyle = '#e8e0cf';
    g.font = '600 38px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Two lines at most: the entity, then the start time (the text is "entity, start").
    const i = text.lastIndexOf(', ');
    const lines = i > 0 ? [text.slice(0, i), text.slice(i + 2)] : [text];
    lines.forEach((l, n) => g.fillText(l, CANVAS[0] / 2, CANVAS[1] * ((n + 1) / (lines.length + 1)), CANVAS[0] - 40));
    this.labelTex.needsUpdate = true;
  }
}
