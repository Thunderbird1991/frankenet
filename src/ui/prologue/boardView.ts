import type { BoardView, SlotView, StrandView } from '../../floors/prologue/boardViewModel';
import type { BoardHandlers } from '../../floors/prologue/deps';
import { PROLOGUE_TEXT } from '../../floors/prologue/strings';
import { ClayButton } from '../clayButton';
import { BUTTONS } from '../strings';
import { trapTab } from '../finale/focusTrap';

const WRONG_ICON =
  '<svg viewBox="0 0 16 16" width="18" height="18" focusable="false"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>';

/** Pointer movement in px before a press on a strand becomes a drag. */
const DRAG_THRESHOLD = 6;
/** A click within this many ms of a drop is the tail of the drag. */
const DROP_CLICK_MS = 100;

interface DragState {
  id: StrandId;
  fromSlot: number | null;
  startX: number;
  startY: number;
  dragging: boolean;
  ghost: HTMLElement | null;
  pointerId: number;
}

type StrandId = StrandView['id'];

/**
 * The close-up wiring board: the strand tray, the RJ45 connector with 8 numbered slots, the crimp lever and a close
 * button. It holds no rules: it renders a BoardView and forwards intent through BoardHandlers. Takes the overlay root
 * and `doc` as parameters. Focus moves in on open and returns to the opener on close.
 */
export class BoardDom {
  private wrap: HTMLDivElement | null = null;
  private dialog: HTMLElement | null = null;
  private trayEl: HTMLDivElement | null = null;
  private connectorEl: HTMLDivElement | null = null;
  private lever: HTMLButtonElement | null = null;
  private leverProgress: HTMLDivElement | null = null;
  private leverText: HTMLSpanElement | null = null;
  private leverFill: HTMLDivElement | null = null;
  private closeButton: ClayButton | null = null;
  private opener: HTMLElement | null = null;
  private handlers: BoardHandlers | null = null;
  private view: BoardView | null = null;
  private drag: DragState | null = null;
  private dragEndStamp: number | null = null;
  private leverDown = false;
  private readonly dragRemovers: Array<() => void> = [];

  constructor(
    private readonly parent: HTMLElement,
    private readonly doc: Document,
  ) {}

  get isOpen(): boolean {
    return this.wrap !== null;
  }

  open(view: BoardView, handlers: BoardHandlers): void {
    if (this.wrap !== null) {
      this.handlers = handlers;
      this.update(view);
      return;
    }
    const doc = this.doc;
    this.opener = doc.activeElement as HTMLElement | null;
    this.handlers = handlers;

    const wrap = doc.createElement('div');
    wrap.className = 'fn-modal-backdrop fn-prologue-backdrop';
    const dialog = doc.createElement('div');
    dialog.className = 'fn-panel fn-prologue-board';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fn-prologue-board-title');

    const h = doc.createElement('h2');
    h.id = 'fn-prologue-board-title';
    h.className = 'fn-panel-title';
    h.textContent = PROLOGUE_TEXT.boardTitle;
    dialog.appendChild(h);

    const cols = doc.createElement('div');
    cols.className = 'fn-prologue-cols';

    const trayBox = doc.createElement('section');
    trayBox.className = 'fn-prologue-tray-box';
    const trayTitle = doc.createElement('h3');
    trayTitle.className = 'fn-prologue-subtitle';
    trayTitle.textContent = PROLOGUE_TEXT.trayTitle;
    const tray = doc.createElement('div');
    tray.className = 'fn-prologue-tray';
    tray.setAttribute('role', 'list');
    tray.setAttribute('aria-label', PROLOGUE_TEXT.trayTitle);
    tray.dataset['tray'] = 'true';
    trayBox.append(trayTitle, tray);

    const connBox = doc.createElement('section');
    connBox.className = 'fn-prologue-conn-box';
    const connTitle = doc.createElement('h3');
    connTitle.className = 'fn-prologue-subtitle';
    connTitle.textContent = PROLOGUE_TEXT.connectorTitle;
    const connector = doc.createElement('div');
    connector.className = 'fn-prologue-connector';
    connector.setAttribute('role', 'group');
    connector.setAttribute('aria-label', PROLOGUE_TEXT.connectorTitle);
    connBox.append(connTitle, connector);

    cols.append(trayBox, connBox);
    dialog.appendChild(cols);

    // The lever is persistent: it is never rebuilt, so a held press is not lost on an update.
    const lever = doc.createElement('button');
    lever.type = 'button';
    lever.className = 'fn-prologue-lever';
    lever.hidden = true;
    const leverText = doc.createElement('span');
    leverText.className = 'fn-prologue-lever-text';
    leverText.textContent = PROLOGUE_TEXT.lever;
    const leverHint = doc.createElement('span');
    leverHint.className = 'fn-prologue-lever-hint';
    leverHint.textContent = PROLOGUE_TEXT.leverHint;
    lever.setAttribute('aria-label', `${PROLOGUE_TEXT.lever}. ${PROLOGUE_TEXT.leverHint}`);
    lever.append(leverText, leverHint);
    lever.dataset['key'] = 'lever';
    this.addDocListener(lever, 'pointerdown', this.onLeverPointerDown);
    this.addDocListener(lever, 'pointerup', this.onLeverUp);
    this.addDocListener(lever, 'pointercancel', this.onLeverUp);
    this.addDocListener(lever, 'blur', this.onLeverUp);
    this.addDocListener(lever, 'keydown', this.onLeverKeyDown);
    this.addDocListener(lever, 'keyup', this.onLeverKeyUp);
    this.addDocListener(doc, 'pointerup', this.onLeverUp);

    const progress = doc.createElement('div');
    progress.className = 'fn-prologue-progress';
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.hidden = true;
    const fillTrack = doc.createElement('div');
    fillTrack.className = 'fn-prologue-progress-track';
    const fill = doc.createElement('div');
    fill.className = 'fn-prologue-progress-fill';
    fillTrack.appendChild(fill);
    const progressText = doc.createElement('span');
    progressText.className = 'fn-prologue-progress-text';
    progress.append(fillTrack, progressText);

    const actions = doc.createElement('div');
    actions.className = 'fn-prologue-actions';
    this.closeButton = new ClayButton({ label: BUTTONS.close, onActivate: () => this.handlers?.onClose() }, doc);
    this.closeButton.element.dataset['key'] = 'close';
    actions.append(lever, progress, this.closeButton.element);
    dialog.appendChild(actions);

    wrap.appendChild(dialog);
    this.parent.appendChild(wrap);

    this.wrap = wrap;
    this.dialog = dialog;
    this.trayEl = tray;
    this.connectorEl = connector;
    this.lever = lever;
    this.leverProgress = progress;
    this.leverText = progressText;
    this.leverFill = fill;
    this.addDocListener(doc, 'keydown', this.onKey, true);

    this.render(view);
    this.focusFirst();
  }

  /** Re-renders the tray and the slots. The lever is only updated, never rebuilt. */
  update(view: BoardView): void {
    if (this.wrap === null) return;
    const active = this.doc.activeElement as HTMLElement | null;
    const inDialog = active !== null && this.dialog?.contains(active) === true;
    const key = inDialog ? active.dataset['key'] : undefined;
    const strandId = inDialog ? active.dataset['strandId'] : undefined;
    this.render(view);
    if (!inDialog) return;
    this.restoreFocus(key, strandId);
  }

  close(): void {
    if (this.wrap === null) return;
    this.teardown(true);
  }

  dispose(): void {
    this.teardown(false);
  }

  // ---- rendering ----

  private render(view: BoardView): void {
    this.view = view;
    const tray = this.trayEl;
    const connector = this.connectorEl;
    if (tray === null || connector === null) return;
    const doc = this.doc;

    this.cancelDrag();
    tray.replaceChildren();
    for (const s of view.tray) {
      const item = doc.createElement('div');
      item.setAttribute('role', 'listitem');
      item.className = 'fn-prologue-tray-item';
      item.appendChild(this.strandButton(s, null));
      tray.appendChild(item);
    }

    connector.replaceChildren();
    for (const slot of view.slots) connector.appendChild(this.slotButton(slot));

    if (this.lever !== null && this.leverProgress !== null && this.leverFill !== null && this.leverText !== null) {
      const visible = view.lever.visible;
      if (this.lever.hidden === visible) {
        this.lever.hidden = !visible;
        if (!visible && this.leverDown) this.releaseLever();
      }
      const pct = view.lever.percent;
      this.leverProgress.hidden = pct === null;
      if (pct !== null) {
        this.leverProgress.setAttribute('aria-valuenow', String(pct));
        this.leverFill.style.width = `${pct}%`;
        this.leverText.textContent = PROLOGUE_TEXT.crimping(pct);
      }
    }
  }

  private strandContent(s: StrandView, el: HTMLElement): void {
    const doc = this.doc;
    const img = doc.createElement('img');
    img.className = 'fn-prologue-sprite';
    img.alt = '';
    img.draggable = false;
    img.src = s.spriteUrl;
    img.addEventListener('error', () => {
      // A missing sprite becomes a flat swatch with the same label. The strand stays usable.
      const swatch = doc.createElement('span');
      swatch.className = 'fn-prologue-swatch';
      swatch.dataset['strand'] = String(s.id);
      swatch.setAttribute('aria-hidden', 'true');
      img.replaceWith(swatch);
    });
    const label = doc.createElement('span');
    label.className = 'fn-prologue-strand-label';
    label.textContent = s.label;
    el.append(img, label);
    if (s.selected) {
      const tag = doc.createElement('span');
      tag.className = 'fn-prologue-selected-tag';
      tag.textContent = PROLOGUE_TEXT.selected;
      el.appendChild(tag);
    }
  }

  private strandButton(s: StrandView, fromSlot: number | null): HTMLButtonElement {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = 'fn-prologue-strand';
    b.dataset['key'] = `strand-${s.id}`;
    b.dataset['strandId'] = String(s.id);
    b.dataset['selected'] = s.selected ? 'true' : 'false';
    b.setAttribute('aria-label', s.accessibleName);
    b.setAttribute('aria-pressed', s.selected ? 'true' : 'false');
    this.strandContent(s, b);
    b.addEventListener('pointerdown', (e) => this.onStrandPointerDown(e, s.id, fromSlot));
    b.addEventListener('click', (e) => this.onStrandClick(e, s.id));
    return b;
  }

  private slotButton(slot: SlotView): HTMLButtonElement {
    const doc = this.doc;
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'fn-prologue-slot';
    b.dataset['key'] = `slot-${slot.slot}`;
    b.dataset['slot'] = String(slot.slot);
    b.dataset['glow'] = slot.glow ? 'true' : 'false';
    b.dataset['wrong'] = slot.wrong ? 'true' : 'false';
    b.dataset['flash'] = slot.flash;
    b.dataset['empty'] = slot.strand === null ? 'true' : 'false';
    b.setAttribute('aria-label', slot.accessibleName);
    const num = doc.createElement('span');
    num.className = 'fn-prologue-slot-number';
    num.textContent = String(slot.slot);
    b.appendChild(num);
    if (slot.strand !== null) {
      b.dataset['strandId'] = String(slot.strand.id);
      b.dataset['selected'] = slot.strand.selected ? 'true' : 'false';
      const body = doc.createElement('span');
      body.className = 'fn-prologue-slot-body';
      this.strandContent(slot.strand, body);
      b.appendChild(body);
      const strandId = slot.strand.id;
      b.addEventListener('pointerdown', (e) => this.onStrandPointerDown(e, strandId, slot.slot));
    }
    if (slot.wrong) {
      const icon = doc.createElement('span');
      icon.className = 'fn-prologue-wrong-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = WRONG_ICON;
      const text = doc.createElement('span');
      text.className = 'fn-prologue-wrong-text';
      text.textContent = PROLOGUE_TEXT.wrong;
      b.append(icon, text);
    }
    b.addEventListener('click', (e) => this.onSlotClick(e, slot));
    return b;
  }

  // ---- intent ----

  private selectedId(): StrandId | null {
    const v = this.view;
    if (v === null) return null;
    for (const s of v.tray) if (s.selected) return s.id;
    for (const sl of v.slots) if (sl.strand?.selected) return sl.strand.id;
    return null;
  }

  /** The click that follows a drop must not select or place. It arrives right after the pointerup. */
  private isDropClick(e: Event): boolean {
    return this.dragEndStamp !== null && e.timeStamp - this.dragEndStamp < DROP_CLICK_MS;
  }

  private onStrandClick(e: Event, id: StrandId): void {
    if (this.isDropClick(e)) return;
    this.handlers?.onSelect(id);
  }

  private onSlotClick(e: Event, slot: SlotView): void {
    if (this.isDropClick(e)) return;
    const selected = this.selectedId();
    if (selected !== null) {
      if (slot.strand !== null && slot.strand.id === selected) this.handlers?.onSelect(selected);
      else this.handlers?.onPlace(selected, slot.slot);
      return;
    }
    if (slot.strand !== null) this.handlers?.onSelect(slot.strand.id);
  }

  private readonly onKey = (e: Event): void => {
    const k = e as KeyboardEvent;
    if (this.dialog === null) return;
    if (k.key === 'Escape') {
      k.preventDefault();
      k.stopPropagation();
      // Escape clears a Selection first, and closes the board only when there is none.
      if (this.selectedId() !== null) this.handlers?.onClearSelection();
      else this.handlers?.onClose();
    } else if (k.key === 'Tab') {
      trapTab(k, this.dialog, this.doc);
    } else if (/^[1-8]$/.test(k.key) && !k.ctrlKey && !k.metaKey && !k.altKey) {
      const selected = this.selectedId();
      if (selected !== null) {
        k.preventDefault();
        this.handlers?.onPlace(selected, Number(k.key));
      }
    }
  };

  // ---- drag and drop ----

  private onStrandPointerDown(e: PointerEvent, id: StrandId, fromSlot: number | null): void {
    if (e.button !== 0 || this.drag !== null) return;
    this.drag = { id, fromSlot, startX: e.clientX, startY: e.clientY, dragging: false, ghost: null, pointerId: e.pointerId };
    const move = (ev: Event): void => this.onDragMove(ev as PointerEvent);
    const up = (ev: Event): void => this.onDragUp(ev as PointerEvent);
    this.doc.addEventListener('pointermove', move);
    this.doc.addEventListener('pointerup', up);
    this.doc.addEventListener('pointercancel', up);
    this.dragRemovers.push(
      () => this.doc.removeEventListener('pointermove', move),
      () => this.doc.removeEventListener('pointerup', up),
      () => this.doc.removeEventListener('pointercancel', up),
    );
  }

  private onDragMove(e: PointerEvent): void {
    const d = this.drag;
    if (d === null || e.pointerId !== d.pointerId) return;
    if (!d.dragging) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return;
      d.dragging = true;
      const ghost = this.doc.createElement('div');
      ghost.className = 'fn-prologue-ghost';
      const source = this.dialog?.querySelector<HTMLElement>(`[data-strand-id="${d.id}"] .fn-prologue-strand-label`);
      ghost.textContent = source?.textContent ?? PROLOGUE_TEXT.imageFallback;
      this.wrap?.appendChild(ghost);
      d.ghost = ghost;
    }
    if (d.ghost) {
      d.ghost.style.left = `${e.clientX}px`;
      d.ghost.style.top = `${e.clientY}px`;
    }
  }

  private onDragUp(e: PointerEvent): void {
    const d = this.drag;
    if (d === null || e.pointerId !== d.pointerId) return;
    const wasDragging = d.dragging;
    this.cancelDrag();
    if (!wasDragging) return; // a plain click: the click handler selects
    this.dragEndStamp = e.timeStamp;
    const target = this.doc.elementFromPoint(e.clientX, e.clientY);
    const slotEl = target?.closest<HTMLElement>('[data-slot]');
    if (slotEl && slotEl.dataset['slot'] !== undefined) {
      this.handlers?.onPlace(d.id, Number(slotEl.dataset['slot']));
    } else if (target?.closest('[data-tray]') && d.fromSlot !== null) {
      this.handlers?.onReturnToTray(d.id);
    }
    // A drop anywhere else changes nothing: the strand stays where it came from.
  }

  private cancelDrag(): void {
    for (const r of this.dragRemovers) r();
    this.dragRemovers.length = 0;
    this.drag?.ghost?.remove();
    this.drag = null;
  }

  // ---- lever ----

  private readonly onLeverPointerDown = (e: Event): void => {
    const p = e as PointerEvent;
    if (p.button !== 0 || this.leverDown) return;
    try {
      this.lever?.setPointerCapture(p.pointerId);
    } catch {
      // Not every environment supports capture. The document pointerup is the fallback.
    }
    this.pressLever();
  };

  private readonly onLeverKeyDown = (e: Event): void => {
    const k = e as KeyboardEvent;
    if (k.key !== 'Enter' && k.key !== ' ') return;
    k.preventDefault();
    if (!k.repeat) this.pressLever();
  };

  private readonly onLeverKeyUp = (e: Event): void => {
    const k = e as KeyboardEvent;
    if (k.key === 'Enter' || k.key === ' ') this.releaseLever();
  };

  private readonly onLeverUp = (): void => this.releaseLever();

  private pressLever(): void {
    if (this.leverDown) return;
    this.leverDown = true;
    this.handlers?.onCrimpPress();
  }

  private releaseLever(): void {
    if (!this.leverDown) return;
    this.leverDown = false;
    this.handlers?.onCrimpRelease();
  }

  // ---- focus and teardown ----

  private focusFirst(): void {
    const first = this.trayEl?.querySelector<HTMLElement>('button') ?? this.connectorEl?.querySelector<HTMLElement>('button');
    first?.focus();
  }

  private restoreFocus(key: string | undefined, strandId: string | undefined): void {
    const dialog = this.dialog;
    if (dialog === null) return;
    let target: HTMLElement | null = null;
    if (key !== undefined) target = dialog.querySelector<HTMLElement>(`[data-key="${key}"]`);
    if (target === null && strandId !== undefined) target = dialog.querySelector<HTMLElement>(`[data-strand-id="${strandId}"]`);
    if (target === null || target.hidden) target = dialog.querySelector<HTMLElement>('button:not([hidden])');
    target?.focus();
  }

  private addDocListener(target: EventTarget, type: string, fn: (e: Event) => void, capture = false): void {
    target.addEventListener(type, fn, capture);
    this.listeners.push(() => target.removeEventListener(type, fn, capture));
  }

  private readonly listeners: Array<() => void> = [];

  private teardown(restoreFocus: boolean): void {
    if (this.wrap === null) return;
    this.cancelDrag();
    if (this.leverDown) this.releaseLever();
    for (const r of this.listeners) r();
    this.listeners.length = 0;
    this.closeButton?.destroy();
    this.closeButton = null;
    this.wrap.remove();
    this.wrap = null;
    this.dialog = null;
    this.trayEl = null;
    this.connectorEl = null;
    this.lever = null;
    this.leverProgress = null;
    this.leverText = null;
    this.leverFill = null;
    this.view = null;
    this.handlers = null;
    this.dragEndStamp = null;
    const opener = this.opener;
    this.opener = null;
    if (restoreFocus && opener !== null && opener.isConnected) opener.focus();
  }
}
