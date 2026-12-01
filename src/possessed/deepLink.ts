// ?possessed= deep link. Pure, never throws.

/** The `possessed` query value, trimmed, or null when absent or empty. */
export function parsePossessedParam(search: string): string | null {
  try {
    const v = new URLSearchParams(typeof search === 'string' ? search : '').get('possessed');
    if (v === null) return null;
    const t = v.trim();
    return t === '' ? null : t;
  } catch {
    return null;
  }
}

/** `<origin><path>?possessed=<canonical value>` */
export function shareLink(canonicalValue: string, loc: { readonly origin: string; readonly pathname: string }): string {
  return `${loc.origin}${loc.pathname}?possessed=${encodeURIComponent(canonicalValue)}`;
}
