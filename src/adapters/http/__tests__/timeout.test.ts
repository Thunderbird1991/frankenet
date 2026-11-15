import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withTimeout } from '../timeout';

/** A work function that only settles by rejecting when its signal aborts, like fetch. */
function hangingWork(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    });
  });
}

describe('withTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns ok and clears the timer on success', async () => {
    const result = await withTimeout(() => Promise.resolve(42), 1000);
    expect(result).toEqual({ ok: true, value: 42 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fires a timeout error at ms, not before', async () => {
    const pending = withTimeout(hangingWork, 1000);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe('timeout');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out even when work ignores the signal', async () => {
    const pending = withTimeout(() => new Promise<never>(() => undefined), 500);
    await vi.advanceTimersByTimeAsync(500);
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe('timeout');
  });

  it('maps a parent abort to network with aborted: true and clears the timer', async () => {
    const parent = new AbortController();
    const pending = withTimeout(hangingWork, 1000, parent.signal);
    parent.abort();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('network');
      expect(result.error.aborted).toBe(true);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns aborted without calling work when the parent is already aborted', async () => {
    const parent = new AbortController();
    parent.abort();
    const work = vi.fn(() => Promise.resolve(1));
    const result = await withTimeout(work, 1000, parent.signal);
    expect(work).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('network');
      expect(result.error.aborted).toBe(true);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('maps a thrown non-abort error to network without aborted', async () => {
    const result = await withTimeout(() => Promise.reject(new TypeError('Failed to fetch')), 1000);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('network');
      expect(result.error.message).toBe('Failed to fetch');
      expect(result.error.aborted).toBeUndefined();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes its listener from the parent signal on exit', async () => {
    const parent = new AbortController();
    const remove = vi.spyOn(parent.signal, 'removeEventListener');
    await withTimeout(() => Promise.resolve('x'), 1000, parent.signal);
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });
});
