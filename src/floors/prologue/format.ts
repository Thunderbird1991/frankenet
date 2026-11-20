import type { DoctorLine } from './strings';

/** [3] -> '3', [3, 4] -> '3 and 4', [3, 4, 6] -> '3, 4 and 6'. Null for an empty or missing list. */
export function formatPinList(pins: readonly number[] | null | undefined): string | null {
  if (!pins || pins.length === 0) return null;
  const sorted = [...pins].sort((a, b) => a - b).map(String);
  if (sorted.length === 1) return sorted[0] as string;
  return `${sorted.slice(0, -1).join(', ')} and ${sorted[sorted.length - 1] as string}`;
}

export type TokenValue = string | number | null | undefined;

function usable(v: TokenValue): v is string | number {
  if (v === null || v === undefined) return false;
  if (typeof v === 'number') return Number.isFinite(v);
  return v.trim() !== '';
}

/**
 * Fills `{token}` placeholders. When a token is missing, empty or not finite it returns the fallback,
 * or null when the line has none (the line is then not shown). Never returns an empty string or a literal `{token}`.
 */
export function fillTemplate(line: DoctorLine, tokens: Readonly<Record<string, TokenValue>> = {}): string | null {
  let missing = false;
  const text = line.template.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const v = tokens[name];
    if (!usable(v)) {
      missing = true;
      return '';
    }
    return String(v);
  });
  if (!missing) return text === '' || /[{}]/.test(text) ? null : text;
  const fb = line.fallback;
  return fb !== undefined && fb !== '' && !/[{}]/.test(fb) ? fb : null;
}
