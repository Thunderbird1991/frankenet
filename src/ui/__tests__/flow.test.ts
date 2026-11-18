import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { UI_CONFIG } from '../config';
import { AppFlow, type Ports, type StartResult } from '../flow';
import { initialState, parseTourParam, reduce } from '../screenState';
import { ERRORS, FAREWELL } from '../strings';

const RUNS = { numRuns: 200 };

interface Fake {
  ports: Ports;
  calls: string[];
  startArgs: Array<{ judgeTour: boolean }>;
}

function fake(opts: { start?: () => Promise<StartResult>; throwOn?: string } = {}): Fake {
  const calls: string[] = [];
  const startArgs: Array<{ judgeTour: boolean }> = [];
  const maybeThrow = (name: string) => {
    if (opts.throwOn === name) throw new Error(`${name} failed`);
  };
  const ports: Ports = {
    showScreen: (id) => {
      calls.push(`show:${id}`);
      maybeThrow('show');
    },
    smear: {
      cover: async () => {
        calls.push('cover');
        maybeThrow('cover');
      },
      reveal: async () => {
        calls.push('reveal');
        maybeThrow('reveal');
      },
    },
    game: {
      start: async (a) => {
        calls.push('game.start');
        startArgs.push(a);
        return opts.start ? opts.start() : { ok: true };
      },
      returnToTitle: () => {
        calls.push('game.returnToTitle');
      },
    },
    wait: async (s) => {
      calls.push(`wait:${s}`);
    },
  };
  return { ports, calls, startArgs };
}

const onTitle = () => reduce(initialState(), { type: 'boot-done' });
const inGame = () => ({ ...onTitle(), screen: 'game' as const });

describe('AppFlow from the game', () => {
  it('returnToTitle covers, parks the game, shows the title and reveals', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, inGame());
    await flow.returnToTitle();
    expect(f.calls).toEqual(['cover', 'game.returnToTitle', 'show:title', 'reveal']);
    expect(flow.state.screen).toBe('title');
    expect(flow.state.busy).toBe(false);
  });

  it('openPossessedFromGame covers, parks the game, shows the placeholder and reveals', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, inGame());
    await flow.openPossessedFromGame();
    expect(f.calls).toEqual(['cover', 'game.returnToTitle', 'show:possessed-placeholder', 'reveal']);
    expect(flow.state.screen).toBe('possessed-placeholder');
  });

  it('both do nothing and clear busy when the port fails or the screen is not the game', async () => {
    const f = fake({ throwOn: 'cover' });
    const flow = new AppFlow(f.ports, inGame());
    await flow.returnToTitle();
    expect(flow.state.busy).toBe(false);
    const g = fake();
    const onTitleFlow = new AppFlow(g.ports, onTitle());
    await onTitleFlow.returnToTitle();
    expect(g.calls).toEqual([]);
  });
});

describe('AppFlow', () => {
  // Feature: ui-kit-and-title, Property 12: START and QUIT flow order
  it('Property 12: START runs cover, loading, game.start, then game and reveal when the game starts', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, onTitle());
    await flow.startExorcism();
    expect(f.calls).toEqual(['cover', 'show:loading-game', 'game.start', 'show:game', 'reveal']);
    expect(flow.state.screen).toBe('game');
    expect(flow.state.busy).toBe(false);
  });

  it('Property 12: START returns to the title with a notice when the game does not start, whatever the reason', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1 }), async (reason) => {
        const f = fake({ start: async () => ({ ok: false, reason }) });
        const flow = new AppFlow(f.ports, onTitle());
        await flow.startExorcism();
        expect(f.calls).toEqual(['cover', 'show:loading-game', 'game.start', 'show:title', 'reveal']);
        expect(flow.state).toMatchObject({ screen: 'title', notice: reason, busy: false });
      }),
      RUNS,
    );
  });

  it('Property 12: a game.start that throws is a failure, not a stuck loading screen', async () => {
    const f = fake({
      start: async () => {
        throw new Error('boom');
      },
    });
    const flow = new AppFlow(f.ports, onTitle());
    await flow.startExorcism();
    expect(flow.state).toMatchObject({ screen: 'title', notice: ERRORS.startFailed, busy: false });
    expect(f.calls.at(-1)).toBe('reveal');
  });

  it('Property 12: busy is cleared when any port throws, and the state is never left on the loading screen', async () => {
    for (const throwOn of ['cover', 'show', 'reveal']) {
      const f = fake({ throwOn });
      const flow = new AppFlow(f.ports, onTitle());
      await expect(flow.startExorcism()).resolves.toBeUndefined();
      expect(flow.state.busy, throwOn).toBe(false);
      expect(flow.state.screen, throwOn).not.toBe('loading-game');
    }
    for (const run of ['quit', 'openPossessed'] as const) {
      const f = fake({ throwOn: 'cover' });
      const flow = new AppFlow(f.ports, onTitle());
      await expect(flow[run]()).resolves.toBeUndefined();
      expect(flow.state.busy).toBe(false);
    }
  });

  it('Property 12: QUIT shows the farewell, holds, then returns to the title through the smear', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, onTitle());
    await flow.quit();
    expect(f.calls).toEqual([
      'cover', 'show:farewell', 'reveal', `wait:${UI_CONFIG.quit.holdSeconds}`, 'cover', 'show:title', 'reveal',
    ]);
    expect(flow.state).toMatchObject({ screen: 'title', busy: false });
  });

  it('Property 12: POSSESSED and BACK each run cover, show, reveal', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, onTitle());
    await flow.openPossessed();
    expect(f.calls).toEqual(['cover', 'show:possessed-placeholder', 'reveal']);
    expect(flow.state.screen).toBe('possessed-placeholder');
    f.calls.length = 0;
    await flow.back();
    expect(f.calls).toEqual(['cover', 'show:title', 'reveal']);
    expect(flow.state.screen).toBe('title');
  });

  it('Property 12: a second action started while busy runs no port call', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, onTitle());
    const first = flow.startExorcism();
    await Promise.all([flow.quit(), flow.openPossessed(), flow.startExorcism()]);
    await first;
    expect(f.calls.filter((c) => c === 'game.start').length).toBe(1);
    expect(f.calls).toEqual(['cover', 'show:loading-game', 'game.start', 'show:game', 'reveal']);
  });

  it('Property 12: actions that do not fit the current screen run nothing', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, onTitle());
    await flow.back(); // not on the placeholder
    expect(f.calls).toEqual([]);
    await flow.startExorcism();
    f.calls.length = 0;
    await flow.startExorcism(); // already in the game
    await flow.quit();
    expect(f.calls).toEqual([]);
  });

  it('Property 12: game.start receives the judge tour flag of the state', async () => {
    for (const tour of [true, false]) {
      const f = fake();
      const flow = new AppFlow(f.ports, reduce(initialState({ judgeTour: tour }), { type: 'boot-done' }));
      await flow.startExorcism();
      expect(f.startArgs).toEqual([{ judgeTour: tour }]);
    }
  });

  it('START passes the flag on after a ?tour=1 load and after the toggle is switched off', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, reduce(initialState({ judgeTour: parseTourParam('?tour=1') }), { type: 'boot-done' }));
    flow.dispatch({ type: 'toggle-tour' });
    flow.dispatch({ type: 'toggle-tour' });
    await flow.startExorcism();
    expect(f.startArgs).toEqual([{ judgeTour: true }]);
  });

  it('the farewell text is exactly "The Doctor will wait."', () => {
    expect(FAREWELL).toBe('The Doctor will wait.');
  });

  it('boot shows the boot screen, waits for the preload, then shows the title with no smear', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports);
    let preloaded = false;
    await flow.boot(async () => {
      preloaded = true;
    });
    expect(preloaded).toBe(true);
    expect(f.calls).toEqual(['show:boot', 'show:title']);
    expect(flow.state).toMatchObject({ screen: 'title', busy: false });
  });

  it('boot still opens the title when the preload throws', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports);
    await flow.boot(async () => {
      throw new Error('assets');
    });
    expect(flow.state.screen).toBe('title');
  });

  it('subscribers see the screen and busy change together, and can unsubscribe', async () => {
    const f = fake();
    const flow = new AppFlow(f.ports, onTitle());
    const seen: string[] = [];
    const off = flow.subscribe((s) => seen.push(`${s.screen}:${s.busy}`));
    await flow.openPossessed();
    expect(seen[0]).toBe('possessed-placeholder:true');
    expect(seen.at(-1)).toBe('possessed-placeholder:false');
    off();
    const n = seen.length;
    await flow.back();
    expect(seen.length).toBe(n);
  });
});
