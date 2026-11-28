// The Floor 2 rules engine. The only place a verdict is decided.
// Pure: no clock, no network, no language model, no randomness. It reads drops against each
// signal's own baseline, never absolute values. A verdict names a signal pattern, not a cause.
// Floor 2 makes no RIPEstat or Radar call, so there is no RFC 6811 Invalid-origin branch here.
//
// Signals needed: Power Cut and Broken Route need bgp, ping-slash24 and merit-nt.
// Firewall needs only bgp and ping-slash24 (a missing telescope does not block it).
import type { RulesConfig } from './config';
import type { MetricsProblem, SignalMetrics } from './metrics';

export type Verdict = 'power-cut' | 'broken-route' | 'firewall' | 'inconclusive';
export type Branch = 'power-cut' | 'broken-route' | 'firewall' | 'none';

export interface Decision {
  readonly verdict: Verdict;
  readonly branch: Branch;
  readonly bgp: SignalMetrics | null;
  readonly probing: SignalMetrics | null;
  /** Null when the telescope is missing. A Firewall verdict can still carry a null telescope. */
  readonly telescope: SignalMetrics | null;
  /** Why the verdict is inconclusive, else null. Names the problem of the first missing signal. */
  readonly reason: MetricsProblem | 'no-rule-matched' | null;
}

export function decideVerdict(
  bgpIn: SignalMetrics | MetricsProblem,
  probingIn: SignalMetrics | MetricsProblem,
  telescopeIn: SignalMetrics | MetricsProblem,
  cfg: RulesConfig,
): Decision {
  const bgp = typeof bgpIn === 'string' ? null : bgpIn;
  const probing = typeof probingIn === 'string' ? null : probingIn;
  const telescope = typeof telescopeIn === 'string' ? null : telescopeIn;

  // bgp and ping-slash24 are needed by every verdict.
  if (bgp === null || probing === null) {
    const reason = typeof bgpIn === 'string' ? bgpIn : (probingIn as MetricsProblem);
    return { verdict: 'inconclusive', branch: 'none', bgp, probing, telescope, reason };
  }

  const r = cfg.rules;
  const b = bgp.drop;
  const p = probing.drop;
  const make = (verdict: Verdict, branch: Branch): Decision => ({ verdict, branch, bgp, probing, telescope, reason: null });

  // Firewall: routes still announced, probes gone. No telescope needed.
  if (p > r.firewallProbeDrop && b <= r.firewallBgpDrop) return make('firewall', 'firewall');

  // Power Cut and Broken Route compare the telescope, so it must be present.
  if (telescope === null) {
    return { verdict: 'inconclusive', branch: 'none', bgp, probing, telescope, reason: telescopeIn as MetricsProblem };
  }
  const t = telescope.drop;
  if (b > r.powerBgpDrop && p > r.powerProbeDrop && t > r.powerTelescopeDrop) return make('power-cut', 'power-cut');
  if (b > r.brokenBgpDrop && p > r.brokenProbeDrop && t <= r.brokenTelescopeDrop) return make('broken-route', 'broken-route');
  return { verdict: 'inconclusive', branch: 'none', bgp, probing, telescope, reason: 'no-rule-matched' };
}
