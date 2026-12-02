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
  // Brightness slider in Settings. It multiplies each floor's exposure; 1.0 is the brighter default level.
  brightness: {
    min: 0.7,
    max: 1.5,
    default: 1.0,
    storageKey: 'frankenet.settings.brightness',
  },
  stopMotion: { fps: 12, epsilon: 1e-9 },
  flicker: { min: 0.8, max: 1.2, seed: 0x5eed },
  lighting: {
    maxPointLights: 8,
    maxShadowLights: 2,
    shadowMapSize: 1024,
    // Before the brightness pass: ambientMax 0.15, ambientIntensity 0.12, exposure 1 (no tone mapping), no fill light.
    ambientMax: 0.4,
    ambientIntensity: 0.3,
    /**
     * Per floor. `exposure` is the renderer's toneMappingExposure (linear tone mapping, so 1.0 is the old look).
     * `ambient` is the hemisphere light, `sky` and `ground` its colours. `fill` is one soft warm directional light from
     * the player's side, so models are lit from the front and not only by candles.
     */
    floors: {
      prologue: { exposure: 1.35, ambient: 0.3, sky: 0xffd2a8, ground: 0x4a2c30, fill: { color: 0xffb878, intensity: 0.55 } },
      floor1: { exposure: 1.35, ambient: 0.28, sky: 0xe6cfae, ground: 0x3b2a4a, fill: { color: 0xffc27f, intensity: 0.5 } },
      floor2: { exposure: 1.3, ambient: 0.26, sky: 0xd9c4ae, ground: 0x3b2a4a, fill: { color: 0xffb877, intensity: 0.45 } },
      finale: { exposure: 1.4, ambient: 0.34, sky: 0xaee3cc, ground: 0x1f3a36, fill: { color: 0xffd9b0, intensity: 0.4 } },
    },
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
  // Footsteps: one footstep-1 every footstepSeconds while walking, at a pitch between footstepPitch.min and max.
  audio: { footstepSeconds: 0.45, footstepPitch: { min: 0.9, max: 1.1 }, footstepSeed: 0x57e9 },
  debug: { fpsWindow: 30, updateHz: 4, lowFps: 55 },
  // maxTexturesPerFloor 12: F3 shows 12 on Floor 2 with every image loaded: wood, flagstone, ouija map, the letters canvas, three card faces,
  // the entity label, the shared bump map and the models' own. The other floors show 6 to 7.
  perf: { maxDrawCalls: 80, maxTriangles: 150_000, maxTexturesPerFloor: 12, slowMountMs: 500 },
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
