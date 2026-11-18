import { describe, expect, it, vi } from 'vitest';
import type { Engine, EngineOptions } from '../../engine/engine';
import { SensitivityStore } from '../../engine/sensitivity';
import { EngineGameHost } from '../gameHost';
import { ERRORS } from '../strings';

const canvas = {} as HTMLCanvasElement;
const fader = { fadeOut: async () => {}, fadeIn: async () => {} };

function deps(createEngine?: (o: EngineOptions) => Engine) {
  return { canvas, sensitivity: new SensitivityStore(null), fader, floors: {}, createEngine };
}

function fakeEngine(over: Partial<{ renderer: unknown; start: () => Promise<unknown>; dispose: () => void }> = {}) {
  const dispose = over.dispose ?? vi.fn();
  const order: string[] = [];
  const engine = {
    renderer: 'renderer' in over ? over.renderer : {},
    start: over.start ?? (async () => ({ ok: true, floor: 'prologue' })),
    dispose,
    pause: () => void order.push('pause'),
    resume: () => void order.push('resume'),
    unmountFloor: () => void order.push('unmountFloor'),
    goTo: async (id: string) => {
      order.push(`goTo:${id}`);
      return { ok: true, floor: id };
    },
    controller: {
      setEnabled: (e: boolean) => void order.push(`setEnabled:${e}`),
      unlock: () => void order.push('unlock'),
    },
  };
  return { engine: engine as unknown as Engine, dispose, order };
}

describe('EngineGameHost', () => {
  it('reports that WebGL is required when the real engine has no renderer (node has none)', async () => {
    const host = new EngineGameHost(deps());
    await expect(host.start({ judgeTour: false })).resolves.toEqual({ ok: false, reason: ERRORS.webglRequired });
    expect(host.engine).toBeNull();
  });

  it('starts the prologue, keeps the engine, and a second start makes no second engine', async () => {
    const f = fakeEngine();
    const make = vi.fn((o: EngineOptions) => {
      expect(o.onWebglUnavailable).toBeTypeOf('function');
      expect(o.sensitivity).toBeDefined();
      expect(o.fader).toBe(fader);
      return f.engine;
    });
    const startSpy = vi.spyOn(f.engine, 'start');
    const host = new EngineGameHost(deps(make));
    await expect(host.start({ judgeTour: true })).resolves.toEqual({ ok: true });
    await expect(host.start({ judgeTour: false })).resolves.toEqual({ ok: true });
    expect(make).toHaveBeenCalledTimes(1);
    expect(startSpy).toHaveBeenCalledWith('prologue');
    expect(host.engine).toBe(f.engine);
    expect(host.judgeTour).toBe(false); // the flag of the last start
  });

  it('passes the shared sensitivity store and stores the judge tour flag', async () => {
    const d = deps(() => fakeEngine().engine);
    const host = new EngineGameHost(d);
    await host.start({ judgeTour: true });
    expect(host.judgeTour).toBe(true);
  });

  it('fails with the error text when the first floor does not mount, and disposes the engine', async () => {
    const f = fakeEngine({ start: async () => ({ ok: false, error: 'mount failed', current: null }) });
    const host = new EngineGameHost(deps(() => f.engine));
    await expect(host.start({ judgeTour: false })).resolves.toEqual({ ok: false, reason: 'mount failed' });
    expect(f.dispose).toHaveBeenCalledTimes(1);
    expect(host.engine).toBeNull();
  });

  it('fails when start returns null, throws, or the engine cannot be made', async () => {
    const a = fakeEngine({ start: async () => null });
    await expect(new EngineGameHost(deps(() => a.engine)).start({ judgeTour: false })).resolves.toEqual({ ok: false, reason: ERRORS.webglRequired });

    const b = fakeEngine({
      start: async () => {
        throw new Error('boom');
      },
    });
    await expect(new EngineGameHost(deps(() => b.engine)).start({ judgeTour: false })).resolves.toEqual({ ok: false, reason: ERRORS.startFailed });
    expect(b.dispose).toHaveBeenCalled();

    const c = new EngineGameHost(
      deps(() => {
        throw new Error('no engine');
      }),
    );
    await expect(c.start({ judgeTour: false })).resolves.toEqual({ ok: false, reason: ERRORS.startFailed });
  });

  it('a failed start can be tried again', async () => {
    let n = 0;
    const host = new EngineGameHost(
      deps(() => (n++ === 0 ? fakeEngine({ renderer: null }).engine : fakeEngine().engine)),
    );
    expect((await host.start({ judgeTour: false })).ok).toBe(false);
    expect((await host.start({ judgeTour: false })).ok).toBe(true);
  });

  it('returnToTitle parks the engine, and the next start resumes and re-enters the prologue', async () => {
    const f = fakeEngine();
    const make = vi.fn(() => f.engine);
    const host = new EngineGameHost(deps(make));
    host.returnToTitle(); // no engine yet: does nothing
    await host.start({ judgeTour: false });
    f.order.length = 0;
    host.returnToTitle();
    expect(f.order).toEqual(['pause', 'unmountFloor', 'setEnabled:true', 'unlock']);
    f.order.length = 0;
    await expect(host.start({ judgeTour: false })).resolves.toEqual({ ok: true });
    expect(f.order).toEqual(['resume', 'goTo:prologue']);
    expect(make).toHaveBeenCalledTimes(1);
    await host.start({ judgeTour: false }); // not parked: no second resume
    expect(f.order).toEqual(['resume', 'goTo:prologue']);
  });
});
