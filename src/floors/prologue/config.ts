/** Every tuning value of the Prologue puzzle. The numbers are the defaults of the requirements. */
export const PROLOGUE_CONFIG = Object.freeze({
  crimp: { holdSeconds: 1.5 },
  // Tour total: firstSnapAt 3 + 7 * 0.2 (last snap) + crimpPause 0.5 + crimp 1.5 + afterSolved 1.6 = 8.0 s
  tour: {
    boardAtSeconds: 2,
    firstSnapAtSeconds: 3,
    snapSeconds: 0.2,
    crimpPauseSeconds: 0.5,
    afterSolvedSeconds: 1.6,
  },
  flash: { pulseMaxChangesPerSecond: 1 },
  shuffle: { seed: 0x7568b },
  sprites: {
    baseUrl: '/assets/sprites/',
    files: [
      'strand-1-white-orange.png',
      'strand-2-orange.png',
      'strand-3-white-green.png',
      'strand-4-blue.png',
      'strand-5-white-blue.png',
      'strand-6-green.png',
      'strand-7-white-brown.png',
      'strand-8-brown.png',
    ],
  },
} as const);

export type PrologueTourConfig = typeof PROLOGUE_CONFIG.tour;
