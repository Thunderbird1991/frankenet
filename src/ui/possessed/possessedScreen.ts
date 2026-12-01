import { PossessedController } from '../../possessed/controller';
import type { Station } from '../../possessed/controller';
import type { InspectPort, PossessedUiPort, PossessedView } from '../../possessed/deps';
import { shareLink } from '../../possessed/deepLink';
import { POSSESSED_CONFIG } from '../../possessed/config';
import { coveringOriginText, UI_TEXT } from '../../possessed/strings';
import { ClayButton } from '../clayButton';
import { createBackdrop } from '../screens/backdrop';
import type { UiScreen } from '../screens/loadingScreen';
import type { ClipboardLike } from './copyButton';
import { ButtonScope, badge, clear, el } from './dom';
import { renderChart } from './iodaChart';
import { PROBE_REGIONS, renderLantern } from './lanternPath';
import { renderScroll } from './scrollPanel';
import { renderAltar } from './sealAltar';

export interface PossessedScreenOptions {
  readonly inspect: InspectPort;
  readonly onBack: () => void;
  /** The `?possessed=` value, or null for an empty input. */
  readonly initialQuery: string | null;
  readonly now?: () => number;
  readonly location?: { readonly origin: string; readonly pathname: string };
  readonly clipboard?: ClipboardLike | null;
}

const STATIONS: readonly Station[] = ['altar', 'chart', 'lantern', 'scroll'];

/**
 * The "IS YOUR NETWORK POSSESSED?" screen. It renders a PossessedView and calls controller methods.
 * It makes no network call. User text goes into the DOM only through textContent.
 */
export class PossessedScreen implements UiScreen, PossessedUiPort {
  readonly element: HTMLElement;
  private readonly doc: Document;
  private readonly controller: PossessedController;
  private readonly input: HTMLInputElement;
  private readonly errorLine: HTMLElement;
  private readonly doctorLine: HTMLElement;
  private readonly noticeLine: HTMLElement;
  private readonly addressesBox: HTMLElement;
  private readonly coveringBox: HTMLElement;
  private readonly live: HTMLElement;
  private readonly inspectBtn: ClayButton;
  private readonly backBtn: ClayButton;
  private readonly region: HTMLSelectElement;
  private readonly tabs = new Map<Station, HTMLButtonElement>();
  private readonly panels = new Map<Station, HTMLElement>();
  private readonly bodies = new Map<Station, HTMLElement>();
  private readonly scopes = new Map<Station, ButtonScope>();
  private readonly lastView = new Map<string, unknown>();
  private readonly removers: Array<() => void> = [];
  private lastAnnounce: string | null = null;
  private lastShareValue: string | null = null;
  private active: Station = 'altar';
  private view: PossessedView | null = null;
  private disposed = false;

  constructor(
    private readonly opts: PossessedScreenOptions,
    doc: Document = document,
  ) {
    this.doc = doc;
    this.controller = new PossessedController({
      now: opts.now ?? (() => Date.now()),
      inspect: opts.inspect,
      ui: this,
    });

    const el0 = doc.createElement('section');
    el0.className = 'fn-screen fn-possessed';
    el0.setAttribute('aria-label', UI_TEXT.title);

    const panel = el(doc, 'div', 'fn-poss-panel');
    panel.append(el(doc, 'h2', 'fn-panel-title', UI_TEXT.title));

    // Input plate
    const form = el(doc, 'div', 'fn-poss-form');
    const labelId = 'fn-poss-input-label';
    const label = el(doc, 'label', 'fn-poss-label-text', UI_TEXT.inputLabel);
    label.id = labelId;
    label.htmlFor = 'fn-poss-input';
    this.input = doc.createElement('input');
    this.input.id = 'fn-poss-input';
    this.input.type = 'text';
    this.input.className = 'fn-poss-input';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.setAttribute('autocapitalize', 'off');
    this.listen(this.input, 'keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') this.submit();
    });
    this.inspectBtn = new ClayButton({ label: UI_TEXT.inspect, onActivate: () => this.submit() }, doc);
    form.append(label, this.input, this.inspectBtn.element);

    this.errorLine = el(doc, 'p', 'fn-poss-error');
    this.errorLine.setAttribute('role', 'alert');
    this.doctorLine = el(doc, 'p', 'fn-poss-doctor');
    this.noticeLine = el(doc, 'p', 'fn-poss-notice');
    this.addressesBox = el(doc, 'div', 'fn-poss-addresses');
    this.coveringBox = el(doc, 'p', 'fn-poss-covering');
    this.coveringBox.hidden = true;

    // Tabs
    const tablist = el(doc, 'div', 'fn-poss-tabs');
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', UI_TEXT.title);
    const stage = el(doc, 'div', 'fn-poss-stage');
    for (const st of STATIONS) {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = 'fn-poss-tab';
      tab.id = `fn-poss-tab-${st}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', `fn-poss-panel-${st}`);
      tab.textContent = UI_TEXT.tabs[st];
      this.listen(tab, 'click', () => this.select(st, false));
      this.listen(tab, 'keydown', (e) => this.onTabKey(e as KeyboardEvent, st));
      tablist.append(tab);
      this.tabs.set(st, tab);

      const p = el(doc, 'div', 'fn-poss-tabpanel');
      p.id = `fn-poss-panel-${st}`;
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', tab.id);
      const body = el(doc, 'div', 'fn-poss-body');
      p.append(body);
      stage.append(p);
      this.panels.set(st, p);
      this.bodies.set(st, body);
      this.scopes.set(st, new ButtonScope(doc));
    }

    // The region picker lives outside the re-rendered body so it keeps focus when the view changes.
    this.region = doc.createElement('select');
    this.region.className = 'fn-poss-select';
    this.region.id = 'fn-poss-region';
    for (const r of PROBE_REGIONS) {
      const o = doc.createElement('option');
      o.value = r.code;
      o.textContent = `${r.code} ${r.name}`;
      this.region.append(o);
    }
    this.region.value = POSSESSED_CONFIG.lantern.defaultRegion;
    this.listen(this.region, 'change', () => this.controller.setProbeRegion(this.region.value));
    const regionLabel = el(doc, 'label', 'fn-poss-label-text', UI_TEXT.regionLabel);
    regionLabel.htmlFor = this.region.id;
    const regionRow = el(doc, 'div', 'fn-poss-region');
    regionRow.append(regionLabel, this.region);
    (this.panels.get('lantern') as HTMLElement).prepend(regionRow);

    this.backBtn = new ClayButton({ label: UI_TEXT.back, onActivate: opts.onBack }, doc);
    this.live = el(doc, 'div', 'fn-visually-hidden');
    this.live.setAttribute('aria-live', 'polite');

    panel.append(form, this.errorLine, this.doctorLine, this.noticeLine, this.coveringBox, this.addressesBox, tablist, stage, this.backBtn.element);
    el0.append(createBackdrop(doc, 'loading'), panel, this.live);
    this.element = el0;
    this.select('altar', true);
  }

  activate(): void {
    if (this.opts.initialQuery !== null) {
      this.input.value = this.opts.initialQuery;
      this.controller.inspect(this.opts.initialQuery);
    }
    this.input.focus();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.controller.dispose(); // aborts every pending request
    for (const r of this.removers) r();
    this.removers.length = 0;
    for (const s of this.scopes.values()) s.destroyAll();
    this.inspectBtn.destroy();
    this.backBtn.destroy();
    this.element.remove();
  }

  // PossessedUiPort. The controller calls render after every change.
  render(v: PossessedView): void {
    if (this.disposed) return;
    this.view = v;
    this.errorLine.textContent = v.input.error ?? '';
    this.doctorLine.textContent = v.doctor ?? '';
    this.doctorLine.hidden = v.doctor === null;
    this.noticeLine.textContent = v.notice ?? '';
    this.noticeLine.hidden = v.notice === null;
    this.renderAddresses(v);
    this.renderCovering(v);
    if (v.announce !== this.lastAnnounce) {
      this.lastAnnounce = v.announce;
      if (v.announce !== null) this.live.textContent = v.announce;
    }
    this.renderStation('altar', v.altar, (body, scope) =>
      renderAltar(body, v.altar, { doc: this.doc, scope, retry: () => this.controller.retry('altar') }),
    );
    this.renderStation('chart', v.chart, (body, scope) =>
      renderChart(body, v.chart, { doc: this.doc, scope, retry: () => this.controller.retry('chart') }),
    );
    this.renderStation('lantern', v.lantern, (body, scope) =>
      renderLantern(body, v.lantern, { doc: this.doc, scope, retry: () => this.controller.retry('lantern') }),
    );
    if (v.lantern.region !== this.region.value && this.doc.activeElement !== this.region) this.region.value = v.lantern.region;
    const link = this.shareLinkOf(v);
    this.renderStation(
      'scroll',
      v.scroll,
      (body, scope) =>
        renderScroll(body, v.scroll, {
          doc: this.doc,
          scope,
          retry: () => this.controller.retry('scroll'),
          clipboard: this.opts.clipboard === undefined ? defaultClipboard(this.doc) : this.opts.clipboard,
          announce: (t) => this.say(t),
          shareLink: link,
        }),
      link,
    );
  }

  // ---------------------------------------------------------------------------

  private submit(): void {
    this.controller.inspect(this.input.value);
  }

  private say(text: string): void {
    // Clearing first lets the same text be announced again.
    this.live.textContent = '';
    this.live.textContent = text;
  }

  private shareLinkOf(v: PossessedView): string | null {
    const loc = this.opts.location ?? (this.doc.defaultView ? this.doc.defaultView.location : null);
    if (v.target === null || loc === null) return null;
    return shareLink(v.target.shareValue, { origin: loc.origin, pathname: loc.pathname });
  }

  private renderStation(
    st: Station,
    key: unknown,
    draw: (body: HTMLElement, scope: ButtonScope) => void,
    extraKey: string | null = null,
  ): void {
    const same = this.lastView.get(st) === key && (st !== 'scroll' || this.lastShareValue === extraKey);
    if (same) return;
    this.lastView.set(st, key);
    if (st === 'scroll') this.lastShareValue = extraKey;
    const scope = this.scopes.get(st) as ButtonScope;
    scope.destroyAll();
    draw(this.bodies.get(st) as HTMLElement, scope);
  }

  private renderAddresses(v: PossessedView): void {
    if (this.lastView.get('addresses') === v.addresses) return;
    this.lastView.set('addresses', v.addresses);
    clear(this.addressesBox);
    this.addressesBox.hidden = v.addresses === null;
    if (v.addresses === null) return;
    this.addressesBox.append(el(this.doc, 'h3', 'fn-poss-h', UI_TEXT.addressesHeading));
    const list = el(this.doc, 'p', 'fn-poss-mono', v.addresses.list.length > 0 ? v.addresses.list.join(', ') : 'no data');
    this.addressesBox.append(list);
    if (v.addresses.list.length > 0) this.addressesBox.append(badge(this.doc, v.addresses.stamp));
  }

  private renderCovering(v: PossessedView): void {
    if (this.lastView.get('covering') === v.coveringOrigin) return;
    this.lastView.set('covering', v.coveringOrigin);
    clear(this.coveringBox);
    this.coveringBox.hidden = v.coveringOrigin === null;
    if (v.coveringOrigin === null) return;
    this.coveringBox.append(
      el(this.doc, 'span', 'fn-poss-mono', coveringOriginText(v.coveringOrigin.asn, v.coveringOrigin.prefix)),
      this.doc.createTextNode(' '),
      badge(this.doc, v.coveringOrigin.stamp),
    );
  }

  private select(st: Station, silent: boolean): void {
    this.active = st;
    for (const s of STATIONS) {
      const on = s === st;
      const tab = this.tabs.get(s) as HTMLButtonElement;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      (this.panels.get(s) as HTMLElement).hidden = !on;
    }
    if (!silent) (this.tabs.get(st) as HTMLButtonElement).focus();
  }

  private onTabKey(e: KeyboardEvent, st: Station): void {
    const i = STATIONS.indexOf(st);
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (i + 1) % STATIONS.length;
    else if (e.key === 'ArrowLeft') next = (i + STATIONS.length - 1) % STATIONS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = STATIONS.length - 1;
    if (next === null) return;
    e.preventDefault();
    this.select(STATIONS[next] as Station, false);
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void): void {
    target.addEventListener(type, fn);
    this.removers.push(() => target.removeEventListener(type, fn));
  }

  /** For tests: the currently selected station. */
  get activeStation(): Station {
    return this.active;
  }

  /** For tests: the last rendered view. */
  get lastRendered(): PossessedView | null {
    return this.view;
  }
}

function defaultClipboard(doc: Document): ClipboardLike | null {
  const nav = doc.defaultView?.navigator;
  return nav !== undefined && nav.clipboard !== undefined ? nav.clipboard : null;
}
