import { findGhost, getOutageEvents, getOutageSignalTrio, listGhostEvents, parseSignals } from '../adapters';
import type { OutageEvent, SignalSeries } from '../adapters';
import type { ProvenanceBadge, TelemetryResult } from '../adapters';
import { FLOOR2_CONFIG } from '../floors/floor2/config';
import type { Floor2Deps, GhostPort, OutageCase, SignalsPort } from '../floors/floor2/deps';
import { scoreSeries } from '../floors/floor2/selection';
import { Floor2Ui } from './floor2/floor2Ui';
import type { GameHost } from './gameHost';
import type { AppSettings } from './settings';
import type { SubtitleLine } from './subtitles';

const ROGERS_ID = 'rogers-2022-07-08';
const FACEBOOK_ID = 'facebook-2021-10-04';
const ROGERS_ASN = '812';
const EVENT_LIMIT = 10;

/** What the App gives Floor 2. Everything is read lazily, because the overlay and the subtitle bar come and go. */
export interface Floor2DepsSources {
  doc: Document;
  host: () => GameHost;
  settings: () => Readonly<AppSettings>;
  overlay: () => HTMLElement | null;
  subtitles: () => { show(line: SubtitleLine): Promise<void>; clear(): void } | null;
  prefersReducedMotion: () => boolean;
  navigation: { returnToTitle(): void };
  now?: () => number;
  wallNow?: () => number;
}

const RANK: Readonly<Record<ProvenanceBadge, number>> = { LIVE_STREAM: 0, CACHED_SNAPSHOT: 1, HISTORICAL_GHOST: 2 };

/** Country and ASN events merged. Either list alone is enough; both failing is a failure. */
export function buildSignalsPort(): SignalsPort {
  return {
    async events(signal) {
      const [country, asn] = await Promise.all([
        getOutageEvents({ entityType: 'country', limit: EVENT_LIMIT }, { signal }),
        getOutageEvents({ entityType: 'asn', limit: EVENT_LIMIT }, { signal }),
      ]);
      const oks = [country, asn].filter((r): r is Extract<typeof r, { ok: true }> => r.ok);
      if (oks.length === 0) return country; // the failure, untouched
      const first = oks[0] as (typeof oks)[number];
      const merged: TelemetryResult<OutageEvent[]> = {
        ok: true,
        telemetry: {
          value: oks.flatMap((r) => r.telemetry.value),
          provenance: {
            ...first.telemetry.provenance,
            badge: oks.reduce<ProvenanceBadge>(
              (w, r) => (RANK[r.telemetry.provenance.badge] > RANK[w] ? r.telemetry.provenance.badge : w),
              'LIVE_STREAM',
            ),
          },
        },
        attempts: oks.flatMap((r) => r.attempts),
      };
      return merged;
    },
    trio(e, win, signal) {
      return getOutageSignalTrio(
        { entityType: e.entityType === 'asn' ? 'asn' : 'country', entityCode: e.entityCode, maxPoints: win.maxPoints },
        { fromSeconds: win.fromS, untilSeconds: win.untilS, signal },
      );
    },
  };
}

function pick(raw: unknown, datasource: SignalSeries['datasource'], code: string): SignalSeries | null {
  const r = parseSignals(raw);
  if (!r.ok) return null;
  return r.value.find((s) => s.datasource === datasource && String(s.entityCode) === code) ?? null;
}

/** Rogers (scored by the rules engine) and the Facebook lesson (RIPEstat data, unscored). Both read bundled ghost files. */
export function buildGhostPort(): GhostPort {
  return {
    async load(signal) {
      if (signal.aborted) return null;
      const manifest = (await listGhostEvents()).find((m) => m.id === ROGERS_ID);
      if (!manifest) return null;
      const name = (ds: string): string => `ghost-${ROGERS_ID}-ioda-signals-asn-${ROGERS_ASN}-${ds}`;
      const [bgpSnap, pingSnap, telSnap] = await Promise.all([
        findGhost(ROGERS_ID, name('bgp')),
        findGhost(ROGERS_ID, name('ping-slash24')),
        findGhost(ROGERS_ID, name('merit-nt')),
      ]);
      // bgp and ping-slash24 are needed by every verdict. The telescope is optional (Firewall needs only those two).
      if (!bgpSnap || !pingSnap) return null;
      const bgp = pick(bgpSnap.raw, 'bgp', ROGERS_ASN);
      const probing = pick(pingSnap.raw, 'ping-slash24', ROGERS_ASN);
      const telescope = telSnap ? pick(telSnap.raw, 'merit-nt', ROGERS_ASN) : null;
      if (!bgp || !probing) return null;
      const startS = Math.floor(Date.parse(manifest.occurredAt) / 1000);
      const used = [bgpSnap, pingSnap, ...(telescope && telSnap ? [telSnap] : [])];
      const capturedAt = used.map((s) => s.capturedAt).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
      const c: OutageCase = {
        entityType: 'asn',
        entityCode: ROGERS_ASN,
        entityName: bgp.entityName,
        eventStartS: startS,
        bgp,
        probing,
        telescope,
        decision: scoreSeries(bgp, probing, telescope, startS, FLOOR2_CONFIG),
        provenance: { badge: 'HISTORICAL_GHOST', source: bgpSnap.source, capturedAt },
        ghost: { id: manifest.id, title: manifest.title, occurredAt: manifest.occurredAt },
        unscoredLesson: false,
      };
      return c;
    },
    async loadFacebookLesson(signal) {
      if (signal.aborted) return null;
      const manifest = (await listGhostEvents()).find((m) => m.id === FACEBOOK_ID);
      if (!manifest) return null;
      const snap = await findGhost(FACEBOOK_ID, `ghost-${FACEBOOK_ID}-routing-history-AS32934`);
      if (!snap) return null;
      return {
        entityType: 'asn',
        entityCode: '32934',
        entityName: 'Facebook',
        eventStartS: Math.floor(Date.parse(manifest.occurredAt) / 1000),
        bgp: null,
        probing: null,
        telescope: null,
        decision: null,
        provenance: { badge: 'HISTORICAL_GHOST', source: snap.source, capturedAt: snap.capturedAt },
        ghost: { id: manifest.id, title: manifest.title, occurredAt: manifest.occurredAt },
        unscoredLesson: true,
      };
    },
  };
}

/** Builds the ports of Floor 2. */
export function buildFloor2Deps(s: Floor2DepsSources): Floor2Deps {
  const controller = (): NonNullable<GameHost['engine']>['controller'] => s.host().engine?.controller ?? null;
  return {
    now: s.now ?? ((): number => performance.now()),
    wallNow: s.wallNow ?? ((): number => Date.now()),
    signals: buildSignalsPort(),
    ghosts: buildGhostPort(),
    subtitles: {
      show: (line) => s.subtitles()?.show(line) ?? Promise.resolve(),
      clear: () => s.subtitles()?.clear(),
    },
    reducedMotion: () => s.settings().reduceFlashing || s.prefersReducedMotion(),
    judgeTour: () => s.host().judgeTour,
    ui: new Floor2Ui(s.overlay, s.doc),
    engine: {
      suspendInput: () => {
        const c = controller();
        c?.setEnabled(false);
        c?.unlock();
      },
      resumeInput: () => controller()?.setEnabled(true),
    },
    navigation: s.navigation,
  };
}
