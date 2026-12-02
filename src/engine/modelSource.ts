import type * as THREE from 'three';
import { createGltfParser } from './glbParser';
import { disposeModel, isGlb } from './glbLoader';
import type { GltfParserLike, ResponseLike } from './glbLoader';

/**
 * Loads optional `.glb` files that a floor looks for by file name, for example
 * `public/assets/models/finale-server-rack.glb`. The fetch lives here in the engine, never in a floor module.
 * A missing file gives `null` and is remembered, so one file is requested once and one loaded copy is shared.
 */
export interface ModelSource {
  load(file: string): Promise<THREE.Object3D | null>;
  /** Aborts requests and releases the parser. Models already handed out belong to the caller. */
  dispose(): void;
}

export interface ModelSourceDeps {
  fetch: (url: string, init?: { signal?: AbortSignal }) => Promise<ResponseLike>;
  makeParser: () => GltfParserLike;
  warn: (msg: string) => void;
  /** Folder URL with a trailing slash, for example `/assets/models/`. */
  dir: string;
}

export function createModelSource(deps: ModelSourceDeps): ModelSource {
  const controller = new AbortController();
  const cache = new Map<string, Promise<THREE.Object3D | null>>();
  let parser: GltfParserLike | null = null;
  let disposed = false;

  const run = async (file: string): Promise<THREE.Object3D | null> => {
    try {
      const res = await deps.fetch(`${deps.dir}${file}`, { signal: controller.signal });
      if (disposed || !res.ok) return null; // a missing file is normal: the floor keeps its procedural model
      const bytes = await res.arrayBuffer();
      // The dev server answers a missing path with an HTML page and status 200.
      if (disposed || !isGlb(bytes)) return null;
      parser ??= deps.makeParser();
      const gltf = await parser.parse(bytes, deps.dir);
      if (disposed) {
        disposeModel(gltf.scene);
        return null;
      }
      return gltf.scene;
    } catch (err) {
      if (!disposed) deps.warn(`[frankenet] model "${file}": ${err instanceof Error ? err.message : String(err)}, keeping the procedural model`);
      return null;
    }
  };

  return {
    load(file) {
      let p = cache.get(file);
      if (!p) {
        p = run(file);
        cache.set(file, p);
      }
      return p;
    },
    dispose() {
      disposed = true;
      controller.abort();
      parser?.dispose?.();
      parser = null;
      cache.clear();
    },
  };
}

/** The browser source for a folder, or null where there is no page to fetch from (tests, node). */
export function createBrowserModelSource(dir: string): ModelSource | null {
  if (typeof fetch !== 'function' || typeof location === 'undefined') return null;
  return createModelSource({
    fetch: (url, init) => fetch(url, init),
    makeParser: createGltfParser,
    warn: (m) => console.warn(m),
    dir,
  });
}
