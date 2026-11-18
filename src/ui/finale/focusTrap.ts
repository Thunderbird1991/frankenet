/** Traps Tab inside `container` until the returned function is called. Escape is not handled (no back action). */
export function installTrap(container: HTMLElement, doc: Document): () => void {
  const onKey = (e: KeyboardEvent): void => trapTab(e, container, doc);
  doc.addEventListener('keydown', onKey, true);
  return () => doc.removeEventListener('keydown', onKey, true);
}

const FOCUSABLE = 'button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab inside `container`. Call it from a keydown handler for the Tab key. */
export function trapTab(e: KeyboardEvent, container: HTMLElement, doc: Document): void {
  if (e.key !== 'Tab') return;
  const items = [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (n) => !n.hasAttribute('disabled'),
  );
  if (items.length === 0) {
    e.preventDefault();
    return;
  }
  const first = items[0] as HTMLElement;
  const last = items[items.length - 1] as HTMLElement;
  const active = doc.activeElement;
  if (!container.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}
