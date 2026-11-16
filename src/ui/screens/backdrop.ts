import { backdropSources, type BackdropName } from '../assets';

/**
 * A full-screen `<picture>`: the 1280 file below the breakpoint, the 1920 file otherwise, so
 * the browser downloads one file. When the image fails the screen keeps its charcoal
 * background and every control stays usable.
 */
export function createBackdrop(doc: Document, name: BackdropName): HTMLPictureElement {
  const s = backdropSources(name);
  const picture = doc.createElement('picture');
  picture.className = 'fn-backdrop';

  const source = doc.createElement('source');
  source.media = s.narrowMedia;
  source.srcset = s.narrow;

  const img = doc.createElement('img');
  img.alt = ''; // decorative
  img.decoding = 'async';
  img.draggable = false;
  img.src = s.wide;
  img.addEventListener('error', () => {
    picture.classList.add('is-missing');
    img.remove();
  });

  picture.append(source, img);
  return picture;
}
