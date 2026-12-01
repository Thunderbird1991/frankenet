import { UI_TEXT } from '../../possessed/strings';

/** Accessible name of a COPY button. It still contains the visible text "COPY". */
export function COPY_ARIA(what: string): string {
  return `${UI_TEXT.copy} ${what}`;
}
