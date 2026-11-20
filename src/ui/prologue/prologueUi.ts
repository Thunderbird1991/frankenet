import type { BoardView } from '../../floors/prologue/boardViewModel';
import type { BoardHandlers, PrologueUiPort } from '../../floors/prologue/deps';
import { Announcer } from '../finale/announcer';
import { BoardDom } from './boardView';
import { LinkHud } from './linkHud';

/**
 * The DOM side of the Prologue (`PrologueUiPort`). The overlay element is resolved lazily on every call, so a floor
 * mounted before the overlay exists simply has no board. `dispose()` removes every node and listener this object
 * added and leaves it ready for the next mount, so one instance serves every mount.
 */
export class PrologueUi implements PrologueUiPort {
  private board: BoardDom | null = null;
  private hud: LinkHud | null = null;
  private announcer: Announcer | null = null;

  constructor(
    private readonly overlay: () => HTMLElement | null,
    private readonly doc: Document,
  ) {}

  openBoard(view: BoardView, h: BoardHandlers): void {
    const parent = this.overlay();
    if (parent === null) return;
    if (this.board === null) this.board = new BoardDom(parent, this.doc);
    this.board.open(view, h);
  }

  updateBoard(view: BoardView): void {
    this.board?.update(view);
  }

  closeBoard(): void {
    this.board?.close();
  }

  setLinkHud(text: string | null): void {
    this.hud?.dispose();
    this.hud = null;
    if (text === null) return;
    const parent = this.overlay();
    if (parent === null) return;
    this.hud = new LinkHud(parent, this.doc, text);
  }

  announce(text: string): void {
    const parent = this.overlay();
    if (parent === null) return;
    this.announcer ??= new Announcer(parent, this.doc);
    this.announcer.reset(); // allow the same text twice in a row (a second wrong crimp)
    this.announcer.announce(text);
  }

  dispose(): void {
    this.board?.dispose();
    this.hud?.dispose();
    this.announcer?.dispose();
    this.board = null;
    this.hud = null;
    this.announcer = null;
  }
}
