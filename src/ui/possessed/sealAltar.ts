import type { AltarView, SealRow } from '../../possessed/deps';
import { CAUSE_NAMES, coverageText, MESSAGES, UI_TEXT } from '../../possessed/strings';
import { badge, clear, el, failureBlock, statusLine } from './dom';
import type { ButtonScope } from './dom';

export interface StationContext {
  readonly doc: Document;
  readonly scope: ButtonScope;
  readonly retry: () => void;
}

function rowItem(doc: Document, r: SealRow): HTMLElement {
  const li = el(doc, 'li', 'fn-poss-row');
  const asn = `AS${r.pair.asn}`;
  if (r.status !== 'checked' || r.label === undefined) {
    li.dataset['seal'] = 'unchecked';
    li.append(
      el(doc, 'span', 'fn-poss-prefix', r.pair.prefix),
      el(doc, 'span', 'fn-poss-asn', asn),
      el(doc, 'span', 'fn-poss-unchecked', `check failed: ${r.reason ?? MESSAGES.noData}`),
    );
    return li;
  }
  const seal = UI_TEXT.seal[r.label];
  li.dataset['seal'] = r.label.toLowerCase();
  const icon = el(doc, 'span', 'fn-poss-icon', seal.icon);
  icon.setAttribute('aria-hidden', 'true');
  li.append(
    icon,
    el(doc, 'span', 'fn-poss-label', seal.name),
    el(doc, 'span', 'fn-poss-state', `(${r.state ?? seal.state})`),
    el(doc, 'span', 'fn-poss-prefix', r.pair.prefix),
    el(doc, 'span', 'fn-poss-asn', asn),
  );
  if (r.label === 'Cursed') {
    const cause = r.cause ?? 'unspecified';
    // An unspecified cause shows exactly the sentence, with no "cause:" lead-in.
    li.append(el(doc, 'span', 'fn-poss-cause', cause === 'unspecified' ? CAUSE_NAMES.unspecified : `cause: ${CAUSE_NAMES[cause]}`));
  }
  li.append(badge(doc, r.stamp ?? null));
  return li;
}

export function renderAltar(root: HTMLElement, v: AltarView, ctx: StationContext): void {
  const { doc } = ctx;
  clear(root);
  if (v.status === 'idle') return;
  if (v.status === 'failed' && v.rows.length === 0) {
    const retry = ctx.scope.make({ label: UI_TEXT.tryAgain, onActivate: ctx.retry });
    root.append(failureBlock(doc, v.message ?? MESSAGES.stationFailed, retry.element));
    return;
  }
  if (v.status === 'loading' && v.rows.length === 0) {
    root.append(statusLine(doc, `${UI_TEXT.loading}...`));
    return;
  }

  const sum = v.summary;
  if (sum !== null) {
    const cov = el(doc, 'p', 'fn-poss-coverage');
    if (sum.coveragePercent !== null) {
      cov.append(el(doc, 'span', undefined, coverageText(sum.sealed, sum.checked, sum.coveragePercent)));
      cov.append(
        badge(
          doc,
          sum.badge !== null && sum.oldestCapturedAt !== null && sum.badgeSource !== null
            ? { badge: sum.badge, source: sum.badgeSource, capturedAt: sum.oldestCapturedAt }
            : null,
        ),
        el(doc, 'span', 'fn-poss-stamp', ' (weakest badge and oldest capture of the shown rows)'),
      );
    } else if (v.status !== 'loading') {
      cov.textContent = `${MESSAGES.noData}: 0 checked prefixes.`;
    }
    if (sum.unchecked > 0) cov.append(el(doc, 'span', 'fn-poss-unchecked', ` ${sum.unchecked} unchecked`));
    root.append(cov);
  }
  if (v.rows.length === 0) {
    root.append(el(doc, 'p', 'fn-poss-status', MESSAGES.nothingAnnounced));
    return;
  }
  const ul = el(doc, 'ul', 'fn-poss-rows');
  for (const r of v.rows) ul.append(rowItem(doc, r));
  root.append(ul);
  if (v.status === 'loading') root.append(statusLine(doc, `${UI_TEXT.loading}...`));
  if (v.status === 'failed' && v.message !== null) {
    const retry = ctx.scope.make({ label: UI_TEXT.tryAgain, onActivate: ctx.retry });
    root.append(failureBlock(doc, v.message, retry.element));
  }
}
