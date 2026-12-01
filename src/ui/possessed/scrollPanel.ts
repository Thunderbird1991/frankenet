import type { RegistryEntry } from '../../possessed/scroll';
import type { ScrollView } from '../../possessed/deps';
import { MESSAGES, SCROLL_TEXT, UI_TEXT } from '../../possessed/strings';
import { COPY_ARIA } from './copyLabels';
import { createCopyButton } from './copyButton';
import type { ClipboardLike } from './copyButton';
import { badge, clear, el, statusLine } from './dom';
import type { StationContext } from './sealAltar';

export interface ScrollContext extends StationContext {
  readonly clipboard: ClipboardLike | null;
  readonly announce: (text: string) => void;
  /** `<origin><path>?possessed=<canonical value>`, or null with no target. */
  readonly shareLink: string | null;
}

function registryLine(doc: Document, r: RegistryEntry): HTMLElement {
  const p = el(doc, 'p', 'fn-poss-registry');
  p.append(el(doc, 'span', undefined, `Registry: ${r.text}`));
  if (r.portal !== null) p.append(el(doc, 'span', undefined, `. Create the ROA in ${r.portal}.`));
  p.append(badge(doc, r.stamp));
  if (r.portal !== null && r.note !== null) p.append(el(doc, 'span', 'fn-poss-note', ` ${r.note}`));
  return p;
}

export function renderScroll(root: HTMLElement, v: ScrollView, ctx: ScrollContext): void {
  const { doc } = ctx;
  clear(root);
  if (v.status === 'idle') return;
  if (v.content === null) {
    root.append(el(doc, 'p', 'fn-poss-status', v.message ?? MESSAGES.nothingToExorcise));
    return;
  }
  const { roa, rov } = v.content;

  // ROA block
  const roaBox = el(doc, 'section', 'fn-poss-block');
  roaBox.append(el(doc, 'h3', 'fn-poss-h', roa.heading), el(doc, 'p', undefined, roa.intro));
  if (roa.unprotected.length > 0) {
    roaBox.append(el(doc, 'h4', 'fn-poss-h4', SCROLL_TEXT.unprotectedHeading));
    const ul = el(doc, 'ul', 'fn-poss-rows');
    for (const u of roa.unprotected) {
      const li = el(doc, 'li', 'fn-poss-item');
      li.append(
        el(doc, 'span', 'fn-poss-prefix', u.prefix),
        el(doc, 'span', 'fn-poss-asn', u.origin),
        el(doc, 'span', undefined, `maxLength ${u.maxLength}`),
        badge(doc, u.stamp),
        registryLine(doc, u.registry),
      );
      ul.append(li);
    }
    roaBox.append(ul);
  }
  if (roa.cursed.length > 0) {
    roaBox.append(el(doc, 'h4', 'fn-poss-h4', SCROLL_TEXT.cursedHeading));
    const ul = el(doc, 'ul', 'fn-poss-rows');
    for (const c of roa.cursed) {
      const li = el(doc, 'li', 'fn-poss-item');
      li.append(
        el(doc, 'span', 'fn-poss-prefix', c.prefix),
        el(doc, 'span', 'fn-poss-asn', c.origin),
        el(doc, 'span', 'fn-poss-cause', c.causeText),
        badge(doc, c.stamp),
        registryLine(doc, c.registry),
      );
      ul.append(li);
    }
    roaBox.append(ul);
  }
  if (v.status === 'loading') roaBox.append(statusLine(doc, `${UI_TEXT.loading}...`));

  // ROV block
  const rovBox = el(doc, 'section', 'fn-poss-block');
  rovBox.append(el(doc, 'h3', 'fn-poss-h', rov.heading), el(doc, 'p', undefined, rov.intro));
  for (const t of rov.templates) {
    rovBox.append(el(doc, 'h4', 'fn-poss-h4', `${t.title}: ${t.label}`));
    const pre = el(doc, 'pre', 'fn-poss-pre', t.text);
    pre.tabIndex = 0;
    rovBox.append(
      pre,
      createCopyButton({
        doc,
        scope: ctx.scope,
        label: COPY_ARIA(t.title),
        text: t.text,
        source: pre,
        clipboard: ctx.clipboard,
        announce: ctx.announce,
      }).element,
    );
  }

  root.append(roaBox, rovBox);

  if (ctx.shareLink !== null) {
    const share = el(doc, 'section', 'fn-poss-block');
    share.append(el(doc, 'h3', 'fn-poss-h', SCROLL_TEXT.shareHeading));
    const code = el(doc, 'code', 'fn-poss-mono', ctx.shareLink);
    share.append(
      code,
      createCopyButton({
        doc,
        scope: ctx.scope,
        label: COPY_ARIA(SCROLL_TEXT.shareHeading),
        text: ctx.shareLink,
        source: code,
        clipboard: ctx.clipboard,
        announce: ctx.announce,
      }).element,
    );
    root.append(share);
  }
}
