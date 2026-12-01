import type { SignalSeries } from '../../adapters';
import type { ChartView, SignalView } from '../../possessed/deps';
import { MESSAGES, UI_TEXT } from '../../possessed/strings';
import { badge, clear, el, failureBlock, statusLine } from './dom';
import type { StationContext } from './sealAltar';

const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 560;
const H = 140;
const PAD = 8;

function utc(epochSeconds: number): string {
  return `${new Date(epochSeconds * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** Breaks the line at every null. No interpolation, smoothing or fill. */
export function segments(values: readonly (number | null)[]): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (cur.length > 0) out.push(cur);
      cur = [];
    } else {
      cur.push(i);
    }
  });
  if (cur.length > 0) out.push(cur);
  return out;
}

/**
 * Runs of missing points as [firstIndex, lastIndex], in order. A run keeps its own indexes, so a gap at the start
 * or the end of the series is found too. Pure: the same breaks `segments` makes, seen from the other side.
 */
export function gaps(values: readonly (number | null)[]): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  let start = -1;
  values.forEach((v, i) => {
    if (v === null) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      out.push([start, i - 1]);
      start = -1;
    }
  });
  if (start >= 0) out.push([start, values.length - 1]);
  return out;
}

function chartSvg(doc: Document, s: SignalSeries, title: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('class', 'fn-poss-svg');
  svg.setAttribute('aria-label', `${title}, ${s.values.length} points from ${utc(s.from)} to ${utc(s.until)}`);
  const present = s.values.filter((v): v is number => v !== null);
  const min = Math.min(...present);
  const max = Math.max(...present);
  const span = max - min;
  const n = Math.max(1, s.values.length - 1);
  const x = (i: number): number => PAD + ((W - 2 * PAD) * i) / n;
  const y = (v: number): number => (span === 0 ? H / 2 : H - PAD - ((H - 2 * PAD) * (v - min)) / span);
  // Shade every run of missing points first, so the line is drawn on top. A gap is missing, not zero.
  for (const [a, b] of gaps(s.values)) {
    const left = Math.max(PAD, x(a - 0.5));
    const right = Math.min(W - PAD, x(b + 0.5));
    const band = doc.createElementNS(SVG_NS, 'rect');
    band.setAttribute('x', left.toFixed(1));
    band.setAttribute('y', String(PAD));
    band.setAttribute('width', Math.max(1, right - left).toFixed(1));
    band.setAttribute('height', String(H - 2 * PAD));
    band.setAttribute('class', 'fn-poss-gap');
    band.setAttribute('data-gap', `${a}-${b}`);
    svg.append(band);
  }
  for (const seg of segments(s.values)) {
    const first = seg[0] as number;
    if (seg.length === 1) {
      const dot = doc.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(x(first)));
      dot.setAttribute('cy', String(y(s.values[first] as number)));
      dot.setAttribute('r', '2');
      dot.setAttribute('class', 'fn-poss-dot');
      svg.append(dot);
      continue;
    }
    const line = doc.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('points', seg.map((i) => `${x(i).toFixed(1)},${y(s.values[i] as number).toFixed(1)}`).join(' '));
    line.setAttribute('class', 'fn-poss-line');
    line.setAttribute('fill', 'none');
    svg.append(line);
  }
  return svg;
}

function panel(doc: Document, title: string, v: SignalView | null): HTMLElement {
  const box = el(doc, 'section', 'fn-poss-signal');
  box.append(el(doc, 'h3', 'fn-poss-h', title));
  if (v === null || v.series === null) {
    box.append(el(doc, 'p', 'fn-poss-status', `${MESSAGES.iodaUnavailable}${v?.unavailable ? `: ${v.unavailable}` : ''}`));
    if (v?.stamp) box.append(badge(doc, v.stamp));
    return box;
  }
  const s = v.series;
  const present = s.values.filter((p): p is number => p !== null);
  const latest = present.length > 0 ? (present[present.length - 1] as number) : null;
  box.append(chartSvg(doc, s, title));
  if (present.length < s.values.length) box.append(el(doc, 'p', 'fn-poss-note', MESSAGES.iodaGap));
  const axis = el(doc, 'p', 'fn-poss-axis');
  axis.append(el(doc, 'span', undefined, utc(s.from)), el(doc, 'span', undefined, utc(s.until)));
  box.append(axis);
  box.append(
    el(
      doc,
      'p',
      'fn-poss-stats',
      `min ${Math.min(...present)}, max ${Math.max(...present)}, latest ${latest ?? MESSAGES.noData}, ${s.values.length} points (${s.values.length - present.length} missing)`,
    ),
  );
  box.append(badge(doc, v.stamp));
  return box;
}

export function renderChart(root: HTMLElement, v: ChartView, ctx: StationContext): void {
  const { doc } = ctx;
  clear(root);
  if (v.status === 'idle') return;
  if (v.status === 'loading') {
    root.append(statusLine(doc, `${UI_TEXT.loading}...`));
    return;
  }
  if (v.status === 'failed') {
    const retry = ctx.scope.make({ label: UI_TEXT.tryAgain, onActivate: ctx.retry });
    root.append(failureBlock(doc, v.message ?? MESSAGES.stationFailed, retry.element));
    return;
  }
  if (v.bgp === null && v.ping === null) {
    root.append(el(doc, 'p', 'fn-poss-status', v.message ?? MESSAGES.noData));
    return;
  }
  root.append(el(doc, 'p', 'fn-poss-note', `${MESSAGES.iodaNote} ${MESSAGES.iodaScale}`));
  root.append(panel(doc, 'BGP visibility (bgp)', v.bgp), panel(doc, 'Active probing (ping-slash24)', v.ping));
}
