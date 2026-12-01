// Escape closes the Tarot card overlay, and E at the side table reopens it. Test doubles only: no real telemetry is shown.
import { describe, expect, it } from 'vitest';
import type { SignalSeries } from '../../../adapters/ioda';
import { FLOOR2_CONFIG } from '../config';
import { Floor2Controller } from '../controller';
import type { CardView, Floor2Deps, Floor2UiPort, Floor2VisualsPort, OutageCase } from '../deps';

const EVENT_START = 1_000_000;
const STEP = 300;

/** A hand-built series for tests only. Nothing here is shown to a player as telemetry. */
function series(datasource: SignalSeries['datasource'], values: number[]): SignalSeries {
  return {
    datasource,
    entityType: 'asn',
    entityCode: '1',
    entityName: 'TEST',
    fromS: EVENT_START - 12 * 3600,
    untilS: EVENT_START + 3 * 3600,
    stepS: STEP,
    values,
  } as unknown as SignalSeries;
}

function fakeUi() {
  const calls: string[] = [];
  const state: { shown: CardView[] | null; dismiss: (() => void) | undefined } = { shown: null, dismiss: undefined };
  const ui: Floor2UiPort = {
    setHud: () => {},
    showCards: (cards, _onPick, onDismiss) => {
      calls.push('show');
      state.shown = [...cards];
      state.dismiss = onDismiss;
    },
    hideCards: () => {
      calls.push('hide');
      state.shown = null;
    },
    announce: (t) => void calls.push(`announce:${t}`),
    showUnavailable: () => {},
    hideUnavailable: () => {},
    dispose: () => {},
  };
  return { ui, calls, state };
}

describe('Floor 2 card overlay: Escape and reopen', () => {
  it('Escape closes the overlay, resumes input, and E at the side table reopens it', async () => {
    const { ui, calls, state } = fakeUi();
    const input: string[] = [];
    const bgp = series('bgp', []);
    const c: OutageCase = {
      entityType: 'asn',
      entityCode: '1',
      entityName: 'TEST',
      eventStartS: EVENT_START,
      bgp,
      probing: bgp,
      telescope: bgp,
      decision: { verdict: 'firewall', bgp: { pct: 100, drop: 0 }, probing: { pct: 10, drop: 0.9 }, telescope: null } as unknown as OutageCase['decision'],
      provenance: { badge: 'HISTORICAL_GHOST', source: 'test double', capturedAt: '2000-01-01T00:00:00.000Z' },
      ghost: null,
      unscoredLesson: false,
    };
    const deps = {
      now: () => 0,
      wallNow: () => 0,
      signals: { events: async () => ({ ok: false }), trio: async () => ({}) },
      ghosts: { load: async () => c, loadFacebookLesson: async () => null },
      subtitles: { show: async () => {}, clear: () => {} },
      reducedMotion: () => false,
      judgeTour: () => false,
      ui,
      engine: { suspendInput: () => void input.push('suspend'), resumeInput: () => void input.push('resume') },
      navigation: { returnToTitle: () => {} },
    } as unknown as Floor2Deps;
    const visuals = new Proxy({}, { get: () => () => {} }) as unknown as Floor2VisualsPort;

    const ctl = new Floor2Controller(deps, visuals, FLOOR2_CONFIG);
    ctl.mount();
    for (let i = 0; i < 20 && ctl.phase === 'loading'; i++) await Promise.resolve();
    expect(ctl.phase).toBe('sliding');
    ctl.tick(0);
    ctl.tick(FLOOR2_CONFIG.slide.seconds * 1000 + 1);
    expect(ctl.phase).toBe('choosing');
    expect(state.shown).not.toBeNull();

    state.dismiss?.();
    expect(state.shown).toBeNull();
    expect(input).toEqual(['suspend', 'resume']);
    expect(calls.some((x) => x.startsWith('announce:'))).toBe(true);

    ctl.reopenCards();
    expect(state.shown).not.toBeNull();
    ctl.reopenCards(); // already open: no second overlay
    expect(calls.filter((x) => x === 'show')).toHaveLength(2);
    expect(input).toEqual(['suspend', 'resume', 'suspend']);
    ctl.dispose();
  });
});
