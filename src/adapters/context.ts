// Adapter context: every outside dependency an adapter uses, so tests can swap them.
// See .kiro/specs/data-layer/design.md section 6.4.

import { createViteBundledLoader } from './cache/bundled.vite';
import type { BundledLoader, GhostManifest } from './cache/bundled';
import { createLocalCache, createMemoryStorage } from './cache/localCache';
import type { LocalCache } from './cache/localCache';
import type { SnapshotFile } from './cache/snapshot';

/** The few WebSocket members RIS Live uses. The browser and Node `WebSocket` both fit. */
export interface WebSocketLike {
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: { data?: unknown }) => void): void;
  removeEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: { data?: unknown }) => void): void;
}

export interface AdapterContext {
  fetch: typeof fetch;
  now: () => Date;
  cache: LocalCache;
  bundled: BundledLoader;
  webSocket?: (url: string) => WebSocketLike;
  env: 'browser' | 'node';
  /** IODA base without `/v2`: '/api/ioda' in the browser, the real host in Node. */
  iodaBase: string;
  /** Radar proxy base. An empty string means "not configured" (Node without FRANKENET_RADAR_BASE). */
  radarBase: string;
}

export const IODA_DIRECT_BASE = 'https://api.ioda.inetintel.cc.gatech.edu';

function detectEnv(): 'browser' | 'node' {
  return typeof window !== 'undefined' && typeof document !== 'undefined' ? 'browser' : 'node';
}

/** Loads the fs based loader only when first used, so browser code never evaluates `node:fs`. */
function createLazyNodeLoader(): BundledLoader {
  let loader: Promise<BundledLoader> | undefined;
  const get = (): Promise<BundledLoader> => {
    // The specifier is a variable on purpose: a literal would make the browser build bundle
    // `node:fs` and warn. This branch only runs in Node.
    const specifier = './cache/bundled.node';
    loader ??= import(/* @vite-ignore */ specifier).then((m: typeof import('./cache/bundled.node')) =>
      m.createNodeBundledLoader(),
    );
    return loader;
  };
  return {
    find: async (name): Promise<SnapshotFile | null> => (await get()).find(name),
    listGhostEvents: async (): Promise<readonly GhostManifest[]> => (await get()).listGhostEvents(),
    findGhost: async (eventId, name): Promise<SnapshotFile | null> => (await get()).findGhost(eventId, name),
  };
}

function webSocketFactory(): ((url: string) => WebSocketLike) | undefined {
  const Ctor = (globalThis as { WebSocket?: new (url: string) => unknown }).WebSocket;
  if (Ctor === undefined) return undefined;
  return (url) => new Ctor(url) as WebSocketLike;
}

function nodeRadarBase(): string {
  return typeof process !== 'undefined' ? (process.env['FRANKENET_RADAR_BASE'] ?? '') : '';
}

/** Never throws, including when `localStorage` is missing or blocked. */
export function createDefaultContext(options?: { env?: 'browser' | 'node' }): AdapterContext {
  const env = options?.env ?? detectEnv();
  const webSocket = webSocketFactory();
  return {
    fetch: (input, init) => globalThis.fetch(input, init),
    now: () => new Date(),
    // Node's own localStorage is experimental and can warn or throw, so Node uses memory.
    cache: env === 'browser' ? createLocalCache() : createLocalCache(createMemoryStorage()),
    bundled: env === 'browser' ? createViteBundledLoader() : createLazyNodeLoader(),
    ...(webSocket !== undefined ? { webSocket } : {}),
    env,
    iodaBase: env === 'browser' ? '/api/ioda' : IODA_DIRECT_BASE,
    radarBase: env === 'browser' ? '/api/radar-hijacks' : nodeRadarBase(),
  };
}
