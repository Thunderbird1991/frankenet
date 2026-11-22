import type { TraceHop } from '../../adapters/globalping';
import { resolvedAsns } from './corridorModel';

/** The Doctor's lines of Floor 1. Each line carries its real technical reason. */
export interface Floor1DoctorLine {
  readonly id: string;
  readonly template: string;
  /** Shown when a `{token}` of the template is missing. It may use the tokens that remain. */
  readonly fallback?: string;
}

export const FLOOR1_LINES = {
  arrival: {
    id: 'arrival',
    template: 'Your packet is lost. {corridorCount} roads lead to {target}. Each one is a real route, measured {secondsAgo} seconds ago.',
  },
  /** Singular variant: "One roads lead to" is ungrammatical. */
  arrivalOne: {
    id: 'arrivalOne',
    template: 'Your packet is lost. One road leads to {target}. It is a real route, measured {secondsAgo} seconds ago.',
  },
  strobe: {
    id: 'strobe',
    template: '{rtt} milliseconds at hop {hop}. Congestion, or simply a long way to travel. Light does take its time.',
  },
  dark: {
    id: 'dark',
    template: "Silent. Don't fear it. Many routers refuse to answer a traceroute while still forwarding traffic perfectly well.",
  },
  lower: {
    id: 'lower',
    template: 'Lower than the hop before it? Routers forward packets in fast hardware, but answering a traceroute is a low-priority chore for their CPU. A slow reply is not always a slow road.',
  },
  full: {
    id: 'full',
    template: 'The swiftest road. {finalRtt} ms to {target}, through {asnPath}.',
    fallback: 'The swiftest road. {finalRtt} ms to {target}.',
  },
  pass: {
    id: 'pass',
    template: 'You arrived, but {fastestProbe} got there in {fastestRtt} ms. Same target, different road. That is routing.',
  },
  silentDestination: {
    id: 'silentDestination',
    template:
      'The destination stayed silent, so no road can be judged. A silent last hop is a router that does not answer the probe, not proof of a broken road.',
  },
} as const satisfies Record<string, Floor1DoctorLine>;

export type Floor1TokenValue = string | number | null | undefined;

function usable(v: Floor1TokenValue): v is string | number {
  if (v === null || v === undefined) return false;
  return typeof v === 'number' ? Number.isFinite(v) : v.trim() !== '';
}

/** Substitutes `{token}`s. Returns null when any token is missing or the result still holds a brace. */
function substitute(template: string, tokens: Readonly<Record<string, Floor1TokenValue>>): string | null {
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const v = tokens[name];
    if (!usable(v)) {
      missing = true;
      return '';
    }
    return String(v);
  });
  return missing || text.trim() === '' || /[{}]/.test(text) ? null : text;
}

/**
 * Token_Guard. The filled template, else the filled fallback variant, else null (the line is not shown and not
 * announced). Never returns an empty string or a literal `{token}`.
 */
export function fillLine(line: Floor1DoctorLine, tokens: Readonly<Record<string, Floor1TokenValue>> = {}): string | null {
  const text = substitute(line.template, tokens);
  if (text !== null) return text;
  return line.fallback === undefined ? null : substitute(line.fallback, tokens);
}

/** Resolved hop ASNs in hop order, consecutive repeats removed, `AS13335 then AS174`. Null when there are none. */
export function asnPath(hops: readonly TraceHop[]): string | null {
  const out: number[] = [];
  for (const hop of hops) {
    for (const n of resolvedAsns(hop)) {
      if (out[out.length - 1] !== n) out.push(n);
    }
  }
  return out.length === 0 ? null : out.map((n) => `AS${n}`).join(' then ');
}

/** The arrival line: the singular variant for one corridor, the plural line otherwise. */
export function arrivalLine(corridorCount: number): Floor1DoctorLine {
  return corridorCount === 1 ? FLOOR1_LINES.arrivalOne : FLOOR1_LINES.arrival;
}

const COUNT_WORDS: Readonly<Record<number, string>> = { 1: 'One', 2: 'Two', 3: 'Three' };

/** "Three", "Two" or "One". Null for any other count. */
export function corridorCountWord(n: number): string | null {
  return COUNT_WORDS[n] ?? null;
}
