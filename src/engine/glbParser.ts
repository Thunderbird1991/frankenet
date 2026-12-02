import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG } from './config';
import type { GltfParserLike } from './glbLoader';

/**
 * The real parser: GLTFLoader with a DRACOLoader that reads the decoder files from
 * CONFIG.glb.dracoPath, and the meshopt decoder (the models in public/assets/models/ are meshopt compressed by
 * gltf-transform optimize). The GlbLoader calls this on the first valid .glb only,
 * so the decoder is never fetched when no model exists.
 */
export function createGltfParser(): GltfParserLike {
  const draco = new DRACOLoader();
  draco.setDecoderPath(CONFIG.glb.dracoPath);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return {
    parse: (data, path) =>
      new Promise((resolve, reject) => {
        loader.parse(data, path, (gltf) => resolve({ scene: gltf.scene }), reject);
      }),
    dispose: () => draco.dispose(),
  };
}

