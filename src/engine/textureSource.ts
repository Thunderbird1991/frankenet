import * as THREE from 'three';

/**
 * Loads optional image textures that a floor looks for by file name, for example `public/assets/textures/brick-crypt.webp`.
 * The request lives here in the engine, never in a floor module. A missing or broken file gives `null` and is remembered,
 * so one file is requested once. The texture belongs to the caller, who tracks it in the floor scope.
 */
export interface TextureSource {
  load(file: string): Promise<THREE.Texture | null>;
  /** Stops handing out textures. One that arrives afterwards is disposed. Textures already handed out belong to the caller. */
  dispose(): void;
}

export interface TextureSourceDeps {
  /** Fetches and decodes one image by URL. Rejects when the file is missing or is not an image. */
  loadImage: (url: string) => Promise<THREE.Texture>;
  warn: (msg: string) => void;
  /** Folder URL with a trailing slash, for example `/assets/textures/`. */
  dir: string;
}

export function createTextureSource(deps: TextureSourceDeps): TextureSource {
  const cache = new Map<string, Promise<THREE.Texture | null>>();
  let disposed = false;

  const run = async (file: string): Promise<THREE.Texture | null> => {
    try {
      const tex = await deps.loadImage(`${deps.dir}${file}`);
      if (disposed) {
        tex.dispose();
        return null;
      }
      return tex;
    } catch (err) {
      // The dev server answers a missing path with an HTML page and status 200, which fails to decode here.
      if (!disposed) deps.warn(`[frankenet] texture "${file}": ${err instanceof Error ? err.message : 'could not be loaded'}, keeping the procedural look`);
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
      cache.clear();
    },
  };
}

/** The browser source for a folder, or null where there is no page to load from (tests, node). */
export function createBrowserTextureSource(dir: string): TextureSource | null {
  if (typeof document === 'undefined' || typeof location === 'undefined') return null;
  const loader = new THREE.TextureLoader();
  return createTextureSource({
    loadImage: (url) => loader.loadAsync(url),
    warn: (m) => console.warn(m),
    dir,
  });
}
