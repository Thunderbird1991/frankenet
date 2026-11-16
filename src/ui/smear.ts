import { CONFIG } from '../engine/config';
import { hash32, mulberry32 } from '../engine/prng';
import { getStopMotionTime } from '../engine/stopMotion';
import { UI_CONFIG } from './config';

export type Phase = 'cover' | 'reveal';

export interface SmearFrame {
  /** Stop-motion step number. The wobble changes with it. */
  step: number;
  /** 0 at the start of a half, 1 at its end. Never decreases. */
  progress: number;
}

/** A point in percent of the viewport. */
export type Point = readonly [number, number];

export interface SmearGeometry {
  rows: number;
  wobblePercent: number;
  rimPercent: number;
  seed: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Stepped progress of one half (cover or reveal). `elapsedSeconds` is the time since the half
 * started. Steps advance 12 times a second, through `getStopMotionTime`.
 */
export function smearFrame(elapsedSeconds: number, halfSeconds: number): SmearFrame {
  if (!(elapsedSeconds > 0)) return { step: 0, progress: 0 };
  if (!(halfSeconds > 0) || elapsedSeconds >= halfSeconds) {
    return { step: Math.round(getStopMotionTime(elapsedSeconds) * CONFIG.stopMotion.fps), progress: 1 };
  }
  const stepped = getStopMotionTime(elapsedSeconds);
  return { step: Math.round(stepped * CONFIG.stopMotion.fps), progress: stepped / halfSeconds };
}

/** x of the wipe edge at row `i`, in percent. Wobble comes from the seeded generator, never Math.random. */
function edgeX(progress: number, step: number, i: number, g: SmearGeometry): number {
  const A = g.wobblePercent;
  const noise = mulberry32(hash32(g.seed, step, i))() * 2 - 1;
  return clamp(progress * (100 + 2 * A) - A + A * noise, 0, 100);
}

function polygon(progress: number, step: number, phase: Phase, g: SmearGeometry, shift: number): Point[] {
  const p = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  const pts: Point[] = [];
  const edge: Point[] = [];
  for (let i = 0; i <= g.rows; i++) {
    const y = (i * 100) / g.rows;
    const x = clamp(edgeX(p, step, i, g) + (phase === 'cover' ? shift : -shift), 0, 100);
    edge.push([x, y]);
  }
  // Cover: the clay lies left of the edge. Reveal: the clay lies right of the edge.
  const corner = phase === 'cover' ? 0 : 100;
  pts.push([corner, 0], ...edge, [corner, 100]);
  return pts;
}

/** The clay-covered region. Cover grows from the left, reveal shrinks toward the right. */
export function smearPolygon(
  progress: number,
  step: number,
  phase: Phase,
  cfg: SmearGeometry = UI_CONFIG.smear,
): Point[] {
  return polygon(progress, step, phase, cfg, 0);
}

/** The same region pushed outward by the rim width, drawn under the clay so an amber band shows. */
export function smearRimPolygon(
  progress: number,
  step: number,
  phase: Phase,
  cfg: SmearGeometry = UI_CONFIG.smear,
): Point[] {
  return polygon(progress, step, phase, cfg, cfg.rimPercent);
}

/** Fraction of the viewport covered by the polygon, 0 to 1 (shoelace formula). */
export function coveredArea(poly: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Point;
    const b = poly[(i + 1) % poly.length] as Point;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2 / 10_000;
}

/** CSS `clip-path` value for the polygon. */
export function toClipPath(poly: readonly Point[]): string {
  const r = (n: number): string => String(Math.round(n * 100) / 100);
  return `polygon(${poly.map(([x, y]) => `${r(x)}% ${r(y)}%`).join(', ')})`;
}
