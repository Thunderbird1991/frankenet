// The Floor 2 rules engine. The only place a verdict is decided.
// Pure: no clock, no network, no language model, no randomness. It reads drops against each
// signal's own baseline, never absolute values. A verdict names a signal pattern, not a cause.
// The RFC 6811 Invalid-origin branch of Doctor rule 3 is not evaluated on Floor 2:
// this floor makes no RIPEstat or Radar call.
import type { RulesConfig } from './config';
import type { MetricsProblem, SignalMetrics } from './metrics';

export type Verdict = 'power-cut' | 'firewall' | 'broken-route' | 'inconclusive';
export type Branch = 'both-down' | 'routes-up-hosts-down' | 'routes-down-hosts-up' | 'routes-gone' | 'none';

export interface Decision {
  readonly verdict: Verdict;
  readonly branch: Branch;
  readonly bgp: SignalMetrics | null;
  readonly probing: SignalMetrics | null;
  /** Why the verdict is inconclusive, else null. */
  readonly reason: MetricsProblem | 'no-rule-matched' | null;
}

export function decideVerdict(
  bgpIn: SignalMetrics | MetricsProblem,
  probingIn: SignalMetrics | MetricsProblem,
  cfg: RulesConfig,
): Decision {
  const bgp = typeof bgpIn === 'string' ? null : bgpIn;
  const probing = typeof probingIn === 'string' ? null : probingIn;
  if (bgp === null || probing === null) {
    const reason = typeof bgpIn === 'string' ? bgpIn : (probingIn as MetricsProblem);
    return { verdict: 'inconclusive', branch: 'none', bgp, probing, reason };
  }

  const r = cfg.rules;
  const b = bgp.drop;
  const p = probing.drop;
  const make = (verdict: Verdict, branch: Branch): Decision => ({ verdict, branch, bgp, probing, reason: null });

  if (p > r.powerProbeDrop && b > r.powerBgpDrop && b < r.goneBgpDrop) return make('power-cut', 'both-down');
  if (p > r.firewallProbeDrop && b < r.firewallBgpDrop) return make('firewall', 'routes-up-hosts-down');
  if (b > r.brokenBgpDrop && p < r.brokenProbeDrop) return make('broken-route', 'routes-down-hosts-up');
  if (b >= r.goneBgpDrop && p > r.powerProbeDrop) return make('broken-route', 'routes-gone');
  return { verdict: 'inconclusive', branch: 'none', bgp, probing, reason: 'no-rule-matched' };
}
