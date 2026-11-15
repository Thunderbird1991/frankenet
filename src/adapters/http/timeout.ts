// Timeout wrapper. See .kiro/specs/data-layer/design.md section 7.1.

import { adapterError, err, ok } from '../types';
import type { AdapterError, Result } from '../types';

type AbortMarker = 'timeout' | 'aborted';

function errorMessage(e: unknown): string {
  return e instanceof Error && e.message !== '' ? e.message : 'Request failed';
}

/**
 * Runs `work` with one AbortController. Aborts after `ms` (kind `timeout`) or when
 * `parent` aborts (kind `network`, `aborted: true`). Any other thrown error maps to
 * `network`. Never throws. The timer and the parent listener are always released.
 */
export async function withTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number,
  parent?: AbortSignal,
): Promise<Result<T, AdapterError>> {
  const abortedError = (): AdapterError =>
    adapterError('network', 'Request aborted by caller', { aborted: true });

  if (parent?.aborted === true) return err(abortedError());

  const controller = new AbortController();
  let marker: AbortMarker | undefined;

  const abortWith = (m: AbortMarker): void => {
    if (marker === undefined) marker = m;
    controller.abort();
  };

  const onParentAbort = (): void => abortWith('aborted');
  const timer = setTimeout(() => abortWith('timeout'), ms);
  parent?.addEventListener('abort', onParentAbort, { once: true });

  let onOwnAbort: (() => void) | undefined;
  // Settles when the controller aborts, so a `work` that ignores the signal cannot hang us.
  const aborted = new Promise<'abort'>((resolve) => {
    onOwnAbort = () => resolve('abort');
    controller.signal.addEventListener('abort', onOwnAbort, { once: true });
  });

  try {
    const workPromise = (async () => work(controller.signal))();
    workPromise.catch(() => undefined); // avoid an unhandled rejection if the abort wins the race
    const winner = await Promise.race([workPromise.then((value) => ({ value })), aborted]);
    if (winner === 'abort') {
      return err(
        marker === 'timeout'
          ? adapterError('timeout', `Request timed out after ${ms} ms`)
          : abortedError(),
      );
    }
    return ok(winner.value);
  } catch (e) {
    if (marker === 'timeout') return err(adapterError('timeout', `Request timed out after ${ms} ms`));
    if (marker === 'aborted') return err(abortedError());
    return err(adapterError('network', errorMessage(e)));
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onParentAbort);
    if (onOwnAbort !== undefined) controller.signal.removeEventListener('abort', onOwnAbort);
  }
}
