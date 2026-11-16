import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../config';
import { DebugOverlay, FpsAverager, attachF3, formatStats, type DebugSink, type DebugView } from '../debugOverlay';

const counts = { colliders: 3, interactables: 2, zones: 1 };

function make(over: { format?: (v: DebugView) => string } = {}) {
  const sink: DebugSink & { texts: string[]; visible: boolean[] } = {
    texts: [],
    visible: [],
    setVisible(v) {
      this.visible.push(v);
    },
    setText(t) {
      this.texts.push(t);
    },
  };
  const stats = vi.fn(() => ({ calls: 10, triangles: 2000, geometries: 5, textures: 2 }));
  const format = over.format ? vi.fn(over.format) : vi.fn(formatStats);
  const overlay = new DebugOverlay(
    { stats, floorId: () => 'floor1', counts: () => counts, format },
    sink,
  );
  return { overlay, sink, stats, format };
}

describe('FpsAverager', () => {
  it('averages the last window of frames', () => {
    const a = new FpsAverager(CONFIG.debug.fpsWindow);
    // Older slow frames fall out of the window.
    for (let i = 0; i < CONFIG.debug.fpsWindow; i++) a.push(1 / 10);
    for (let i = 0; i < CONFIG.debug.fpsWindow; i++) a.push(1 / 60);
    expect(a.frames).toBe(CONFIG.debug.fpsWindow);
    expect(a.fps).toBeCloseTo(60, 6);
  });

  it('uses the frames it has before the window is full, and 0 when empty', () => {
    const a = new FpsAverager();
    expect(a.fps).toBe(0);
    a.push(1 / 30);
    a.push(1 / 30);
    expect(a.fps).toBeCloseTo(30, 6);
  });

  it('ignores invalid frame times', () => {
    const a = new FpsAverager();
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) a.push(bad);
    expect(a.frames).toBe(0);
  });

  it('equals the mean of the last N frame times for any sequence', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0.001, max: 0.5, noNaN: true }), { minLength: 1, maxLength: 100 }), (dts) => {
        const a = new FpsAverager(CONFIG.debug.fpsWindow);
        for (const d of dts) a.push(d);
        const last = dts.slice(-CONFIG.debug.fpsWindow);
        const expected = last.length / last.reduce((s, d) => s + d, 0);
        expect(Math.abs(a.fps - expected)).toBeLessThan(1e-6 * expected + 1e-9);
      }),
      { numRuns: 200 },
    );
  });
});

describe('DebugOverlay', () => {
  it('is hidden at start', () => {
    const { overlay, sink } = make();
    expect(overlay.visible).toBe(false);
    expect(sink.visible).toEqual([false]);
  });

  it('hidden state performs no stats call, no formatting and no DOM write', () => {
    const { overlay, sink, stats, format } = make();
    for (let i = 0; i < 100; i++) overlay.update(1 / 60, i * 16);
    expect(stats).not.toHaveBeenCalled();
    expect(format).not.toHaveBeenCalled();
    expect(sink.texts).toEqual([]);
  });

  it('rewrites the text at most the configured number of times per second', () => {
    const { overlay, sink } = make();
    overlay.toggle();
    // One simulated second at 60 FPS.
    for (let i = 0; i < 60; i++) overlay.update(1 / 60, i * (1000 / 60));
    expect(sink.texts.length).toBeGreaterThan(0);
    expect(sink.texts.length).toBeLessThanOrEqual(CONFIG.debug.updateHz);
  });

  it('shows the numbers at once when opened, then throttles', () => {
    const { overlay, sink } = make();
    overlay.toggle();
    overlay.update(1 / 60, 1000);
    expect(sink.texts.length).toBe(1);
    overlay.update(1 / 60, 1010);
    expect(sink.texts.length).toBe(1);
    overlay.update(1 / 60, 1000 + 1000 / CONFIG.debug.updateHz);
    expect(sink.texts.length).toBe(2);
  });

  it('marks FPS below the threshold with LOW', () => {
    const { overlay, sink } = make();
    overlay.toggle();
    const slow = 1 / (CONFIG.debug.lowFps - 10);
    overlay.update(slow, 0);
    expect(sink.texts[0]).toContain('LOW');

    const ok = make();
    ok.overlay.toggle();
    ok.overlay.update(1 / (CONFIG.debug.lowFps + 10), 0);
    expect(ok.sink.texts[0]).not.toContain('LOW');
  });

  it('shows engine statistics only: draw calls, triangles, memory, floor and registry counts', () => {
    const { overlay, sink } = make();
    overlay.toggle();
    overlay.update(1 / 60, 0);
    const text = sink.texts[0] as string;
    for (const part of ['draw calls 10', 'triangles 2000', 'geometries 5', 'textures 2', 'floor floor1', 'colliders 3', 'interactables 2', 'zones 1']) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/LIVE_STREAM|CACHED_SNAPSHOT|HISTORICAL_GHOST|AS\d+/);
  });
});

describe('F3 key', () => {
  function fakeDoc() {
    const handlers: Array<(e: KeyboardEvent) => void> = [];
    const doc = {
      addEventListener: (_t: string, h: (e: KeyboardEvent) => void) => handlers.push(h),
      removeEventListener: (_t: string, h: (e: KeyboardEvent) => void) => {
        handlers.splice(handlers.indexOf(h), 1);
      },
    } as unknown as Document;
    return { doc, handlers };
  }
  const key = (code: string, repeat = false) => ({ code, key: code, repeat, preventDefault: vi.fn() }) as unknown as KeyboardEvent;

  it('toggles on F3 and prevents the browser default, and ignores other keys and repeats', () => {
    const { overlay } = make();
    const { doc, handlers } = fakeDoc();
    const detach = attachF3(doc, overlay);
    const f3 = key('F3');
    handlers[0]?.(f3);
    expect(overlay.visible).toBe(true);
    expect(f3.preventDefault).toHaveBeenCalledTimes(1);
    handlers[0]?.(key('F3', true));
    expect(overlay.visible).toBe(true);
    const other = key('KeyW');
    handlers[0]?.(other);
    expect(other.preventDefault).not.toHaveBeenCalled();
    handlers[0]?.(key('F3'));
    expect(overlay.visible).toBe(false);
    detach();
    expect(handlers.length).toBe(0);
  });
});
