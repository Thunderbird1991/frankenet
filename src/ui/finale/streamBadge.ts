import type { Provenance, RisStatus } from '../../adapters';
import { toDataMode } from '../dataMode';
import type { BadgeState } from '../dataMode';

/**
 * The Stream_Badge state. `checking` before any pulse. `no-data` (with the reason) when the stream is in
 * replay with no pulse and an error. Otherwise the mode of the pulse's own provenance.
 */
export function streamBadgeState(i: {
  hasPulse: boolean;
  status: RisStatus;
  provenance: Provenance | null;
  lastError: string | null;
}): BadgeState {
  if (!i.hasPulse || i.provenance === null) {
    if (i.status === 'replay' && i.lastError !== null && i.lastError !== '') {
      return { kind: 'no-data', detail: i.lastError };
    }
    return { kind: 'checking' };
  }
  return { kind: 'mode', mode: toDataMode(i.provenance.badge), provenance: i.provenance };
}
