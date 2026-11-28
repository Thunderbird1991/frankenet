// Floor 2 event selection. Pure apart from the injected ports. Network access goes through those ports
// (src/adapters/). The verdict comes from rules.ts only.
//
// Order: first live Clear_Verdict (LIVE_STREAM or CACHED_SNAPSHOT), else the Rogers ghost if clear,
// else the Facebook lesson (unscored), else null (the controller then enters `unavailable`).
import type { OutageEvent, SignalSeries } from '../../adapters/ioda';
import type { ProvenanceBadge, TelemetryResult } from '../../adapters/types';
import type { MetricsConfig, RulesConfig } from './config';
import type { GhostPort, OutageCase, SignalsPort } from './deps';
import { computeSignalMetrics } from './metrics';
import { decideVerdict, type Decision } from './rules';

export type SelectionConfig = MetricsConfig &
  RulesConfig & {
    readonly window: {
      readonly baselineSeconds: number;
      readonly maxEventSeconds: number;
      readonly stepSeconds: number;
      readonly maxStepSeconds: number;
    };
    readonly selection: {
      readonly maxCandidates: number;
      readonly eventDays: number;
      readonly datasources: readonly string[];
    };
  };

export interface SelectionPorts {
  readonly signals: SignalsPort;
  readonly ghosts: GhostPort;
}

const DAY_S = 86_400;

/** Live_Event candidates: asn or country, a known datasource, started within `eventDays`. Best first, no duplicates. */
export function pickCandidates(events: readonly OutageEvent[], nowS: number, cfg: SelectionConfig): OutageEvent[] {
  const since = nowS - cfg.selection.eventDays * DAY_S;
  const wanted = events.filter(
    (e) =>
      (e.entityType === 'asn' || e.entityType === 'country') &&
      cfg.selection.datasources.includes(e.datasource) &&
      e.start >= since,
  );
  wanted.sort(
    (a, b) =>
      (b.score ?? Number.NEGATIVE_INFINITY) - (a.score ?? Number.NEGATIVE_INFINITY) ||
      b.start - a.start ||
      (a.entityCode < b.entityCode ? -1 : a.entityCode > b.entityCode ? 1 : 0),
  );
  const seen = new Set<string>();
  const out: OutageEvent[] = [];
  for (const e of wanted) {
    const key = `${e.entityType}/${e.entityCode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= cfg.selection.maxCandidates) break;
  }
  return out;
}

/** The shared window of the three series: 12 h before the event up to 24 h after, never past now. */
export function caseWindow(e: OutageEvent, nowS: number, cfg: SelectionConfig): { fromS: number; untilS: number; maxPoints: number } {
  const w = cfg.window;
  const fromS = e.start - w.baselineSeconds;
  const untilS = Math.min(e.start + Math.max(e.durationSeconds, 3600), e.start + w.maxEventSeconds, nowS);
  const maxPoints = Math.min(1000, Math.max(1, Math.round((untilS - fromS) / w.stepSeconds)));
  return { fromS, untilS, maxPoints };
}

/** Metrics of the three series, then the rules engine. A null series is a missing signal. */
export function scoreSeries(
  bgp: SignalSeries | null,
  probing: SignalSeries | null,
  telescope: SignalSeries | null,
  eventStartS: number,
  cfg: SelectionConfig,
): Decision {
  return decideVerdict(
    computeSignalMetrics(bgp, eventStartS, cfg),
    computeSignalMetrics(probing, eventStartS, cfg),
    computeSignalMetrics(telescope, eventStartS, cfg),
    cfg,
  );
}

const RANK: Readonly<Record<ProvenanceBadge, number>> = { LIVE_STREAM: 0, CACHED_SNAPSHOT: 1, HISTORICAL_GHOST: 2 };

/** The series of one entity from one result. A failed result, or one that fell back to a ghost, is a missing signal. */
function seriesOf(
  r: TelemetryResult<SignalSeries[]>,
  e: OutageEvent,
  datasource: SignalSeries['datasource'],
): { series: SignalSeries; badge: ProvenanceBadge; source: string; capturedAt: string } | null {
  if (!r.ok || r.telemetry.provenance.badge === 'HISTORICAL_GHOST') return null;
  const s = r.telemetry.value.find(
    (x) => x.datasource === datasource && x.entityType === e.entityType && String(x.entityCode) === e.entityCode,
  );
  if (!s) return null;
  const p = r.telemetry.provenance;
  return { series: s, badge: p.badge, source: p.source, capturedAt: p.capturedAt };
}

/** Scores one live candidate. Never throws. Returns null when no series came back at all. */
async function liveCandidate(
  ports: SelectionPorts,
  e: OutageEvent,
  nowS: number,
  cfg: SelectionConfig,
  signal: AbortSignal,
): Promise<OutageCase | null> {
  const trio = await ports.signals.trio(e, caseWindow(e, nowS, cfg), signal);
  const bgp = seriesOf(trio.bgp, e, 'bgp');
  const ping = seriesOf(trio.ping, e, 'ping-slash24');
  const tel = seriesOf(trio.telescope, e, 'merit-nt');
  const used = [bgp, ping, tel].filter((x): x is NonNullable<typeof x> => x !== null);
  if (used.length === 0) return null;

  const decision = scoreSeries(bgp?.series ?? null, ping?.series ?? null, tel?.series ?? null, e.start, cfg);
  // The weakest badge of the signals used: LIVE_STREAM only when all of them are live.
  const badge = used.reduce<ProvenanceBadge>((w, x) => (RANK[x.badge] > RANK[w] ? x.badge : w), 'LIVE_STREAM');
  const capturedAt = used.map((x) => x.capturedAt).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
  const first = used[0] as NonNullable<typeof bgp>;
  return {
    entityType: e.entityType,
    entityCode: e.entityCode,
    entityName: e.entityName,
    eventStartS: e.start,
    bgp: bgp?.series ?? null,
    probing: ping?.series ?? null,
    telescope: tel?.series ?? null,
    decision,
    provenance: { badge, source: first.source, capturedAt },
    ghost: null,
    unscoredLesson: false,
  };
}

async function firstClearLive(
  ports: SelectionPorts,
  nowS: number,
  cfg: SelectionConfig,
  live: AbortSignal,
): Promise<OutageCase | null> {
  const events = await ports.signals.events(live);
  if (!events.ok) return null;
  for (const e of pickCandidates(events.telemetry.value, nowS, cfg)) {
    if (live.aborted) return null;
    try {
      const c = await liveCandidate(ports, e, nowS, cfg, live);
      if (c !== null && c.decision !== null && c.decision.verdict !== 'inconclusive') return c;
    } catch {
      // A failing candidate is skipped. The next one is tried.
    }
  }
  return null;
}

async function safe<T>(p: Promise<T | null>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

/** Every ghost case carries the HISTORICAL_GHOST badge, whatever the port set. */
function asGhost(c: OutageCase, lesson: boolean): OutageCase {
  return { ...c, provenance: { ...c.provenance, badge: 'HISTORICAL_GHOST' }, unscoredLesson: lesson };
}

/**
 * Picks the case of the round. `live` limits the live attempt (the caller adds the timeout); `all` aborts everything
 * (unmount). A live timeout falls through to the ghosts. Returns null when nothing can be loaded.
 */
export async function chooseCase(
  ports: SelectionPorts,
  cfg: SelectionConfig,
  nowS: number,
  live: AbortSignal,
  all: AbortSignal,
): Promise<OutageCase | null> {
  const clear = await safe(firstClearLive(ports, nowS, cfg, live));
  if (clear !== null) return clear;
  if (all.aborted) return null;

  const rogers = await safe(ports.ghosts.load(all));
  if (rogers !== null && rogers.decision !== null && rogers.decision.verdict !== 'inconclusive') return asGhost(rogers, false);
  if (all.aborted) return null;

  const lesson = await safe(ports.ghosts.loadFacebookLesson(all));
  return lesson === null ? null : asGhost(lesson, true);
}
