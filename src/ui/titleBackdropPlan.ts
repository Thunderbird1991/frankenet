/** Pure. Decides whether the title shows the storm video or only the poster. No DOM global is read here. */

export type TitleBackdropMode = 'video' | 'poster';

/**
 * The poster shows only when flashing lights are off (the storm video has lightning), or when
 * the video failed to load or play.
 */
export function titleBackdropMode(opts: { reduceFlashing: boolean; videoFailed: boolean }): TitleBackdropMode {
  return opts.reduceFlashing || opts.videoFailed ? 'poster' : 'video';
}

/** The video plays only while the title is visible. */
export function shouldPlayTitleVideo(opts: { mode: TitleBackdropMode; titleVisible: boolean }): boolean {
  return opts.mode === 'video' && opts.titleVisible;
}

/**
 * Menu keyboard navigation. Returns the index to focus, or null when the key is not a menu key.
 * Down and Right go forward, Up and Left go back, both wrap. Enter is handled by the button itself.
 */
export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  const at = Math.min(Math.max(current, 0), count - 1);
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return (at + 1) % count;
    case 'ArrowUp':
    case 'ArrowLeft':
      return (at - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
