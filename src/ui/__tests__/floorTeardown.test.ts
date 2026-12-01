// When a floor unloads, every HUD element it added is gone. Real Floor1Ui and Floor2Ui on a minimal fake DOM,
// and a real SceneManager, so the F3 floor buttons (engine.goTo) and normal play take the same path.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EngineEvents } from '../../engine/events';
import { Registry } from '../../engine/registry';
import { SceneManager } from '../../engine/sceneManager';
import { StopMotionClock } from '../../engine/stopMotion';
import { stubFloor, CountingTarget, ResourceTracker } from '../../engine/__tests__/helpers/stubFloors';
import { Floor1Controller } from '../../floors/floor1/controller';
import type { Floor1Deps, Floor1VisualsPort } from '../../floors/floor1/deps';
import { createFloor1 } from '../../floors/floor1';
import { Floor1Ui } from '../floor1/floor1Ui';
import { Floor2Ui } from '../floor2/floor2Ui';

class FakeEl {
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  className = '';
  id = '';
  hidden = false;
  disabled = false;
  type = '';
  innerHTML = '';
  dataset: Record<string, string> = {};
  private text = '';
  private readonly attrs = new Map<string, string>();
  constructor(readonly tagName: string) {}
  get textContent(): string {
    return this.text;
  }
  set textContent(v: string) {
    this.text = v;
    for (const c of this.children) c.parent = null;
    this.children = [];
  }
  append(...nodes: Array<FakeEl | string>): void {
    for (const n of nodes) if (typeof n !== 'string') this.appendChild(n);
  }
  appendChild(n: FakeEl): FakeEl {
    n.remove();
    n.parent = this;
    this.children.push(n);
    return n;
  }
  replaceChildren(...nodes: FakeEl[]): void {
    for (const c of this.children) c.parent = null;
    this.children = [];
    this.append(...nodes);
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  focus(): void {}
  all(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
}

function makeDom() {
  const overlay = new FakeEl('div');
  const doc = { createElement: (t: string) => new FakeEl(t) } as unknown as Document;
  return { overlay, doc, get: () => overlay as unknown as HTMLElement };
}

const classes = (root: FakeEl): string[] => root.all().map((e) => e.className);

const CARD = { hop: 3, address: '203.0.113.9', asnText: 'AS64500', rttText: '12.0 ms', state: 'steady', stateText: 'Steady' } as never;

function floor1Deps(ui: Floor1Ui): Floor1Deps {
  return {
    now: () => 0,
    wallNow: () => 0,
    traceroute: { get: () => new Promise(() => undefined) }, // never answers: the floor stays in its loading state
    subtitles: { show: async () => {}, clear: () => {} },
    flashMode: () => 'pulse',
    reducedMotion: () => false,
    judgeTour: () => false,
    ui,
    engine: { suspendInput: () => {}, resumeInput: () => {} },
    navigation: { returnToTitle: () => {} },
  } as unknown as Floor1Deps;
}

describe('floor teardown removes the HUD of the floor', () => {
  it('Floor1Controller.dispose removes the badge, the target buttons and the hop card', () => {
    const dom = makeDom();
    const ui = new Floor1Ui(dom.get, dom.doc);
    const visuals = new Proxy({}, { get: () => () => {} }) as unknown as Floor1VisualsPort;
    const ctl = new Floor1Controller(floor1Deps(ui), visuals);
    ctl.mount();
    ui.showHopCard(CARD);
    ui.announce('Hop 3');
    const before = classes(dom.overlay);
    expect(before).toContain('fn-floor1-hud');
    expect(before).toContain('fn-floor1-choice');
    expect(before).toContain('fn-floor1-card');

    ctl.dispose();
    expect(dom.overlay.children).toHaveLength(0);
    expect(dom.overlay.all()).toHaveLength(0);
  });

  it('a Floor 2 HUD shown after Floor 1 is disposed has none of the Floor 1 elements', () => {
    const dom = makeDom();
    const ui1 = new Floor1Ui(dom.get, dom.doc);
    ui1.setHud({ badge: 'LIVE', target: '1.1.1.1', capturedAt: null, notice: null, loadingText: null });
    ui1.showHopCard(CARD);
    ui1.dispose();

    const ui2 = new Floor2Ui(dom.get, dom.doc);
    ui2.setHud({
      badge: 'HISTORICAL_GHOST',
      label: 'AS812 (ROGERS-COMMUNICATIONS), 2022-07-08 08:40 UTC',
      capturedAt: '2026-12-01T14:20:47.476Z',
      candles: [],
      loadingText: null,
      mistakes: 0,
    });
    const names = classes(dom.overlay);
    expect(names.some((c) => c.includes('fn-floor2'))).toBe(true);
    expect(names.filter((c) => c.includes('fn-floor1'))).toEqual([]);
    ui2.dispose();
    expect(dom.overlay.all()).toHaveLength(0);
  });

  it('switching floors through the SceneManager (the F3 buttons use the same goTo) leaves no Floor 1 HUD', async () => {
    const dom = makeDom();
    const ui1 = new Floor1Ui(dom.get, dom.doc);
    const tracker = new ResourceTracker();
    const target = new CountingTarget();
    const recipe = { geometries: 0, materials: 0, textures: 0, objects: 0, listeners: 0 };
    const manager = new SceneManager({
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      clock: new StopMotionClock(),
      registry: new Registry(),
      events: new EngineEvents(),
      dev: false,
      floors: {
        floor1: () => createFloor1(floor1Deps(ui1)),
        floor2: () => stubFloor('floor2', recipe, tracker, target),
      },
    });

    expect((await manager.goTo('floor1')).ok).toBe(true);
    expect(classes(dom.overlay)).toContain('fn-floor1-hud');

    expect((await manager.goTo('floor2')).ok).toBe(true);
    expect(dom.overlay.all()).toHaveLength(0);

    // And again, to be sure the same Ui object comes back clean for a second mount.
    expect((await manager.goTo('floor1')).ok).toBe(true);
    expect(classes(dom.overlay)).toContain('fn-floor1-hud');
    manager.unmountCurrent();
    expect(dom.overlay.all()).toHaveLength(0);
  });
});
