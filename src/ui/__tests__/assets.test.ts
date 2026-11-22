import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { UI_CONFIG } from '../config';
import { ASSETS, PreloadCounter, backdropSources, bootAssetList, cursorCss, pickBackdrop, preloadAssets } from '../assets';

const RUNS = { numRuns: 200 };
const NAMES = ['title', 'loading'] as const;

describe('backdrop choice', () => {
  // Feature: ui-kit-and-title, Property 3: Backdrop choice follows the breakpoint
  it('Property 3: the 1280 file below the breakpoint, the 1920 file otherwise', () => {
    fc.assert(
      fc.property(fc.double({ min: -100, max: 10_000 }), fc.constantFrom(...NAMES), (w, name) => {
        const got = pickBackdrop(w, name);
        const expected = !Number.isNaN(w) && w < UI_CONFIG.breakpointPx ? ASSETS.backdrops[name].narrow : ASSETS.backdrops[name].wide;
        expect(got).toBe(expected);
      }),
      RUNS,
    );
  });

  it('Property 3: NaN and Infinity give the 1920 file', () => {
    for (const name of NAMES) {
      for (const w of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        expect(pickBackdrop(w, name)).toBe(ASSETS.backdrops[name].wide);
      }
    }
  });

  it('Property 3: the file never gets lower in resolution as the width grows', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 5000, noNaN: true }), fc.double({ min: 0, max: 5000, noNaN: true }), (a, b) => {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const rank = (p: string) => (p.includes('1920') ? 1 : 0);
        expect(rank(pickBackdrop(lo, 'title'))).toBeLessThanOrEqual(rank(pickBackdrop(hi, 'title')));
      }),
      RUNS,
    );
  });

  it('the breakpoint is 1400 pixels (requirement value)', () => {
    expect(UI_CONFIG.breakpointPx).toBe(1400);
    expect(pickBackdrop(1399, 'title')).toContain('1280');
    expect(pickBackdrop(1400, 'title')).toContain('1920');
  });

  it('the picture sources use a media query just below the breakpoint', () => {
    const s = backdropSources('title');
    expect(s.narrowMedia).toBe('(max-width: 1399px)');
    expect(s.narrow).toContain('1280');
    expect(s.wide).toContain('1920');
  });
});

describe('asset paths', () => {
  const publicPath = (url: string) => join(process.cwd(), 'public', ...url.split('/').filter(Boolean));

  it('every listed asset exists in public/assets, except the optional plate image', () => {
    const urls = [
      ...Object.values(ASSETS.buttons),
      ASSETS.logo,
      ASSETS.judgeTourSign,
      ...Object.values(ASSETS.badges),
      ASSETS.video.bootReveal.webm,
      ASSETS.video.bootReveal.mp4,
      ASSETS.video.titleStorm.webm,
      ASSETS.video.titleStorm.mp4,
      ASSETS.video.titlePoster,
      ASSETS.cursor,
      ASSETS.backdrops.title.narrow,
      ASSETS.backdrops.title.wide,
      ASSETS.backdrops.loading.narrow,
      ASSETS.backdrops.loading.wide,
    ];
    for (const u of urls) expect(existsSync(publicPath(u)), u).toBe(true);
  });

  it('the boot list has the poster first, then the loading backdrop, the logo, 3 buttons, the sign, 3 badges and the cursor', () => {
    const list = bootAssetList(1280);
    expect(list[0]).toBe(ASSETS.video.titlePoster);
    expect(list[1]).toBe(ASSETS.backdrops.loading.narrow);
    expect(list.length).toBe(1 + 1 + 1 + 3 + 1 + 3 + 1);
    expect(list.at(-1)).toBe(ASSETS.cursor);
    expect(new Set(list).size).toBe(list.length);
  });

  it('each title button is one webp image, and no hover or pressed file is referenced', () => {
    for (const src of Object.values(ASSETS.buttons)) expect(src).toMatch(/\/btn-[a-z]+\.webp$/);
    expect(new Set(Object.values(ASSETS.buttons)).size).toBe(3);
    const all = JSON.stringify(ASSETS);
    expect(all).not.toMatch(/-hover|-pressed/);
  });

  it('the cursor css uses the fingertip hotspot measured from the 64 px file (3, 1)', () => {
    expect(UI_CONFIG.cursor.hotspotX).toBe(3);
    expect(UI_CONFIG.cursor.hotspotY).toBe(1);
    expect(cursorCss()).toBe('url(/assets/ui/cursor-hand.png) 3 1, auto');
  });
});

describe('preload progress', () => {
  const ids = fc.uniqueArray(fc.string({ minLength: 1, maxLength: 8 }), { maxLength: 12 });

  // Feature: ui-kit-and-title, Property 11: Preload progress
  it('Property 11: progress stays in 0..1, never decreases and counts each id once', () => {
    fc.assert(
      fc.property(
        ids,
        fc.array(fc.tuple(fc.string({ minLength: 1, maxLength: 8 }), fc.boolean()), { maxLength: 40 }),
        (list, settles) => {
          const c = new PreloadCounter(list);
          let last = 0;
          const seen = new Set<string>();
          for (const [id, ok] of settles) {
            c.settle(id, ok);
            if (list.includes(id)) seen.add(id);
            expect(c.progress).toBeGreaterThanOrEqual(0);
            expect(c.progress).toBeLessThanOrEqual(1);
            expect(c.progress).toBeGreaterThanOrEqual(last);
            last = c.progress;
            expect(c.settled).toBe(seen.size);
            expect(c.done).toBe(seen.size === list.length);
            if (list.length > 0) expect(c.progress).toBe(c.settled / c.total);
          }
        },
      ),
      RUNS,
    );
  });

  it('Property 11: a failed asset counts as settled and is listed in failed', () => {
    const c = new PreloadCounter(['a', 'b']);
    c.settle('a', false);
    c.settle('a', true); // a repeat changes nothing
    c.settle('b', true);
    expect(c.done).toBe(true);
    expect(c.failed).toEqual(['a']);
  });

  it('Property 11: preloadAssets never rejects and ends done, whatever fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.string({ minLength: 1, maxLength: 6 }), { minLength: 1, maxLength: 10 }), fc.func(fc.boolean()), async (urls, failFn) => {
        const c = new PreloadCounter(urls);
        const order: string[] = [];
        await preloadAssets(urls, c, async (u) => {
          order.push(u);
          if (failFn(u)) throw new Error('nope');
        });
        expect(c.done).toBe(true);
        expect(c.progress).toBe(1);
        expect(order[0]).toBe(urls[0]); // the first url loads first
        expect(c.failed.length).toBe(urls.filter((u) => failFn(u)).length);
      }),
      RUNS,
    );
    warn.mockRestore();
  });

  it('an empty list is done at once', () => {
    const c = new PreloadCounter([]);
    expect(c.done).toBe(true);
    expect(c.progress).toBe(1);
  });
});
