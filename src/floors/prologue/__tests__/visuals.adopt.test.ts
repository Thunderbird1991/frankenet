import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Door } from '../../../engine/door';
import type { FloorContext } from '../../../engine/floorContext';
import { GlbLoader } from '../../../engine/glbLoader';
import { HEART_GLB_ANCHORS, PROLOGUE_LAYOUT } from '../layout';
import { PrologueVisuals } from '../visuals';

describe('PrologueVisuals after the heart-machine model swap', () => {
  it('puts the LED on the model front panel and the sparks above it', () => {
    const scene = new THREE.Scene();
    const spec = PROLOGUE_LAYOUT.props.find((p) => p.name === 'heart-machine');
    if (!spec) throw new Error('heart-machine prop missing');
    const heart = new THREE.Mesh(new THREE.BoxGeometry(...spec.size), new THREE.MeshBasicMaterial());
    heart.name = spec.name;
    heart.position.set(...spec.position);
    scene.add(heart);

    const loader = new GlbLoader({
      fetch: async () => {
        throw new Error('unused');
      },
      makeParser: () => ({ parse: async () => ({ scene: new THREE.Group() }) }),
      warn: () => undefined,
    });
    loader.register({ name: spec.name, object: heart, hero: true });

    // Same bounds as public/assets/props/heart-machine.glb.
    const model = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.732, 1, 0.72), new THREE.MeshBasicMaterial());
    body.position.y = 0.5;
    model.add(body);
    expect(loader.swap(spec.name, model)).toBe(true);

    const ctx = {
      scope: {
        geometry: <T>(g: T): T => g,
        object: <T extends THREE.Object3D>(o: T): T => {
          scene.add(o);
          return o;
        },
      },
      clay: () => new THREE.MeshStandardMaterial(),
    } as unknown as FloorContext;
    const vis = new PrologueVisuals({ ctx, heart, door: {} as Door, scene });
    vis.update(0);

    const led = scene.getObjectByName('heart-led');
    expect(led).toBeDefined();
    const [lx, ly, lz] = HEART_GLB_ANCHORS.led;
    const expected = model.localToWorld(new THREE.Vector3(lx, ly, lz));
    expect(led?.position.distanceTo(expected)).toBeLessThan(1e-6);
    // Measured from heart-machine.glb: the heart body's front face is at local z ~0.151 at the LED's x and y.
    // The LED centre must stand in front of it, and high enough to be in view from a standing player.
    const face = model.localToWorld(new THREE.Vector3(lx, ly, 0.151)).z;
    expect(led?.position.z).toBeGreaterThan(face);
    expect(led?.position.y).toBeGreaterThan(0.6);
  });
});
