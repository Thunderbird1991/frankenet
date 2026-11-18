import { hash32x3 } from '../../engine/prng';
import { PALETTE } from '../../engine/palette';
import { FINALE_CONFIG } from './config';

/** calm: gentle trace. wild: possessed, red and jittery. spread: the exorcism calming down. */
export type TraceMode = 'calm' | 'wild' | 'spread';

const BG_R = (PALETTE.bruisedPurple >> 16) & 0xff;
const BG_G = (PALETTE.bruisedPurple >> 8) & 0xff;
const BG_B = PALETTE.bruisedPurple & 0xff;
// Darker charcoal-purple for the background so the trace reads.
const DARK = 0.45;

const AMBER = PALETTE.amberCandle;
const RED = PALETTE.cursedRed;

/** Columns a real Pulse spike travels per stop-motion tick. */
const SPIKE_SPEED = 4;
/** Noise amplitude as a fraction of the height. */
const NOISE_FRACTION: Readonly<Record<TraceMode, number>> = { calm: 0.04, spread: 0.12, wild: 0.3 };
/** Height of a real Pulse spike as a fraction of the height. */
const SPIKE_FRACTION = 0.3;

/**
 * Writes one RGBA frame of the CRT trace into `out`. Pure and allocation free: same arguments
 * give identical bytes. Noise comes from `hash32x3(seed, tick, x)`. The last
 * `trace.recentPulses` entries of `pulseTicks[0 .. pulseCount)` (stop-motion tick indices,
 * oldest first) make real spikes that scroll left. Writes stay inside both the buffer and w*h*4.
 */
export function renderTrace(
  out: Uint8Array,
  w: number,
  h: number,
  tick: number,
  mode: TraceMode,
  pulseTicks: ArrayLike<number>,
  pulseCount: number,
): void {
  if (!(w >= 1) || !(h >= 1) || !Number.isFinite(w) || !Number.isFinite(h)) return;
  const width = Math.floor(w);
  const height = Math.floor(h);
  const limit = Math.min(out.length, width * height * 4);

  // Background, with faint scanlines on every other row.
  for (let y = 0; y < height; y++) {
    const k = (y & 1) === 0 ? DARK : DARK * 0.8;
    const r = Math.floor(BG_R * k);
    const g = Math.floor(BG_G * k);
    const b = Math.floor(BG_B * k);
    let i = y * width * 4;
    for (let x = 0; x < width; x++, i += 4) {
      if (i + 3 >= limit) break;
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    }
  }

  const colour = mode === 'wild' ? RED : AMBER;
  const cr = (colour >> 16) & 0xff;
  const cg = (colour >> 8) & 0xff;
  const cb = colour & 0xff;
  const mid = (height - 1) / 2;
  const noiseAmp = height * NOISE_FRACTION[mode];
  const spikeAmp = height * SPIKE_FRACTION;
  const seed = FINALE_CONFIG.trace.seed;
  const count = Math.max(0, Math.min(Math.floor(pulseCount), pulseTicks.length));
  const first = Math.max(0, count - FINALE_CONFIG.trace.recentPulses);
  const t = Math.floor(tick);

  let prevY = Math.round(mid);
  for (let x = 0; x < width; x++) {
    // Noise in [-1, 1).
    const n = hash32x3(seed, t, x) / 2147483648 - 1;
    let offset = n * noiseAmp;
    for (let p = first; p < count; p++) {
      const age = t - (pulseTicks[p] as number);
      if (!(age >= 0)) continue;
      const spikeX = width - 1 - age * SPIKE_SPEED;
      const d = Math.abs(x - spikeX);
      if (d < 3) offset -= spikeAmp * (1 - d / 3);
    }
    let y = Math.round(mid + offset);
    if (y < 0) y = 0;
    else if (y > height - 1) y = height - 1;

    // Join this column to the previous one so spikes show as lines.
    const lo = x === 0 ? y : Math.min(y, prevY);
    const hi = x === 0 ? y : Math.max(y, prevY);
    for (let yy = lo; yy <= hi; yy++) {
      const i = (yy * width + x) * 4;
      if (i + 3 >= limit) continue;
      out[i] = cr;
      out[i + 1] = cg;
      out[i + 2] = cb;
      out[i + 3] = 255;
    }
    prevY = y;
  }
}
