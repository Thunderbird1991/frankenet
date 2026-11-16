/** Every tuning value of the UI. Tests read these, they never repeat the numbers. */
export const UI_CONFIG = Object.freeze({
  /** Below this viewport width the 1280 backdrops are used. */
  breakpointPx: 1400,
  titleZoom: { from: 1.0, to: 1.02, seconds: 30 },
  buttons: { startMaxWidthPx: 420, possessedMaxWidthPx: 480, quitMaxWidthPx: 180, hoverScale: 1.04 },
  /** Fingertip of cursor-hand.png (64 by 64), measured from the processed file. */
  cursor: { hotspotX: 8, hotspotY: 1 },
  smear: {
    seconds: 0.8, // total: cover half, swap, reveal half
    rows: 12, // polygon rows
    wobblePercent: 6, // A in the edge formula, see the design (section 3.6)
    rimPercent: 1.5,
    seed: 0xc1a7,
    reducedMotionHalfSeconds: 0.2,
  },
  subtitles: { maxLines: 2, maxCharsPerLine: 52, minSeconds: 2, charsPerSecond: 15, minFontPx: 20 },
  quit: { holdSeconds: 2 },
  badge: {
    /** A real, small RIPEstat call. Only its provenance is used. */
    probe: { asn: 'AS13335', prefix: '1.1.1.0/24' },
    timeoutMs: 4000,
    recheckSeconds: 60,
  },
} as const);

/** Half of the total smear: the cover half and the reveal half. */
export const SMEAR_HALF_SECONDS = UI_CONFIG.smear.seconds / 2;
