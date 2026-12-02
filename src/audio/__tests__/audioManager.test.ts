import { afterEach, describe, expect, it } from 'vitest';
import { Door } from '../../engine/door';
import type { Collider } from '../../engine/registry';
import { AudioManager, BREATHING_RATE_RANGE, getAudio, playSfx, setAudioForTests, setBreathingRate } from '../index';
import { parseAudioSettings, AUDIO_DEFAULTS, AudioSettingsStore } from '../audioSettings';
import { LOOP_FOR, ONE_SHOT_NAMES, SOUND_SETS, soundUrl, type SoundName } from '../sounds';

type Call = readonly [kind: 'set' | 'ramp', value: number, time: number];

class FakeParam {
  value = 0;
  readonly calls: Call[] = [];
  setValueAtTime(v: number, t: number): FakeParam {
    this.value = v;
    this.calls.push(['set', v, t]);
    return this;
  }
  linearRampToValueAtTime(v: number, t: number): FakeParam {
    this.value = v;
    this.calls.push(['ramp', v, t]);
    return this;
  }
  setTargetAtTime(v: number): FakeParam {
    this.value = v;
    return this;
  }
  cancelScheduledValues(): FakeParam {
    return this;
  }
}

class FakeNode {
  connect(): void {}
  disconnect(): void {}
}
class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}
class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  readonly playbackRate = new FakeParam();
  started = 0;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  start(): void {
    this.started += 1;
  }
  stop(t?: number): void {
    this.stoppedAt = t ?? 0;
  }
}

class FakeContext {
  currentTime = 0;
  state = 'running';
  readonly destination = new FakeNode();
  readonly sources: FakeSource[] = [];
  readonly gains: FakeGain[] = [];
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createBufferSource(): FakeSource {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  createDynamicsCompressor(): FakeNode {
    return Object.assign(new FakeNode(), {
      threshold: new FakeParam(),
      knee: new FakeParam(),
      ratio: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam(),
    });
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
  decodeAudioData(data: ArrayBuffer): Promise<{ duration: number }> {
    // A one byte file stands for a file that is not audio (a dev server answering with its index.html, for example).
    return data.byteLength === 1 ? Promise.reject(new Error('cannot decode')) : Promise.resolve({ duration: 1 });
  }
}

const GOOD = new ArrayBuffer(16);
const NOT_AUDIO = new ArrayBuffer(1);

/** `files` maps a sound name to its bytes. A name that is not in the map is a missing file. */
function setup(files: Partial<Record<SoundName, ArrayBuffer | 'throw'>>): { audio: AudioManager; ctx: FakeContext; requested: string[] } {
  const ctx = new FakeContext();
  const requested: string[] = [];
  const audio = new AudioManager({
    createContext: () => ctx as unknown as AudioContext,
    storage: null,
    fetchBytes: (url) => {
      requested.push(url);
      const name = (Object.keys(files) as SoundName[]).find((n) => soundUrl(n) === url);
      const f = name ? files[name] : undefined;
      if (f === 'throw') return Promise.reject(new Error('network down'));
      return Promise.resolve(f ?? null);
    },
  });
  return { audio, ctx, requested };
}

afterEach(() => setAudioForTests(null));

describe('AudioManager: missing files', () => {
  it('skips a missing file, a failed request and a file that does not decode, and keeps the other sounds', async () => {
    const { audio, ctx } = setup({ 'ui-click': GOOD, 'door-rise': 'throw', crimp: NOT_AUDIO });
    audio.unlock();
    await expect(audio.preload(['ui-click', 'door-rise', 'crimp', 'strand-drop'])).resolves.toBeUndefined();

    expect([...audio.skipped].sort()).toEqual(['crimp', 'door-rise', 'strand-drop']);
    for (const name of ['door-rise', 'crimp', 'strand-drop'] as const) expect(() => audio.playSfx(name)).not.toThrow();
    expect(ctx.sources).toHaveLength(0); // nothing was played for the skipped sounds

    audio.playSfx('ui-click');
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0]?.started).toBe(1);
  });

  it('a whole floor set that is missing resolves and leaves the game working', async () => {
    const { audio } = setup({});
    audio.unlock();
    await expect(audio.preloadSet('finale')).resolves.toBeUndefined();
    expect(audio.skipped.length).toBe(SOUND_SETS.finale.length);
    expect(() => audio.setLoop('breathing-loop')).not.toThrow();
    await Promise.resolve();
    expect(audio.loop).toBeNull();
    expect(() => audio.setBreathingRate(1.2)).not.toThrow();
  });

  it('a missing loop fades the old loop out and plays nothing in its place', async () => {
    const { audio, ctx } = setup({ 'title-ambience-loop': GOOD });
    audio.unlock();
    await audio.preload(['title-ambience-loop', 'lab-ambience-loop']);
    audio.setLoop('title-ambience-loop');
    expect(audio.loop).toBe('title-ambience-loop');
    audio.setLoop('lab-ambience-loop'); // the file is missing
    await new Promise((r) => setTimeout(r, 0));
    expect(audio.loop).toBeNull();
    expect(ctx.sources[0]?.stoppedAt).not.toBeNull();
  });

  it('the game keeps working when no audio manager exists or the context cannot be created', () => {
    setAudioForTests(null);
    expect(() => playSfx('ui-click')).not.toThrow();
    expect(() => setBreathingRate(1.1)).not.toThrow();
    const broken = new AudioManager({
      createContext: () => {
        throw new Error('no audio device');
      },
      storage: null,
    });
    expect(() => broken.unlock()).not.toThrow();
    expect(broken.unlocked).toBe(false);
    expect(() => broken.playSfx('ui-click')).not.toThrow();
    expect(() => broken.setLoop('title-ambience-loop')).not.toThrow();
  });

  it('a door that rises still opens when every sound file is missing', async () => {
    const { audio } = setup({});
    audio.unlock();
    await audio.preloadSet('prologue');
    setAudioForTests(audio);
    const collider: Collider = { id: 'door', minX: 0, maxX: 1, minZ: 0, maxZ: 1, enabled: true };
    const mesh = { position: { y: 0 } };
    let opened = false;
    const door = new Door({
      name: 'door',
      collider,
      locked: false,
      exit: false,
      direction: 'up',
      mesh: mesh as never,
      drop: 3,
      onOpened: () => {
        opened = true;
      },
    });
    door.update(0);
    door.update(5);
    expect(opened).toBe(true);
    expect(mesh.position.y).toBe(3);
  });
});

describe('AudioManager: autoplay and loading', () => {
  it('plays nothing and creates no AudioContext before the first click', async () => {
    let created = 0;
    const ctx = new FakeContext();
    const audio = new AudioManager({
      createContext: () => {
        created += 1;
        return ctx as unknown as AudioContext;
      },
      fetchBytes: () => Promise.resolve(GOOD),
      storage: null,
    });
    audio.setLoop('title-ambience-loop');
    audio.playSfx('ui-click');
    const loading = audio.preload(['ui-click', 'title-ambience-loop']); // fetching is fine, decoding waits
    await Promise.resolve();
    expect(created).toBe(0);
    expect(ctx.sources).toHaveLength(0);

    audio.unlock();
    await loading;
    await new Promise((r) => setTimeout(r, 0));
    expect(created).toBe(1);
    expect(audio.loop).toBe('title-ambience-loop'); // the loop that was asked for before the click starts after it
    audio.playSfx('ui-click');
    expect(ctx.sources.filter((s) => !s.loop)).toHaveLength(1);
  });

  it('requests only the files of the set it was asked for', async () => {
    const { audio, requested } = setup({});
    await audio.preloadSet('title');
    expect(requested.sort()).toEqual([...SOUND_SETS.title].map(soundUrl).sort());
  });

  it('every file is in at least one set, and each floor set holds its own ambience loop', () => {
    const inSets = new Set(Object.values(SOUND_SETS).flat());
    for (const n of ONE_SHOT_NAMES) expect(inSets.has(n), n).toBe(true);
    for (const [place, loop] of Object.entries(LOOP_FOR)) expect(SOUND_SETS[place as keyof typeof SOUND_SETS]).toContain(loop);
  });
});

describe('AudioManager: loops', () => {
  it('crossfades with equal power, so the combined level never rises', async () => {
    const { audio, ctx } = setup({ 'lab-ambience-loop': GOOD, 'corridor-drone-loop': GOOD });
    audio.unlock();
    await audio.preload(['lab-ambience-loop', 'corridor-drone-loop']);
    audio.setLoop('lab-ambience-loop');
    audio.setLoop('corridor-drone-loop');

    expect(ctx.sources).toHaveLength(2);
    // gains[0..2] are master, ambience and effects. Then one gain per loop voice.
    const [, , , labGain, corridorGain] = ctx.gains;
    const ramps = (g: FakeGain | undefined): number[] => (g?.gain.calls ?? []).filter((c) => c[0] === 'ramp').map((c) => c[1]);
    const inn = ramps(corridorGain); // one fade in
    const out = ramps(labGain).slice(-inn.length); // the lab loop's own fade in came first, its fade out is the last part
    expect(out.length).toBeGreaterThan(4);
    expect(inn).toHaveLength(out.length);
    for (let i = 0; i < out.length; i++) {
      const power = (out[i] as number) ** 2 + (inn[i] as number) ** 2;
      expect(power).toBeLessThanOrEqual(1 + 1e-9);
      expect(power).toBeGreaterThan(0.9);
    }
    expect(out[out.length - 1]).toBeCloseTo(0, 6);
    expect(inn[inn.length - 1]).toBeCloseTo(1, 6);
    expect(ctx.sources[0]?.stoppedAt).not.toBeNull(); // the old loop is stopped after its fade
    expect(ctx.sources[1]?.loop).toBe(true);
  });

  it('keeps the old loop until the new file has loaded, then crossfades', async () => {
    const { audio } = setup({ 'lab-ambience-loop': GOOD, 'seance-ambience-loop': GOOD });
    audio.unlock();
    await audio.preload(['lab-ambience-loop']);
    audio.setLoop('lab-ambience-loop');
    audio.setLoop('seance-ambience-loop'); // not loaded yet
    expect(audio.loop).toBe('lab-ambience-loop');
    await new Promise((r) => setTimeout(r, 0));
    expect(audio.loop).toBe('seance-ambience-loop');
  });

  it('speeds up only the breathing loop, within its range', async () => {
    const { audio, ctx } = setup({ 'breathing-loop': GOOD, 'lab-ambience-loop': GOOD });
    audio.unlock();
    await audio.preload(['breathing-loop', 'lab-ambience-loop']);
    audio.setBreathingRate(5);
    audio.setLoop('breathing-loop');
    expect(ctx.sources[0]?.playbackRate.value).toBe(BREATHING_RATE_RANGE.max);
    audio.setBreathingRate(0.2);
    expect(ctx.sources[0]?.playbackRate.value).toBe(BREATHING_RATE_RANGE.min);
    audio.setLoop('lab-ambience-loop');
    audio.setBreathingRate(1.2);
    // The lab loop never gets a rate: the fake starts at 0 and nothing sets it.
    expect(ctx.sources[1]?.playbackRate.value).toBe(0);
  });

  it('getAudio returns one shared manager', () => {
    setAudioForTests(null);
    expect(getAudio()).toBe(getAudio());
  });
});

describe('AudioSettingsStore', () => {
  it('defaults to master 70, ambience 70, effects 80 and not muted', () => {
    const s = new AudioSettingsStore(null).get();
    expect(s).toEqual({ master: 0.7, ambience: 0.7, effects: 0.8, muted: false });
    expect(s).toEqual(AUDIO_DEFAULTS);
  });

  it('saves to storage and reads it back', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    new AudioSettingsStore(storage).set({ master: 0.2, muted: true });
    expect(new AudioSettingsStore(storage).get()).toEqual({ master: 0.2, ambience: 0.7, effects: 0.8, muted: true });
  });

  it('survives storage that throws on read and write', () => {
    const storage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const store = new AudioSettingsStore(storage);
    expect(store.get().master).toBe(0.7);
    expect(() => store.set({ effects: 0.1 })).not.toThrow();
    expect(store.get().effects).toBe(0.1);
  });

  it('ignores bad saved values and clamps new ones', () => {
    expect(parseAudioSettings('{"master":5,"ambience":"loud","effects":0.5,"muted":"yes"}')).toEqual({
      master: 0.7,
      ambience: 0.7,
      effects: 0.5,
      muted: false,
    });
    expect(parseAudioSettings('not json')).toEqual(AUDIO_DEFAULTS);
    const store = new AudioSettingsStore(null);
    store.set({ master: 3, ambience: -1 });
    expect(store.get().master).toBe(1);
    expect(store.get().ambience).toBe(0);
  });

  it('mute silences the master gain and unmute restores it', async () => {
    const { audio, ctx } = setup({});
    audio.unlock();
    const master = ctx.gains[0] as FakeGain;
    expect(master.gain.value).toBe(0.7);
    audio.settings.set({ muted: true });
    expect(master.gain.value).toBe(0);
    audio.settings.set({ muted: false });
    expect(master.gain.value).toBe(0.7);
  });
});
