import type { TraceHop } from '../../adapters';
import { nameMentionsAsn } from '../../adapters/normalize/asn';
import type { LanternView } from '../../possessed/deps';
import { MESSAGES, UI_TEXT } from '../../possessed/strings';
import { badge, clear, el, failureBlock, statusLine } from './dom';
import type { StationContext } from './sealAltar';

/** Probe regions offered in the picker (Globalping country codes). The default is SG. */
export const PROBE_REGIONS: readonly { readonly code: string; readonly name: string }[] = [
  { code: 'SG', name: 'Singapore' },
  { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'DE', name: 'Germany' },
  { code: 'JP', name: 'Japan' },
  { code: 'AU', name: 'Australia' },
  { code: 'BR', name: 'Brazil' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'IN', name: 'India' },
];

function hopRow(doc: Document, h: TraceHop): HTMLElement {
  const tr = el(doc, 'tr');
  const answered = !h.timedOut && h.address !== null;
  const rtt = h.rttAvgMs !== null ? `${Math.round(h.rttAvgMs * 10) / 10} ms` : '*';
  tr.append(
    el(doc, 'td', undefined, String(h.index)),
    el(doc, 'td', 'fn-poss-mono', answered ? (h.address as string) : '*'),
    el(doc, 'td', undefined, answered ? rtt : '*'),
    el(doc, 'td', undefined, h.asn !== null ? `AS${h.asn}` : answered ? MESSAGES.noData : '*'),
  );
  return tr;
}

export function renderLantern(root: HTMLElement, v: LanternView, ctx: StationContext): void {
  const { doc } = ctx;
  clear(root);
  if (v.status === 'idle') return;
  if (v.label !== null) root.append(el(doc, 'p', 'fn-poss-note', v.label));
  if (v.derived) root.append(el(doc, 'p', 'fn-poss-note', MESSAGES.oneAddress));
  if (v.status === 'loading') {
    root.append(statusLine(doc, `${UI_TEXT.loading}...`));
    return;
  }
  if (v.status === 'failed') {
    const retry = ctx.scope.make({ label: UI_TEXT.tryAgain, onActivate: ctx.retry });
    root.append(failureBlock(doc, v.message ?? MESSAGES.noData, retry.element));
    return;
  }
  if (v.measurement === null) {
    root.append(el(doc, 'p', 'fn-poss-status', v.message ?? MESSAGES.noData));
    return;
  }
  const probe = v.measurement.results[0];
  if (probe === undefined || probe.hops.length === 0) {
    root.append(el(doc, 'p', 'fn-poss-status', MESSAGES.noData));
    if (v.stamp) root.append(badge(doc, v.stamp));
    return;
  }
  root.append(
    el(
      doc,
      'p',
      'fn-poss-note',
      `Probe region ${v.region}: ${probe.probe.city !== '' ? `${probe.probe.city}, ` : ''}${probe.probe.country}, ${nameMentionsAsn(probe.probe.network, probe.probe.asn) ? probe.probe.network : `AS${probe.probe.asn} ${probe.probe.network}`}`,
    ),
  );
  const table = el(doc, 'table', 'fn-poss-hops');
  const head = el(doc, 'tr');
  for (const h of ['Hop', 'Address', 'RTT', 'ASN']) head.append(el(doc, 'th', undefined, h));
  const thead = el(doc, 'thead');
  thead.append(head);
  const tbody = el(doc, 'tbody');
  for (const h of probe.hops) tbody.append(hopRow(doc, h));
  table.append(thead, tbody);
  root.append(table, badge(doc, v.stamp));
}
