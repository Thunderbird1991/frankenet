import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createClayMaterial, disposeSharedBumpMap, isClayMaterial, peekSharedBumpMap } from '../clayMaterial';
import { CONFIG } from '../config';
import { GlbLoader, isGlb, type GlbDeps, type GltfParserLike, type ResponseLike } from '../glbLoader';
import { Registry } from '../registry';

afterEach(() => disposeSharedBumpMap());

const GLB_BYTES = (): ArrayBuffer => {
  const b = new Uint8Array(16);
  b.set([0x67, 0x6c, 0x54, 0x46]); // "glTF"
  return b.buffer;
};
const HTML_BYTES = (): ArrayBuffer => new TextEncoder().encode('<!doctype html><html></html>').buffer as ArrayBuffer;

const ok = (bytes: ArrayBuffer): ResponseLike => ({ ok: true, status: 200, arrayBuffer: async () => bytes });
const notFound = (): ResponseLike => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });

function box(size = 1): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial());
}

function modelOf(mesh: THREE.Mesh): THREE.Object3D {
  const g = new THREE.Group();
  g.add(mesh);
  return g;
}

interface Setup {
  loader: GlbLoader;
  registry: Registry;
  warn: ReturnType<typeof vi.fn>;
  fetch: ReturnType<typeof vi.fn>;
  makeParser: ReturnType<typeof vi.fn>;
  scene: THREE.Scene;
}

function setup(over: Partial<GlbDeps> = {}, parse?: GltfParserLike['parse']): Setup {
  const registry = new Registry();
  const warn = vi.fn();
  const fetch = vi.fn(async () => notFound());
  const parser: GltfParserLike = { parse: parse ?? (async () => ({ scene: modelOf(box()) })) };
  const makeParser = vi.fn(() => parser);
  const loader = new GlbLoader({
    fetch: over.fetch ?? fetch,
    makeParser: over.makeParser ?? makeParser,
    warn,
    registry,
    ...over,
  });
  return { loader, registry, warn, fetch, makeParser, scene: new THREE.Scene() };
}

function place(s: Setup, name: string, hero = false, size = 2): THREE.Mesh {
  const mesh = box(size);
  mesh.name = name;
  s.scene.add(mesh);
  s.registry.addInteractable({ name, object: mesh, prompt: 'x', locked: false, enabled: true });
  s.registry.addCollider({ id: name, enabled: true, minX: 0, maxX: 1, minZ: 0, maxZ: 1 });
  s.loader.register({ name, object: mesh, hero });
  return mesh;
}

describe('isGlb', () => {
  it('accepts the glTF magic and rejects other bytes', () => {
    expect(isGlb(GLB_BYTES())).toBe(true);
    expect(isGlb(HTML_BYTES())).toBe(false);
    expect(isGlb(new ArrayBuffer(0))).toBe(false);
    expect(isGlb(new ArrayBuffer(3))).toBe(false);
  });
});

describe('GlbLoader', () => {
  // Feature: engine-and-greybox, Property 20: Non-GLB bytes never replace a placeholder
  it('Property 20: non-GLB bytes keep the placeholder, log one warning naming the prop, and never throw', async () => {
    const notGlb = fc
      .uint8Array({ maxLength: 64 })
      .filter((b) => !(b.length >= 4 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46));
    await fc.assert(
      fc.asyncProperty(notGlb, async (bytes) => {
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const s = setup({ fetch: async () => ok(buf) });
        const mesh = place(s, 'heart-machine');
        const before = s.registry.counts();
        s.loader.loadFloor();
        await s.loader.whenIdle();
        expect(s.warn).toHaveBeenCalledTimes(1);
        expect(String(s.warn.mock.calls[0]?.[0])).toContain('heart-machine');
        expect(mesh.parent).toBe(s.scene);
        expect(s.registry.interactables[0]?.object).toBe(mesh);
        expect(s.registry.counts()).toEqual(before);
        expect(s.makeParser).not.toHaveBeenCalled();
      }),
      { numRuns: 200 },
    );
  });

  it('a placeholder swap keeps position, rotation and registrations', () => {
    const s = setup();
    const ph = place(s, 'monster', true, 2);
    ph.position.set(1, 2, 3);
    ph.rotation.y = 0.5;
    const counts = s.registry.counts();
    const geo = ph.geometry;
    let phGeoDisposed = 0;
    geo.addEventListener('dispose', () => phGeoDisposed++);

    const model = modelOf(box(1));
    expect(s.loader.swap('monster', model)).toBe(true);

    expect(model.parent).toBe(s.scene);
    expect(ph.parent).toBeNull();
    expect(model.position.x).toBeCloseTo(1, 6);
    expect(model.position.y).toBeCloseTo(2, 6);
    expect(model.position.z).toBeCloseTo(3, 6);
    expect(model.quaternion.equals(ph.quaternion)).toBe(true);
    expect(model.scale.x).toBeCloseTo(2, 6); // 1 m model fitted into the 2 m block
    expect(phGeoDisposed).toBe(1);
    expect(s.registry.counts()).toEqual(counts);
    expect(s.registry.interactables[0]?.object).toBe(model);
  });

  it('swap returns false for an unknown prop', () => {
    expect(setup().loader.swap('nothing', new THREE.Group())).toBe(false);
  });

  it('a missing file keeps the block with one warning', async () => {
    const s = setup({ fetch: async () => notFound() });
    const mesh = place(s, 'lectern');
    s.loader.loadFloor();
    await s.loader.whenIdle();
    expect(s.warn).toHaveBeenCalledTimes(1);
    expect(String(s.warn.mock.calls[0]?.[0])).toContain('lectern');
    expect(mesh.parent).toBe(s.scene);
  });

  it('an HTML page with status 200 is treated as a failure and keeps the block', async () => {
    const s = setup({ fetch: async () => ok(HTML_BYTES()) });
    const mesh = place(s, 'lectern');
    s.loader.loadFloor();
    await s.loader.whenIdle();
    expect(s.warn).toHaveBeenCalledTimes(1);
    expect(mesh.parent).toBe(s.scene);
  });

  it('a fetch error and a parse error each give one warning and never throw', async () => {
    const a = setup({
      fetch: async () => {
        throw new Error('network down');
      },
    });
    place(a, 'a-prop');
    a.loader.loadFloor();
    await a.loader.whenIdle();
    expect(a.warn).toHaveBeenCalledTimes(1);

    const b = setup({ fetch: async () => ok(GLB_BYTES()) }, async () => {
      throw new Error('bad gltf');
    });
    const mesh = place(b, 'b-prop');
    b.loader.loadFloor();
    await b.loader.whenIdle();
    expect(b.warn).toHaveBeenCalledTimes(1);
    expect(mesh.parent).toBe(b.scene);
  });

  it('creates the parser lazily on the first valid glb', async () => {
    const s = setup({ fetch: async () => ok(GLB_BYTES()) });
    place(s, 'one');
    expect(s.makeParser).not.toHaveBeenCalled();
    s.loader.loadFloor();
    await s.loader.whenIdle();
    expect(s.makeParser).toHaveBeenCalledTimes(1);
  });

  it('requests only the registered props of the mounted floor, from the props path', async () => {
    const spy = vi.fn(async () => notFound());
    const t = setup({ fetch: spy });
    place(t, 'old-prop');
    t.loader.cancelAll();
    place(t, 'new-prop');
    t.loader.loadFloor();
    await t.loader.whenIdle();
    expect(spy.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([`${CONFIG.glb.propsPath}new-prop.glb`]);
  });

  it('a result that arrives after cancelAll is disposed and never added', async () => {
    let release!: (scene: THREE.Object3D) => void;
    const late = new Promise<{ scene: THREE.Object3D }>((resolve) => {
      release = (scene) => resolve({ scene });
    });
    const s = setup({ fetch: async () => ok(GLB_BYTES()) }, () => late);
    const ph = place(s, 'monster');
    s.loader.loadFloor();
    await vi.waitFor(() => expect(s.makeParser).toHaveBeenCalled());
    await Promise.resolve();

    s.loader.cancelAll(); // the floor is disposed while the parse is in flight
    const lateMesh = box(1);
    let geoDisposed = 0;
    lateMesh.geometry.addEventListener('dispose', () => geoDisposed++);
    const lateModel = modelOf(lateMesh);
    release(lateModel);
    await s.loader.whenIdle();
    await new Promise((r) => setTimeout(r, 0));

    expect(lateModel.parent).toBeNull();
    expect(geoDisposed).toBe(1);
    expect(ph.parent).toBe(s.scene);
    expect(s.warn).not.toHaveBeenCalled();
  });

  it('an aborted fetch is not reported as a failure', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise<ResponseLike>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const s = setup({ fetch: fetchImpl });
    place(s, 'monster');
    s.loader.loadFloor();
    s.loader.cancelAll();
    await s.loader.whenIdle();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.warn).not.toHaveBeenCalled();
  });

  it('never runs more than the configured number of requests at once', async () => {
    let inFlight = 0;
    let max = 0;
    const s = setup({
      fetch: async () => {
        inFlight++;
        max = Math.max(max, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        return notFound();
      },
    });
    for (let i = 0; i < 7; i++) place(s, `prop-${i}`);
    s.loader.loadFloor();
    await s.loader.whenIdle();
    expect(max).toBe(CONFIG.glb.maxConcurrent);
    expect(max).toBeLessThanOrEqual(2);
  });

  it('sets castShadow only when the placeholder was a hero prop', () => {
    const s = setup();
    place(s, 'hero-prop', true);
    place(s, 'plain-prop', false);
    const heroModel = modelOf(box());
    const plainModel = modelOf(box());
    s.loader.swap('hero-prop', heroModel);
    s.loader.swap('plain-prop', plainModel);
    expect((heroModel.children[0] as THREE.Mesh).castShadow).toBe(true);
    expect((plainModel.children[0] as THREE.Mesh).castShadow).toBe(false);
  });

  it('replaces non-clay materials by clay materials that keep the base colour map', () => {
    const s = setup();
    place(s, 'monster', true);
    const map = new THREE.Texture();
    const old = new THREE.MeshStandardMaterial({ map });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), old);
    const clayAlready = createClayMaterial();
    const keep = new THREE.Mesh(new THREE.BoxGeometry(), clayAlready);
    const model = new THREE.Group();
    model.add(mesh, keep);
    s.loader.swap('monster', model);

    expect(isClayMaterial(mesh.material as THREE.Material)).toBe(true);
    expect((mesh.material as THREE.MeshStandardMaterial).map).toBe(map);
    expect((mesh.material as THREE.MeshStandardMaterial).roughness).toBe(CONFIG.clay.roughness);
    expect(keep.material).toBe(clayAlready); // a clay material is left alone
  });

  it('disposes the model geometries, materials and textures with the floor, but not the shared bump map', () => {
    const s = setup();
    place(s, 'monster', true);
    const map = new THREE.Texture();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map }));
    const model = modelOf(mesh);
    s.loader.swap('monster', model);

    const disposed = { geo: 0, map: 0, bump: 0, mat: 0 };
    mesh.geometry.addEventListener('dispose', () => disposed.geo++);
    map.addEventListener('dispose', () => disposed.map++);
    const bump = peekSharedBumpMap() as THREE.Texture;
    bump.addEventListener('dispose', () => disposed.bump++);
    (mesh.material as THREE.Material).addEventListener('dispose', () => disposed.mat++);

    s.loader.cancelAll();
    expect(disposed).toEqual({ geo: 1, map: 1, bump: 0, mat: 1 });
    expect(model.parent).toBeNull();
    expect(() => s.loader.cancelAll()).not.toThrow();
  });
});
