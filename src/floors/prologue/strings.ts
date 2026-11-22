/** The Doctor's lines and fixed texts of the Prologue. Each line carries its real technical reason. */
export interface DoctorLine {
  readonly id: string;
  readonly template: string;
  /** Shown when a `{token}` of the template is missing. */
  readonly fallback?: string;
}

export const DOCTOR_LINES = {
  intro: {
    id: 'intro',
    template:
      'Before routes and protocols, there was copper. Eight wires, four pairs. Get the order wrong and nothing above this floor will ever wake.',
  },
  board: {
    id: 'board',
    template: 'The B standard. Orange on pins 1 and 2, green split around the blue pair on 3 and 6, blue in the middle on 4 and 5, brown last.',
  },
  fail1: {
    id: 'fail1',
    template: 'Sparks, but no pulse. Pins {wrongPins} are in the wrong place.',
    fallback: 'Sparks, but no pulse. Some pins are in the wrong place.',
  },
  fail2: {
    id: 'fail2',
    template:
      'Remember: the blue pair sits in the middle on pins 4 and 5, and the green pair is split around it on 3 and 6.',
  },
  solved: {
    id: 'solved',
    template: 'A pulse! One gigabit, full duplex. All four pairs are carrying the signal. Climb.',
  },
  doorOpen: {
    id: 'doorOpen',
    template:
      'Most gigabit ports detect crossover cables by themselves now. What still matters is keeping each pair on its own twist, or crosstalk kills the link.',
  },
} as const satisfies Record<string, DoctorLine>;

export const PROLOGUE_TEXT = Object.freeze({
  linkUp: 'LINK UP 1000BASE-T FULL DUPLEX',
  selected: 'selected',
  wrong: 'wrong',
  boardTitle: 'Heart machine wiring board',
  trayTitle: 'Strands',
  connectorTitle: 'RJ45 connector',
  lever: 'CRIMP',
  leverHint: 'Hold to crimp',
  crimping: (percent: number): string => `Crimping ${percent}%`,
  trayLabel: 'in the tray',
  slotLabel: (slot: number): string => `in slot ${slot}`,
  slotName: (slot: number, content: string | null): string =>
    content === null ? `Slot ${slot}, empty` : `Slot ${slot}, holds ${content}`,
  placed: (strand: string, slot: number): string => `${strand} strand placed in slot ${slot}`,
  returned: (strand: string): string => `${strand} strand returned to the tray`,
  failedAnnounce: 'Wrong crimp. The wrong slots are marked.',
  imageFallback: 'strand',
} as const);
