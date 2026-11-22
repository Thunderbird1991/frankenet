import { ASSETS } from '../assets';
import { badgeDescription, badgeText, type BadgeState } from '../dataMode';
import { DataModeBadge, type BadgeSource } from './dataModeBadge';

/** The clay badge image for a data mode. CHECKING and NO DATA have no image: the text badge shows. */
export function badgeImageFor(s: BadgeState): string | null {
  if (s.kind !== 'mode') return null;
  switch (s.mode) {
    case 'LIVE':
      return ASSETS.badges.live;
    case 'CACHED':
      return ASSETS.badges.cached;
    case 'GHOST':
      return ASSETS.badges.ghost;
  }
}

/**
 * The title screen badge: a clay image for LIVE, CACHED and GHOST, with the text badge as the
 * fallback (CHECKING, NO DATA, or an image that fails to load). The tooltip and accessible name
 * carry the source and capture time, as in the text badge.
 */
export class TitleBadge {
  readonly element: HTMLDivElement;
  private readonly img: HTMLImageElement;
  private readonly text: DataModeBadge;
  private readonly unsubscribe: () => void;
  private readonly failed = new Set<string>();
  private readonly onImgError: () => void;

  constructor(source: BadgeSource, doc: Document = document) {
    const el = doc.createElement('div');
    el.className = 'fn-title-badge-wrap';
    this.text = new DataModeBadge(source, doc);
    this.img = doc.createElement('img');
    this.img.className = 'fn-badge-img';
    this.img.draggable = false;
    this.img.decoding = 'async';
    this.img.hidden = true;
    this.onImgError = (): void => {
      const src = this.img.getAttribute('src');
      if (src) this.failed.add(src);
      this.render(source.state);
    };
    this.img.addEventListener('error', this.onImgError);
    el.append(this.img, this.text.element);
    this.element = el;
    this.render(source.state);
    this.unsubscribe = source.subscribe((s) => this.render(s));
  }

  dispose(): void {
    this.unsubscribe();
    this.img.removeEventListener('error', this.onImgError);
    this.text.dispose();
    this.element.remove();
  }

  private render(s: BadgeState): void {
    const src = badgeImageFor(s);
    const useImage = src !== null && !this.failed.has(src);
    this.text.element.hidden = useImage;
    this.img.hidden = !useImage;
    if (useImage && src) {
      if (this.img.getAttribute('src') !== src) this.img.setAttribute('src', src);
      const description = badgeDescription(s);
      this.img.alt = badgeText(s);
      this.img.title = description;
      this.img.setAttribute('aria-label', description);
      this.img.setAttribute('role', 'img');
    }
  }
}
