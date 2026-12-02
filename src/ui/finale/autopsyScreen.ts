import type { AutopsyReport } from '../../floors/finale/autopsy';
import { FINALE_TEXT } from '../../floors/finale/strings';
import { ClayButton } from '../clayButton';
import { installTrap } from './focusTrap';
import { createModeMark, releasePointer } from './modeMark';

export interface AutopsyHandlers {
  onCheckNetwork(): void;
  onTitle(): void;
}

/**
 * The Autopsy: a clay clipboard with the time, the Mistakes of each floor, the rank, the possession note and
 * the table of real data used tonight (one row per ledger entry). Exactly two Plate_Buttons: CHECK YOUR OWN
 * NETWORK and TITLE. There is no share button. Focus goes to CHECK YOUR OWN NETWORK as soon as it is shown.
 */
export class AutopsyScreen {
  readonly element: HTMLDivElement;
  readonly buttons: readonly ClayButton[];
  private readonly untrap: () => void;

  constructor(
    parent: HTMLElement,
    private readonly doc: Document,
    report: AutopsyReport,
    handlers: AutopsyHandlers,
  ) {
    const root = doc.createElement('div');
    root.className = 'fn-finale-layer fn-finale-autopsy-layer';

    const board = doc.createElement('section');
    board.className = 'fn-finale-autopsy';
    board.setAttribute('role', 'dialog');
    board.setAttribute('aria-modal', 'true');
    board.setAttribute('aria-labelledby', 'fn-finale-autopsy-title');

    // The clipboard picture is the board's background. The sheet is laid over its paper, on a dark scrim.
    // The text scrolls inside the sheet and the two buttons stay under it.
    const sheet = doc.createElement('div');
    sheet.className = 'fn-finale-autopsy-sheet';
    const scroll = doc.createElement('div');
    scroll.className = 'fn-finale-autopsy-scroll';

    const h = doc.createElement('h2');
    h.id = 'fn-finale-autopsy-title';
    h.className = 'fn-finale-autopsy-title fn-finale-display';
    h.textContent = FINALE_TEXT.autopsy.heading;
    scroll.appendChild(h);

    scroll.appendChild(this.summary(report));
    scroll.appendChild(this.mistakes(report));
    if (report.possessionNote !== null) {
      const note = doc.createElement('p');
      note.className = 'fn-finale-possession-note';
      note.textContent = report.possessionNote;
      scroll.appendChild(note);
    }
    scroll.appendChild(this.data(report));

    const actions = doc.createElement('div');
    actions.className = 'fn-finale-actions';
    const check = new ClayButton(
      { label: FINALE_TEXT.autopsy.checkNetwork, onActivate: () => handlers.onCheckNetwork() },
      doc,
    );
    const title = new ClayButton({ label: FINALE_TEXT.autopsy.title, onActivate: () => handlers.onTitle() }, doc);
    actions.append(check.element, title.element);
    sheet.append(scroll, actions);
    board.appendChild(sheet);
    this.buttons = [check, title];

    root.appendChild(board);
    parent.appendChild(root);
    this.element = root;
    releasePointer(doc);
    this.untrap = installTrap(board, doc);
    check.focus();
  }

  dispose(): void {
    this.untrap();
    for (const b of this.buttons) b.destroy();
    this.element.remove();
  }

  private row(list: HTMLDListElement, label: string, value: string): void {
    const dt = this.doc.createElement('dt');
    dt.textContent = label;
    const dd = this.doc.createElement('dd');
    dd.className = 'fn-finale-number';
    dd.textContent = value;
    list.append(dt, dd);
  }

  private summary(report: AutopsyReport): HTMLElement {
    const list = this.doc.createElement('dl');
    list.className = 'fn-finale-facts fn-finale-summary';
    this.row(list, FINALE_TEXT.autopsy.time, report.runTime);
    const rank = report.rank === null || report.judgeTour ? FINALE_TEXT.autopsy.notRanked : FINALE_TEXT.autopsy.ranks[report.rank];
    this.row(list, FINALE_TEXT.autopsy.rank, rank);
    return list;
  }

  private mistakes(report: AutopsyReport): HTMLElement {
    const doc = this.doc;
    const table = doc.createElement('table');
    table.className = 'fn-finale-table fn-finale-mistakes';
    const caption = doc.createElement('caption');
    caption.textContent = FINALE_TEXT.autopsy.mistakes;
    table.appendChild(caption);
    const m = report.mistakes;
    const rows: ReadonlyArray<readonly [string, number | null]> = [
      [FINALE_TEXT.autopsy.prologue, m.prologue],
      [FINALE_TEXT.autopsy.floor1, m.floor1],
      [FINALE_TEXT.autopsy.floor2, m.floor2],
      [FINALE_TEXT.autopsy.finale, m.finale],
    ];
    const body = doc.createElement('tbody');
    for (const [label, value] of rows) {
      const tr = doc.createElement('tr');
      const th = doc.createElement('th');
      th.scope = 'row';
      th.textContent = label;
      const td = doc.createElement('td');
      td.className = value === null ? 'fn-finale-not-recorded' : 'fn-finale-number';
      td.textContent = value === null ? FINALE_TEXT.autopsy.notRecorded : String(value);
      tr.append(th, td);
      body.appendChild(tr);
    }
    table.appendChild(body);
    return table;
  }

  private data(report: AutopsyReport): HTMLElement {
    const doc = this.doc;
    const wrap = doc.createElement('div');
    wrap.className = 'fn-finale-data';
    const h = doc.createElement('h3');
    h.className = 'fn-finale-data-title fn-finale-display';
    h.textContent = FINALE_TEXT.autopsy.realData;
    wrap.appendChild(h);

    if (report.rows.length === 0) {
      const none = doc.createElement('p');
      none.className = 'fn-finale-no-sources';
      none.textContent = FINALE_TEXT.autopsy.noSources;
      wrap.appendChild(none);
      return wrap;
    }

    const table = doc.createElement('table');
    table.className = 'fn-finale-table fn-finale-ledger';
    const head = doc.createElement('thead');
    const hr = doc.createElement('tr');
    for (const label of [FINALE_TEXT.autopsy.source, FINALE_TEXT.autopsy.mode, FINALE_TEXT.autopsy.captured]) {
      const th = doc.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      hr.appendChild(th);
    }
    head.appendChild(hr);
    const body = doc.createElement('tbody');
    for (const r of report.rows) {
      const tr = doc.createElement('tr');
      const source = doc.createElement('td');
      source.className = 'fn-finale-number';
      source.textContent = r.source;
      const mode = doc.createElement('td');
      mode.appendChild(createModeMark(doc, r.badge));
      const at = doc.createElement('td');
      at.className = 'fn-finale-number';
      at.textContent = r.capturedAt;
      tr.append(source, mode, at);
      body.appendChild(tr);
    }
    table.append(head, body);
    wrap.appendChild(table);
    return wrap;
  }
}
