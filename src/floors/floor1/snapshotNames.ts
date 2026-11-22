import type { Target } from './config';

/**
 * Name of the bundled snapshot of a Target. Same rule as the adapter: every run of non-alphanumerics becomes '-'.
 * `8.8.8.8` gives `globalping-traceroute-8-8-8-8`.
 */
export function snapshotName(target: Target): string {
  return `globalping-traceroute-${target.replace(/[^0-9a-zA-Z]+/g, '-')}`;
}
