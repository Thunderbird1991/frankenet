import { UI_CONFIG } from './config';
import { SPEAKER } from './strings';

/**
 * Splits `text` into pages of at most `maxLines` lines of at most `maxCharsPerLine`
 * characters. Whitespace runs collapse to one space, words longer than a line are cut, and
 * no character other than whitespace is lost or added.
 */
export function paginate(text: string, maxCharsPerLine: number, maxLines: number): string[][] {
  const width = Math.max(1, Math.floor(maxCharsPerLine));
  const height = Math.max(1, Math.floor(maxLines));

  const words: string[] = [];
  for (const w of text.split(/\s+/)) {
    if (w === '') continue;
    for (let i = 0; i < w.length; i += width) words.push(w.slice(i, i + width));
  }

  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (line === '') line = w;
    else if (line.length + 1 + w.length <= width) line += ` ${w}`;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line !== '') lines.push(line);

  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += height) pages.push(lines.slice(i, i + height));
  return pages;
}

/** How long a page stays: reading speed, but never less than the minimum. */
export function pageSeconds(lines: readonly string[]): number {
  const chars = lines.join(' ').length;
  return Math.max(UI_CONFIG.subtitles.minSeconds, chars / UI_CONFIG.subtitles.charsPerSecond);
}

/** True when a `{token}` was left in the text (or any curly brace). Such a line is never shown. */
export function hasUnresolvedToken(text: string): boolean {
  return /[{}]/.test(text);
}

export interface SubtitleLine {
  text: string;
  /** Defaults to "The Doctor". */
  speaker?: string;
}

/** Where pages go. The DOM bar is one sink, tests use a recording one. */
export interface SubtitleSink {
  setPage(speaker: string, lines: readonly string[]): void;
  clear(): void;
}

export interface SubtitleControllerDeps {
  settings: { get(): { readonly subtitles: boolean } };
  sink: SubtitleSink;
  schedule: (fn: () => void, ms: number) => unknown;
  cancel: (handle: unknown) => void;
  warn?: (msg: string) => void;
}

/** Page timing, the setting check and the token guard. No DOM, no per-frame work. */
export class SubtitleController {
  private handle: unknown = null;
  private pending: (() => void) | null = null;
  private readonly warned = new Set<string>();

  constructor(private readonly deps: SubtitleControllerDeps) {}

  /** Resolves after the last page, or at once when nothing is shown. A new call replaces the line in progress. */
  show(line: SubtitleLine): Promise<void> {
    this.stop();
    if (!this.deps.settings.get().subtitles) return Promise.resolve();
    if (hasUnresolvedToken(line.text)) {
      if (!this.warned.has(line.text)) {
        this.warned.add(line.text);
        (this.deps.warn ?? ((m) => console.warn(m)))(`[frankenet] subtitle not shown, unresolved token: ${line.text}`);
      }
      return Promise.resolve();
    }
    const pages = paginate(line.text, UI_CONFIG.subtitles.maxCharsPerLine, UI_CONFIG.subtitles.maxLines);
    if (pages.length === 0) return Promise.resolve();

    const speaker = line.speaker ?? SPEAKER;
    return new Promise<void>((resolve) => {
      this.pending = resolve;
      const showPage = (i: number): void => {
        const page = pages[i];
        if (!page) {
          this.deps.sink.clear();
          this.finish();
          return;
        }
        this.deps.sink.setPage(speaker, page);
        this.handle = this.deps.schedule(() => showPage(i + 1), pageSeconds(page) * 1000);
      };
      showPage(0);
    });
  }

  /** Called when the subtitles setting changes: turning them off clears the bar at once. */
  settingsChanged(): void {
    if (!this.deps.settings.get().subtitles) this.clear();
  }

  clear(): void {
    this.stop();
    this.deps.sink.clear();
  }

  private stop(): void {
    if (this.handle !== null) this.deps.cancel(this.handle);
    this.handle = null;
    this.finish();
  }

  private finish(): void {
    const r = this.pending;
    this.pending = null;
    r?.();
  }
}
