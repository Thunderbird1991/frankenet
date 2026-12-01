// COPY: Clipboard API, announces "Copied" or a failure, never throws. On failure the text is selected so it can be copied by hand.

import { MESSAGES, UI_TEXT } from '../../possessed/strings';
import type { ClayButton } from '../clayButton';
import type { ButtonScope } from './dom';

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

/** Best effort. Returns true when the text was written. */
export async function copyText(clipboard: ClipboardLike | null, text: string): Promise<boolean> {
  if (clipboard === null) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function selectNode(doc: Document, node: Node): void {
  try {
    const sel = doc.defaultView?.getSelection();
    if (!sel) return;
    const range = doc.createRange();
    range.selectNodeContents(node);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    /* selection is a convenience */
  }
}

export interface CopyOptions {
  readonly doc: Document;
  readonly scope: ButtonScope;
  /** Accessible name, for example "COPY Cisco IOS XR template". */
  readonly label: string;
  readonly text: string;
  /** The element that shows the text, selected when copying fails. */
  readonly source: HTMLElement;
  readonly clipboard: ClipboardLike | null;
  readonly announce: (text: string) => void;
}

export function createCopyButton(o: CopyOptions): ClayButton {
  const button = o.scope.make({
    label: UI_TEXT.copy,
    onActivate: () => {
      void copyText(o.clipboard, o.text).then((done) => {
        if (done) o.announce(MESSAGES.copied);
        else {
          selectNode(o.doc, o.source);
          o.announce(MESSAGES.copyFailed);
        }
      });
    },
  });
  // The visible text stays "COPY". The accessible name says what is copied and still contains "COPY".
  button.element.setAttribute('aria-label', o.label);
  return button;
}
