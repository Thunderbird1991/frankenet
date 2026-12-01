// Doctor helpers for Floor 2. Pure. They only rephrase what the rules engine and the metrics returned.
import { formatAsnLabel } from '../../adapters/normalize/asn';
import type { ProvenanceBadge } from '../../adapters/types';
import type { RulesConfig } from './config';
import type { CardId, OutageCase } from './deps';
import type { Decision } from './rules';
import {
  CARD_NAME,
  FLOOR2_LINES,
  VERDICT_TEXT,
  fillLine,
  type Line,
} from './strings';

export type SignalName = 'BGP' | 'Active Probing' | 'Telescope';
export type Direction = 'still-up' | 'already-down';

export interface Contradiction {
  readonly signal: SignalName;
  /** Real percent of the signal's own baseline, capped at 100. */
  readonly pct: number;
  readonly direction: Direction;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** `AS812 (NAME)` for an ASN with a name, `AS812` without, the name or code for anything else. The ASN is never repeated. */
export function formatEntity(c: Pick<OutageCase, 'entityType' | 'entityCode' | 'entityName'>): string {
  if (c.entityType === 'asn') return formatAsnLabel(c.entityCode, c.entityName);
  return c.entityName ?? c.entityCode;
}

/** `2022-07-08 08:40 UTC`. */
export function formatStart(epochS: number): string {
  const d = new Date(epochS * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

const plural = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;

export function timeAgo(startS: number, nowS: number): string {
  const s = Math.max(0, nowS - startS);
  if (s < 3600) return `${plural(Math.max(1, Math.floor(s / 60)), 'minute')} ago`;
  if (s < 48 * 3600) return `${plural(Math.floor(s / 3600), 'hour')} ago`;
  return `${plural(Math.floor(s / 86_400), 'day')} ago`;
}

/** "3 hours ago" for live data, "on 2022-07-08" for a ghost (a relative time would be misleading). */
export function whenText(c: OutageCase, nowS: number): string {
  if (c.ghost !== null) return `on ${formatStart(c.eventStartS).slice(0, 10)}`;
  return timeAgo(c.eventStartS, nowS);
}

export function mapLabel(c: OutageCase): string {
  return `${formatEntity(c)}, ${formatStart(c.eventStartS)}`;
}

/** The HUD badge word and the text appended to a Doctor line that shows a percent. */
export function badgeWord(b: ProvenanceBadge): string {
  return b;
}

/** Every Doctor line that shows a percent also names its provenance badge (Requirement 7.3). */
export function withBadge(text: string, badge: ProvenanceBadge): string {
  return /percent|%/.test(text) ? `${text} [${badgeWord(badge)}]` : text;
}

function say(line: Line, values: Record<string, string | number | null | undefined>, badge: ProvenanceBadge): string | null {
  const t = fillLine(line, values);
  return t === null ? null : withBadge(t, badge);
}

export function planchetteLine(c: OutageCase, nowS: number): string | null {
  return say(FLOOR2_LINES.planchette, { entity: formatEntity(c), when: whenText(c, nowS) }, c.provenance.badge);
}

export function readingLine(c: OutageCase): string | null {
  const d = c.decision;
  if (d === null || d.bgp === null || d.probing === null) return null;
  return say(
    FLOOR2_LINES.reading,
    { bgpPct: d.bgp.pct, probePct: d.probing.pct, telescopePct: d.telescope?.pct ?? null },
    c.provenance.badge,
  );
}

export function hintLine(d: Decision): string {
  switch (d.verdict) {
    case 'power-cut':
      return FLOOR2_LINES.hintPowerCut.text;
    case 'broken-route':
      return FLOOR2_LINES.hintBrokenRoute.text;
    case 'firewall':
      return FLOOR2_LINES.hintFirewall.text;
    case 'inconclusive':
      return FLOOR2_LINES.hintInconclusive.text;
  }
}

export function correctLine(c: OutageCase, verdict: CardId): string | null {
  return say(
    FLOOR2_LINES.correct,
    { entity: formatEntity(c), cardName: CARD_NAME[verdict], verdictText: VERDICT_TEXT[verdict] },
    c.provenance.badge,
  );
}

export function facebookLessonLine(): string {
  return FLOOR2_LINES.facebookLesson.text;
}

/**
 * The first signal (order BGP, Active Probing, Telescope) whose real state differs from what the chosen card needs.
 * A missing signal cannot contradict anything. Returns null when nothing differs.
 */
export function contradiction(chosen: CardId, d: Decision, cfg: RulesConfig): Contradiction | null {
  const r = cfg.rules;
  // For each card: which state each signal must have. `down` means drop over the threshold, `up` means at or below it.
  const need: Record<CardId, ReadonlyArray<{ signal: SignalName; down: boolean; threshold: number }>> = {
    'power-cut': [
      { signal: 'BGP', down: true, threshold: r.powerBgpDrop },
      { signal: 'Active Probing', down: true, threshold: r.powerProbeDrop },
      { signal: 'Telescope', down: true, threshold: r.powerTelescopeDrop },
    ],
    'broken-route': [
      { signal: 'BGP', down: true, threshold: r.brokenBgpDrop },
      { signal: 'Active Probing', down: true, threshold: r.brokenProbeDrop },
      { signal: 'Telescope', down: false, threshold: r.brokenTelescopeDrop },
    ],
    firewall: [
      { signal: 'BGP', down: false, threshold: r.firewallBgpDrop },
      { signal: 'Active Probing', down: true, threshold: r.firewallProbeDrop },
    ],
  };
  const metrics = { BGP: d.bgp, 'Active Probing': d.probing, Telescope: d.telescope } as const;
  for (const n of need[chosen]) {
    const m = metrics[n.signal];
    if (m === null) continue;
    const isDown = m.drop > n.threshold;
    if (isDown === n.down) continue;
    return { signal: n.signal, pct: m.pct, direction: n.down ? 'still-up' : 'already-down' };
  }
  return null;
}

export function wrongCardLine(chosen: CardId, c: OutageCase, cfg: RulesConfig): string | null {
  const d = c.decision;
  if (d === null) return null;
  const x = contradiction(chosen, d, cfg);
  if (x === null) return say(FLOOR2_LINES.wrongGeneric, { wrongCard: CARD_NAME[chosen] }, c.provenance.badge);
  const line = x.direction === 'still-up' ? FLOOR2_LINES.wrongStillUp : FLOOR2_LINES.wrongAlreadyDown;
  return say(line, { signal: x.signal, value: x.pct, wrongCard: CARD_NAME[chosen] }, c.provenance.badge);
}
