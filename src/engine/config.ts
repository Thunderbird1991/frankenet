import { PALETTE } from './palette';

/** Every tuning value for the engine and greybox floors lives here. */
export const CONFIG = Object.freeze({
  player: {
    walkSpeed: 3.0, // m/s
    eyeHeight: 1.6, // m
    radius: 0.3, // m, horizontal circle
    maxDelta: 0.05, // s, frame delta clamp applied before movement
    interactRange: 2.5, // m
    pitchLimitDeg: 85,
  },
  sensitivity: {
    min: 0.2,
    max: 3.0,
    default: 1.0,
    storageKey: 'frankenet.settings.mouseSensitivity',
  },
  stopMotion: { fps: 12, epsilon: 1e-9 },
  flicker: { min: 0.8, max: 1.2, seed: 0x5eed },
  lighting: {
    maxPointLights: 8,
    maxShadowLights: 2,
    shadowMapSize: 1024,
    ambientMax: 0.15,
    ambientIntensity: 0.12,
    candleIntensity: 6, // candela per lit candle at flicker factor 1
    candleDistance: 10, // m
    candleDecay: 2,
    rimIntensity: 2, // capped below the combined candle intensity by the rig
    rimColor: 0x9fb8ff, // cold window light, not part of the seven Palette colours
    emissiveFlameRadius: 0.04, // m
  },
  renderer: { maxPixelRatio: 2 },
  glb: { maxConcurrent: 2, propsPath: '/assets/props/', dracoPath: '/draco/' },
  door: { openSeconds: 1.0, openSecondsReducedMotion: 0.1, fadeSeconds: 0.4 },
  debug: { fpsWindow: 30, updateHz: 4, lowFps: 55 },
  // maxTexturesPerFloor 7: the Prologue with every .glb loaded has brick, floor, door, heart machine, candle and cable textures, plus the shared bump map.
  perf: { maxDrawCalls: 80, maxTriangles: 150_000, maxTexturesPerFloor: 7, slowMountMs: 500 },
  clay: {
    roughness: 0.88,
    metalness: 0.08,
    defaultColor: PALETTE.bone,
    bumpSeed: 0xc1a7,
    bumpSize: 256,
    bumpScale: 1.0,
  },
  hud: { minPromptPx: 20 },
} as const);
