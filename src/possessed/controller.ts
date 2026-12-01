// The Possessed Mode state machine. No DOM, no network: every upstream call goes through InspectPort.
// Never throws to the caller. A rejected port call or a malformed result becomes a message for one station.

import { isGloballyRoutable, mapWithConcurrency, parseCidr } from '../adapters';
import type { AdapterError, SignalSeries, Telemetry, TelemetryResult } from '../adapters';
import { capAnnounced, checkedRow, uncheckedRow } from './announced';
import { POSSESSED_CONFIG } from './config';
import type {
  AltarView,
  AnnouncedSet,
  ChartView,
  LanternView,
  OriginPair,
  PossessedDeps,
  PossessedView,
  RegistryAnswer,
  ScrollView,
  SealRow,
  SignalView,
  Stamp,
} from './deps';
import { pickLanternPrefix } from './lantern';
import { routeInput } from './route';
import type { RoutePlan } from './route';
import { buildScroll } from './scroll';
import type { RegistryMap } from './scroll';
import { summarize } from './sealSummary';
import {
  cursedLine,
  fillLine,
  joinAsns,
  lanternLabel,
  MESSAGES,
  noTraceableAddressFor,
  showingNotice,
} from './strings';

export type Station = 'altar' | 'chart' | 'lantern' | 'scroll';

interface Session {
  readonly plan: RoutePlan;
  readonly master: AbortController;
  readonly stations: Partial<Record<Station, AbortController>>;
  /** The lowest origin ASN. The IODA chart is drawn for it. */
  origin: number | null;
  /** Prefix and ASN pairs to validate for a prefix, bare IP or domain input. Empty for an ASN input. */
  pairs: readonly OriginPair[];
  /** ASN input only. */
  announced: AnnouncedSet | null;
  announcedFailed: boolean;
  /** The several-origins notice, kept so a retry does not repeat the other notices. */
  originNotice: string | null;
  rows: readonly SealRow[];
}

const DAY_S = 86_400;

function stampOf<T>(t: Telemetry<T>): Stamp {
  const p = t.provenance;
  return { badge: p.badge, source: p.source, capturedAt: p.capturedAt };
}

function failure(message: string): TelemetryResult<never> {
  const error: AdapterError = { kind: 'unavailable', message };
  return { ok: false, error, attempts: [] };
}

function emptyView(text: string, region: string): PossessedView {
  return {
    input: { text, error: null },
    target: null,
    notice: null,
    addresses: null,
    coveringOrigin: null,
    altar: { status: 'idle', rows: [], summary: null, message: null },
    chart: { status: 'idle', bgp: null, ping: null, message: null },
    lantern: { status: 'idle', region, label: null, derived: false, measurement: null, stamp: null, message: null },
    scroll: { status: 'idle', content: null, message: null },
    doctor: null,
    announce: null,
  };
}

export class PossessedController {
  private readonly deps: PossessedDeps;
  private current: PossessedView;
  private session: Session | null = null;
  private region: string = POSSESSED_CONFIG.lantern.defaultRegion;
  private disposed = false;

  constructor(deps: PossessedDeps) {
    this.deps = deps;
    this.current = emptyView('', this.region);
  }

  get view(): PossessedView {
    return this.current;
  }

  /** Classify, route and run all four stations. Never throws. */
  inspect(rawInput: string): void {
    if (this.disposed) return;
    try {
      this.start(typeof rawInput === 'string' ? rawInput : '');
    } catch {
      this.set({ announce: MESSAGES.stationFailed });
    }
  }

  retry(station: Station): void {
    const s = this.session;
    if (this.disposed || s === null) return;
    try {
      if (station === 'altar') {
        if (s.origin === null) void this.safe(() => this.resolveAndRun(s));
        else void this.safe(() => this.runAltar(s));
      } else if (station === 'chart') {
        if (s.origin === null) void this.safe(() => this.resolveAndRun(s));
        else void this.safe(() => this.runChart(s));
      } else if (station === 'lantern') {
        void this.safe(() => this.runLantern(s));
      } else {
        void this.safe(() => this.runScroll(s, s.rows));
      }
    } catch {
      /* never throws */
    }
  }

  /** Aborts the pending traceroute and requests a new one. The other stations are not touched. */
  setProbeRegion(region: string): void {
    if (this.disposed || typeof region !== 'string' || !/^[A-Za-z]{2}$/.test(region)) return;
    this.region = region.toUpperCase();
    const s = this.session;
    this.set({ lantern: { ...this.current.lantern, region: this.region } });
    if (s === null) return;
    if (!this.lanternIsIndependent(s) && s.announced === null && !s.announcedFailed) return; // waits for the Announced_Set
    void this.safe(() => this.runLantern(s));
  }

  /** Aborts every pending request. No render happens after this. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.session?.master.abort();
    this.session = null;
    try {
      this.deps.ui.dispose();
    } catch {
      /* never throws */
    }
  }

  // ---------------------------------------------------------------------------

  private start(text: string): void {
    this.session?.master.abort();
    this.session = null;

    const decision = routeInput(text);
    if (decision.kind !== 'plan') {
      const msg = decision.kind === 'bad-input' ? MESSAGES.badInput : MESSAGES.specialUse;
      this.current = { ...emptyView(text, this.region), input: { text, error: msg }, announce: msg };
      this.render();
      return;
    }

    const plan = decision.plan;
    const s: Session = {
      plan,
      master: new AbortController(),
      stations: {},
      origin: null,
      pairs: [],
      announced: null,
      announcedFailed: false,
      originNotice: null,
      rows: [],
    };
    this.session = s;
    const kind = plan.target.kind === 'asn' ? 'asn' : plan.target.kind === 'domain' ? 'domain' : 'prefix';
    this.current = {
      ...emptyView(text, this.region),
      target: { display: plan.display, kind, shareValue: plan.display },
      altar: { status: 'loading', rows: [], summary: null, message: null },
      chart: { status: 'loading', bgp: null, ping: null, message: null },
      lantern: { ...emptyView(text, this.region).lantern, status: 'loading' },
    };
    this.render();
    if (this.lanternIsIndependent(s)) void this.safe(() => this.runLantern(s));
    void this.safe(() => this.resolveAndRun(s));
  }

  /** The traceroute target is the domain or the bare IP itself. */
  private lanternIsDirect(s: Session): boolean {
    return s.plan.path === 'domain-resolve' || s.plan.bareIp;
  }

  /** The traceroute does not wait for an origin or an Announced_Set: direct, or derived from the typed prefix. */
  private lanternIsIndependent(s: Session): boolean {
    return this.lanternIsDirect(s) || s.plan.path === 'prefix-validate';
  }

  private async safe(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch {
      /* never throws */
    }
  }

  private live(s: Session, signal?: AbortSignal): boolean {
    return !this.disposed && this.session === s && !s.master.signal.aborted && (signal === undefined || !signal.aborted);
  }

  /** A fresh AbortController for one station, linked to the session's master controller. */
  private begin(s: Session, station: Station): AbortSignal {
    s.stations[station]?.abort();
    const ctl = new AbortController();
    s.stations[station] = ctl;
    s.master.signal.addEventListener('abort', () => ctl.abort(), { once: true });
    return ctl.signal;
  }

  private async call<T>(fn: () => Promise<TelemetryResult<T>>): Promise<TelemetryResult<T>> {
    try {
      return await fn();
    } catch {
      return failure('unexpected error');
    }
  }

  private set(patch: Partial<PossessedView>): void {
    this.current = { ...this.current, ...patch };
    this.render();
  }

  private render(): void {
    if (this.disposed) return;
    try {
      this.deps.ui.render(this.current);
    } catch {
      /* a failing screen must not break the controller */
    }
  }

  // --- origin resolution -----------------------------------------------------

  private async findOrigins(
    s: Session,
  ): Promise<{
    asns: number[];
    pairs: OriginPair[];
    failed: string | null;
    covering?: { prefix: string; stamp: Stamp };
  }> {
    const { plan } = s;
    const port = this.deps.inspect;
    const signal = s.master.signal;
    const none = (failed: string | null): { asns: number[]; pairs: OriginPair[]; failed: string | null } => ({
      asns: [],
      pairs: [],
      failed,
    });
    // An ASN is the only input that lists announced prefixes. Its pairs come from the Announced_Set in runAltar.
    if (plan.target.kind === 'asn') return { asns: [plan.target.asn.asn], pairs: [], failed: null };

    if (plan.path === 'prefix-validate' || plan.path === 'ip-covering') {
      // A typed prefix: every origin ASN RIPEstat prefix-overview lists. A bare IP: the origin(s) of its covering prefix.
      const r = await this.call(() =>
        plan.path === 'prefix-validate' ? port.prefixOrigins(plan.canonical, signal) : port.originOf(plan.display, signal),
      );
      if (!this.live(s)) return none(null);
      if (!r.ok) return none(r.error.message);
      const asns = [...new Set(r.telemetry.value.asns)].sort((a, b) => a - b);
      const coveringRaw = r.telemetry.value.prefix;
      const covering = coveringRaw === null ? null : parseCidr(coveringRaw);
      const coveringPrefix = covering !== null && covering.ok ? covering.value.canonical : null;
      if (asns.length === 0) return none(null);
      // A typed prefix is validated as typed. A bare IP is validated as its covering announced prefix.
      const prefix = plan.path === 'prefix-validate' ? plan.canonical : coveringPrefix;
      if (prefix === null) return none('no covering prefix was reported for this address');
      const pairs = asns.map((asn) => ({ asn, prefix }));
      // The origin came from a covering announced prefix that differs from the typed value.
      if (coveringPrefix !== null && coveringPrefix !== plan.canonical) {
        return { asns, pairs, failed: null, covering: { prefix: coveringPrefix, stamp: stampOf(r.telemetry) } };
      }
      return { asns, pairs, failed: null };
    }

    const resolved = await this.call(() => port.resolveDomain(plan.canonical, signal));
    if (!this.live(s)) return none(null);
    if (!resolved.ok) return none(resolved.error.message);
    const addresses = resolved.telemetry.value.addresses.filter((a) => isGloballyRoutable(a));
    this.set({ addresses: { list: addresses, stamp: stampOf(resolved.telemetry) } });
    const found = await mapWithConcurrency(addresses, POSSESSED_CONFIG.announced.validateConcurrency, (a) =>
      this.call(() => port.originOf(a, signal)),
    );
    if (!this.live(s)) return none(null);
    // Each resolved IP follows the bare-IP rule: its covering announced prefix with its origin(s). No ASN expansion.
    const asns = new Set<number>();
    const pairs = new Map<string, OriginPair>();
    let anyOk = false;
    for (const f of found) {
      if (!f.ok) continue;
      anyOk = true;
      const covering = f.telemetry.value.prefix === null ? null : parseCidr(f.telemetry.value.prefix);
      for (const n of f.telemetry.value.asns) {
        asns.add(n);
        if (covering !== null && covering.ok) pairs.set(`${n}|${covering.value.canonical}`, { asn: n, prefix: covering.value.canonical });
      }
    }
    if (addresses.length > 0 && !anyOk) return none('origin lookup failed for every address');
    const ordered = [...pairs.values()].sort((a, b) => a.asn - b.asn || a.prefix.localeCompare(b.prefix));
    return { asns: [...asns].sort((a, b) => a - b), pairs: ordered, failed: null };
  }

  private async resolveAndRun(s: Session): Promise<void> {
    this.set({
      altar: { status: 'loading', rows: [], summary: null, message: null },
      chart: { status: 'loading', bgp: null, ping: null, message: null },
    });
    const { asns, pairs, failed, covering } = await this.findOrigins(s);
    if (!this.live(s)) return;

    if (asns.length === 0) {
      const message = failed !== null ? `${MESSAGES.stationFailed} ${failed}` : null;
      const none = failed === null;
      this.set({
        notice: none ? MESSAGES.noOrigin : null,
        altar: { status: failed !== null ? 'failed' : 'ready', rows: [], summary: null, message },
        chart: {
          status: failed !== null ? 'failed' : 'ready',
          bgp: null,
          ping: null,
          message: failed !== null ? message : MESSAGES.noData,
        },
        lantern: this.lanternIsIndependent(s)
          ? this.current.lantern
          : { ...this.current.lantern, status: 'ready', message: MESSAGES.noPrefixToTrace },
        scroll: { status: 'ready', content: null, message: MESSAGES.nothingToExorcise },
      });
      return;
    }

    const origin = asns[0] as number;
    s.origin = origin;
    s.pairs = pairs;
    s.originNotice =
      asns.length > 1 ? `${joinAsns(asns)}. Each origin is validated. The IODA chart shows AS${origin}.` : null;
    this.set({
      notice: s.originNotice,
      coveringOrigin: covering === undefined ? null : { asn: `AS${origin}`, prefix: covering.prefix, stamp: covering.stamp },
    });
    void this.safe(() => this.runChart(s));
    await this.runAltar(s);
  }

  // --- station 1 and the scroll ---------------------------------------------

  private async runAltar(s: Session): Promise<void> {
    const origin = s.origin;
    if (origin === null) return;
    const signal = this.begin(s, 'altar');
    const port = this.deps.inspect;
    s.announced = null;
    s.announcedFailed = false;
    this.set({ altar: { status: 'loading', rows: [], summary: null, message: null }, doctor: null });

    // Only an ASN input lists the ASN's announced prefixes (capped). Every other input validates the pairs
    // found by findOrigins and never calls announcedPrefixes.
    let pairsToCheck: readonly OriginPair[];
    if (s.plan.path === 'asn-direct') {
      const set = await this.call(() => port.announcedPrefixes(origin, signal));
      if (!this.live(s, signal)) return;
      if (!set.ok) {
        s.announcedFailed = true;
        this.set({ altar: { status: 'failed', rows: [], summary: null, message: `${MESSAGES.stationFailed} ${set.error.message}` } });
        void this.safe(() => this.runLantern(s));
        return;
      }
      const cap = POSSESSED_CONFIG.announced.cap;
      const capped = capAnnounced(set.telemetry.value.prefixes, cap);
      const total = Math.max(set.telemetry.value.totalAnnounced, capped.totalAnnounced);
      s.announced = { prefixes: capped.prefixes, totalAnnounced: total };
      const notices: string[] = [];
      if (s.originNotice !== null) notices.push(s.originNotice);
      if (total > cap) notices.push(showingNotice(cap, total));
      if (total === 0) notices.push(MESSAGES.nothingAnnounced);
      this.set({ notice: notices.length > 0 ? notices.join(' ') : null });
      void this.safe(() => this.runLantern(s));
      pairsToCheck = capped.prefixes.map((prefix) => ({ asn: origin, prefix }));
    } else {
      pairsToCheck = s.pairs;
      const notices: string[] = [];
      if (s.originNotice !== null) notices.push(s.originNotice);
      if (pairsToCheck.length === 0) notices.push(MESSAGES.nothingAnnounced);
      this.set({ notice: notices.length > 0 ? notices.join(' ') : null });
    }

    if (pairsToCheck.length === 0) {
      s.rows = [];
      this.set({
        altar: { status: 'ready', rows: [], summary: summarize([]), message: null },
        scroll: { status: 'ready', content: null, message: MESSAGES.nothingToExorcise },
      });
      return;
    }

    const results: (SealRow | undefined)[] = new Array<SealRow | undefined>(pairsToCheck.length).fill(undefined);
    const publish = (status: AltarView['status']): void => {
      const rows = results.filter((r): r is SealRow => r !== undefined);
      this.set({ altar: { status, rows, summary: summarize(rows), message: null } });
    };
    await mapWithConcurrency(pairsToCheck, POSSESSED_CONFIG.announced.validateConcurrency, async (pair, i) => {
      if (!this.live(s, signal)) return;
      const r = await this.call(() => port.validate(pair, signal));
      if (!this.live(s, signal)) return;
      results[i] = r.ok ? checkedRow(pair, r.telemetry.value, stampOf(r.telemetry)) : uncheckedRow(pair, r.error);
      publish('loading');
    });
    if (!this.live(s, signal)) return;

    const rows = results.filter((r): r is SealRow => r !== undefined);
    s.rows = rows;
    const sum = summarize(rows);
    const allFailed = sum.checked === 0;
    // The first Cursed row in row order, the same one that sets summary.firstCursedPrefix. Its own cause picks the line.
    const firstCursed = rows.find((r) => r.status === 'checked' && r.label === 'Cursed');
    const base =
      sum.verdict === 'none'
        ? null
        : sum.verdict === 'cursed'
          ? firstCursed === undefined
            ? null
            : cursedLine(firstCursed)
          : fillLine(sum.verdict, { asn: `AS${origin}`, pct: sum.unprotectedPercent });
    // The line covers the checked prefixes only. Say so when some could not be checked.
    const line =
      base !== null && sum.unchecked > 0
        ? `${base} ${MESSAGES.uncheckedSuffix.split('{n}').join(String(sum.unchecked))}`
        : base;
    this.set({
      altar: {
        status: allFailed ? 'failed' : 'ready',
        rows,
        summary: sum,
        message: allFailed ? `${MESSAGES.stationFailed} ${MESSAGES.noData}` : null,
      },
      doctor: line,
      announce: line,
    });
    await this.runScroll(s, rows);
  }

  private async runScroll(s: Session, rows: readonly SealRow[]): Promise<void> {
    const signal = this.begin(s, 'scroll');
    const first = buildScroll(rows, {});
    if (first === null) {
      this.set({ scroll: { status: 'ready', content: null, message: MESSAGES.nothingToExorcise } });
      return;
    }
    this.set({ scroll: { status: 'loading', content: first, message: null } });
    const wanted = [...new Set(rows.filter((r) => r.label === 'Cursed' || r.label === 'Unprotected').map((r) => r.pair.prefix))];
    const port = this.deps.inspect;
    const answers: Record<string, RegistryAnswer> = {};
    await mapWithConcurrency(wanted, POSSESSED_CONFIG.announced.validateConcurrency, async (prefix) => {
      const r = await this.call(() => port.registry(prefix, signal));
      answers[prefix] = r.ok
        ? { rir: r.telemetry.value.rir, stamp: stampOf(r.telemetry) }
        : { rir: null, stamp: null, failed: true };
    });
    if (!this.live(s, signal)) return;
    const map: RegistryMap = answers;
    const view: ScrollView = { status: 'ready', content: buildScroll(rows, map), message: null };
    this.set({ scroll: view });
  }

  // --- station 2 -------------------------------------------------------------

  private async runChart(s: Session): Promise<void> {
    const origin = s.origin;
    if (origin === null) return;
    const signal = this.begin(s, 'chart');
    this.set({ chart: { status: 'loading', bgp: null, ping: null, message: null } });
    const untilS = Math.floor(this.deps.now() / 1000);
    const fromS = untilS - POSSESSED_CONFIG.chart.days * DAY_S;
    let pair: Awaited<ReturnType<PossessedDeps['inspect']['signals']>>;
    try {
      pair = await this.deps.inspect.signals(origin, { fromS, untilS }, signal);
    } catch {
      if (!this.live(s, signal)) return;
      this.set({ chart: { status: 'failed', bgp: null, ping: null, message: `${MESSAGES.stationFailed} ${MESSAGES.noData}` } });
      return;
    }
    if (!this.live(s, signal)) return;
    const chart: ChartView = { status: 'ready', bgp: signalView(pair.bgp), ping: signalView(pair.ping), message: null };
    this.set({ chart });
  }

  // --- station 3 -------------------------------------------------------------

  private async runLantern(s: Session): Promise<void> {
    const signal = this.begin(s, 'lantern');
    const region = this.region;
    const base: LanternView = {
      status: 'loading',
      region,
      label: null,
      derived: false,
      measurement: null,
      stamp: null,
      message: null,
    };
    let address: string;
    let label: string;
    let derived = false;
    if (this.lanternIsDirect(s)) {
      address = s.plan.bareIp ? s.plan.display : s.plan.canonical;
      label = `traceroute to ${address}`;
    } else {
      let prefixes: readonly string[];
      if (s.plan.path === 'prefix-validate') {
        prefixes = [s.plan.canonical]; // the typed prefix itself, no Announced_Set
      } else {
        if (s.announced === null) {
          if (!s.announcedFailed) {
            this.set({ lantern: base });
            return; // waits for the Announced_Set (ASN input)
          }
          this.set({ lantern: { ...base, status: 'ready', message: MESSAGES.noPrefixToTrace } });
          return;
        }
        prefixes = s.announced.prefixes;
      }
      const pick = pickLanternPrefix(prefixes);
      if (pick.kind === 'no-announced-prefixes') {
        this.set({ lantern: { ...base, status: 'ready', message: MESSAGES.noPrefixToTrace } });
        return;
      }
      if (pick.kind === 'address-not-routable') {
        this.set({ lantern: { ...base, status: 'ready', message: noTraceableAddressFor(pick.prefix) } });
        return;
      }
      address = pick.target.address;
      label = lanternLabel(pick.target.address, pick.target.prefix);
      derived = true;
    }
    this.set({ lantern: { ...base, label, derived } });
    const r = await this.call(() => this.deps.inspect.traceroute(address, region, signal));
    if (!this.live(s, signal)) return;
    if (!r.ok) {
      this.set({ lantern: { ...base, status: 'failed', label, derived, message: `${MESSAGES.noData}: ${r.error.message}` } });
      return;
    }
    this.set({
      lantern: { ...base, status: 'ready', label, derived, measurement: r.telemetry.value, stamp: stampOf(r.telemetry) },
    });
  }
}

function signalView(r: TelemetryResult<SignalSeries[]>): SignalView {
  if (!r.ok) return { series: null, stamp: null, unavailable: r.error.message };
  const stamp = stampOf(r.telemetry);
  const series = r.telemetry.value.find((x) => x.values.some((v) => v !== null)) ?? null;
  if (series === null) {
    return { series: null, stamp, unavailable: r.telemetry.value.length === 0 ? 'no series returned' : 'only null values' };
  }
  return { series, stamp, unavailable: null };
}
