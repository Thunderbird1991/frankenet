import type {
  BadEndingHandle,
  DawnHandle,
  FinaleHudView,
  FinaleUiPort,
  GrimoireView,
} from '../../floors/finale/deps';
import type { AutopsyReport } from '../../floors/finale/autopsy';
import type { CauseChoice } from '../../floors/finale/possession';
import { Announcer } from './announcer';
import { AutopsyScreen } from './autopsyScreen';
import { BadEnding } from './badEnding';
import { DawnEnding } from './dawnEnding';
import { FinaleHud } from './finaleHud';
import { Grimoire } from './grimoire';
import { UnavailablePanel } from './unavailablePanel';

const NO_DAWN: DawnHandle = { update: () => undefined };
const NO_BAD: BadEndingHandle = { showButtons: () => undefined };

/**
 * The DOM side of the Finale (`FinaleUiPort`). The overlay element is resolved lazily on every call, so a
 * floor mounted before the overlay exists (debug jump) simply has no HUD and no panels. `dispose()` removes
 * every node and listener this object added and leaves it ready for the next mount (a retry remounts the floor
 * with the same port).
 */
export class FinaleUi implements FinaleUiPort {
  private hud: FinaleHud | null = null;
  private announcer: Announcer | null = null;
  private grimoire: Grimoire | null = null;
  private dawn: DawnEnding | null = null;
  private bad: BadEnding | null = null;
  private unavailable: UnavailablePanel | null = null;
  private autopsy: AutopsyScreen | null = null;
  private dawnSkip: (() => void) | null = null;
  private hudSkip: (() => void) | null = null;
  private lastHud: FinaleHudView | null = null;

  constructor(
    private readonly overlay: () => HTMLElement | null,
    private readonly doc: Document,
  ) {}

  setHudSkip(handler: () => void): void {
    this.hudSkip = handler;
  }

  setHud(view: FinaleHudView): void {
    this.lastHud = view;
    const hud = this.ensureHud();
    // The dawn carries its own SKIP, so the HUD one stays hidden while the dawn is up.
    if (hud) hud.render(this.dawn === null ? view : { ...view, skipVisible: false });
  }

  announce(text: string): void {
    const parent = this.overlay();
    if (parent === null) return;
    if (this.announcer === null) this.announcer = new Announcer(parent, this.doc);
    this.announcer.announce(text);
  }

  openGrimoire(view: GrimoireView, h: { onChoose(c: CauseChoice): void; onClose(): void }): void {
    const parent = this.overlay();
    if (parent === null) return;
    if (this.grimoire === null) this.grimoire = new Grimoire(parent, this.doc);
    this.grimoire.open(view, h);
  }

  updateGrimoire(view: GrimoireView): void {
    this.grimoire?.update(view);
  }

  closeGrimoire(): void {
    this.grimoire?.close();
  }

  showDawn(h: { onSkip(): void }): DawnHandle {
    this.dawn?.dispose();
    this.dawn = null;
    const parent = this.overlay();
    if (parent === null) return NO_DAWN;
    this.dawnSkip = h.onSkip;
    const dawn = new DawnEnding(parent, this.doc, { onSkip: () => this.dawnSkip?.() });
    this.dawn = dawn;
    if (this.lastHud !== null) this.setHud(this.lastHud);
    return { update: (view, ticker) => dawn.update(view, ticker) };
  }

  showBadEnding(h: { onRetry(): void; onTitle(): void }): BadEndingHandle {
    this.bad?.dispose();
    this.bad = null;
    const parent = this.overlay();
    if (parent === null) return NO_BAD;
    const bad = new BadEnding(parent, this.doc, h);
    this.bad = bad;
    return { showButtons: () => bad.showButtons() };
  }

  showUnavailable(h: { onTryAgain(): void; onTitle(): void }): void {
    this.hideUnavailable();
    const parent = this.overlay();
    if (parent === null) return;
    this.unavailable = new UnavailablePanel(parent, this.doc, h);
  }

  hideUnavailable(): void {
    this.unavailable?.dispose();
    this.unavailable = null;
  }

  showAutopsy(report: AutopsyReport, h: { onCheckNetwork(): void; onTitle(): void }): void {
    this.autopsy?.dispose();
    this.autopsy = null;
    this.dawn?.dispose();
    this.dawn = null;
    this.dawnSkip = null;
    this.grimoire?.close();
    const parent = this.overlay();
    if (parent === null) return;
    if (this.lastHud !== null) this.setHud(this.lastHud);
    this.autopsy = new AutopsyScreen(parent, this.doc, report, h);
  }

  dispose(): void {
    this.autopsy?.dispose();
    this.unavailable?.dispose();
    this.bad?.dispose();
    this.dawn?.dispose();
    this.grimoire?.dispose();
    this.hud?.dispose();
    this.announcer?.dispose();
    this.autopsy = null;
    this.unavailable = null;
    this.bad = null;
    this.dawn = null;
    this.grimoire = null;
    this.hud = null;
    this.announcer = null;
    this.dawnSkip = null;
    this.hudSkip = null;
    this.lastHud = null;
  }

  private ensureHud(): FinaleHud | null {
    if (this.hud !== null) return this.hud;
    const parent = this.overlay();
    if (parent === null) return null;
    this.hud = new FinaleHud(parent, this.doc, { onSkip: () => this.hudSkip?.() });
    return this.hud;
  }
}
