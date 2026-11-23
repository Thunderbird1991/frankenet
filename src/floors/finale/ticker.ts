import { parseCidr } from '../../adapters';
import type { ProvenanceBadge, RisPulse } from '../../adapters';
import { FINALE_CONFIG } from './config';

export interface TickerItem {
  /** A prefix taken from a real pulse. */
  readonly text: string;
  readonly kind: 'announce' | 'withdraw';
  readonly badge: ProvenanceBadge;
}

/** The dawn ticker: prefixes of real pulses of this run, oldest dropped at capacity. */
export class TickerBuffer {
  private readonly buf: TickerItem[] = [];

  constructor(private readonly capacity: number = FINALE_CONFIG.dawn.tickerCapacity) {}

  /** Adds the first announced prefix, else the first withdrawn prefix. Nothing for a pulse with neither. */
  add(pulse: RisPulse): boolean {
    const { announced, withdrawn } = pulse.update;
    const a = announced[0];
    const w = withdrawn[0];
    let item: TickerItem | null = null;
    if (a !== undefined) item = { text: a, kind: 'announce', badge: pulse.provenance.badge };
    else if (w !== undefined) {
      // RFC 5952 form via the adapters' parseCidr. An unparseable prefix is shown as received.
      const parsed = parseCidr(w);
      item = { text: parsed.ok ? parsed.value.canonical : w, kind: 'withdraw', badge: pulse.provenance.badge };
    }
    if (item === null || this.capacity < 1) return false;
    this.buf.push(item);
    while (this.buf.length > this.capacity) this.buf.shift();
    return true;
  }

  items(): readonly TickerItem[] {
    return this.buf.slice();
  }

  get size(): number {
    return this.buf.length;
  }

  clear(): void {
    this.buf.length = 0;
  }
}
