import * as THREE from 'three';
import { PALETTE } from '../engine/palette';
import type { FloorContext, FloorModule } from '../engine/floorContext';
import type { FloorLayout } from './types';

const layout: FloorLayout = {
  id: 'prologue',
  room: { width: 10, depth: 8, height: 3.2 },
  spawn: { position: [0, 0, 3], yaw: 0 },
  props: [],
  colliders: [],
  zones: [],
  candles: [],
};

/**
 * Temporary lit empty room so `npm run dev` shows something before the real floors exist.
 * Task 8.1 replaces it in the floor registry. It uses a plain material because the
 * clay material factory arrives in task 6.1.
 */
export function createStubFloor(): FloorModule {
  let scope: FloorContext['scope'] | null = null;
  return {
    layout,
    mount(_scene, ctx) {
      scope = ctx.scope;
      const { width, depth } = layout.room;
      const floorMat = ctx.scope.material(new THREE.MeshStandardMaterial({ color: PALETTE.bruisedPurple, roughness: 0.9 }));
      const floorGeo = ctx.scope.geometry(new THREE.PlaneGeometry(width, depth));
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      ctx.scope.object(floor);

      const light = new THREE.PointLight(PALETTE.amberCandle, 20, 12);
      light.position.set(0, 2.2, 0);
      ctx.scope.object(light);
      ctx.scope.object(new THREE.HemisphereLight(PALETTE.bone, PALETTE.bruisedPurple, 0.12));
    },
    dispose() {
      scope?.disposeAll();
    },
  };
}
