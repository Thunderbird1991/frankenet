import type { StorageLike } from '../engine/sensitivity';
import { AudioSettingsStore, type AudioSettings } from './audioSettings';
import { SOUND_SETS, soundUrl, type LoopName, type SoundName, type SoundSetId } from './sounds';

/** Everything that touches the browser. Fakes in tests. */
export interface AudioDeps {
  /** Creates the one AudioContext. Called only inside the first user gesture. Null when Web Audio is missing. */
  createContext?: () => AudioContext | null;
  /** Fetches the bytes of one file. Null when the file is missing or the request fails. Must not reject. */
  fetchBytes?: (url: string) => Promise<ArrayBuffer | null>;
  storage?: StorageLike | null;
}

export interface PlayOptions {
  /** Playback rate, 1 is normal. Also changes pitch. */
  rate?: number;
}

/** Seconds a loop takes to fade in, and to fade out when the floor changes. Both run together as one crossfade. */
export const LOOP_FADE_SECONDS = 1.5;
/** The breathing loop speeds up at most this much when the update rate is high. */
export const BREATHING_RATE_RANGE = Object.freeze({ min: 1, max: 1.25 });

const FADE_STEPS = 16;
const SETTING_SMOOTH_SECONDS = 0.03;

interface LoopVoice {
  readonly name: LoopName;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

async function defaultFetchBytes(url: string): Promise<ArrayBuffer | null> {
  try {
    if (typeof fetch === 'undefined') return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

function defaultCreateContext(): AudioContext | null {
  const Ctor = typeof AudioContext === 'undefined' ? undefined : AudioContext;
  return Ctor ? new Ctor() : null;
}

/**
 * The game's audio. One AudioContext, created in the first user gesture, so nothing plays before the first click.
 *
 *   loops, effects -> ambience bus, effects bus -> master gain -> compressor (limiter) -> speakers
 *
 * A missing or broken file is skipped without a message to the player: the sound is simply not played.
 * Files are fetched when their sound set is requested (a floor's set is requested with that floor's chunk) and
 * decoded after the first click, because decoding needs the AudioContext.
 */
export class AudioManager {
  readonly settings: AudioSettingsStore;

  private readonly createContext: () => AudioContext | null;
  private readonly fetchBytes: (url: string) => Promise<ArrayBuffer | null>;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private isUnlocked = false;
  private waiters: Array<() => void> = [];

  private readonly bytes = new Map<SoundName, Promise<ArrayBuffer | null>>();
  private readonly decoding = new Map<SoundName, Promise<AudioBuffer | null>>();
  private readonly buffers = new Map<SoundName, AudioBuffer>();
  private readonly missing = new Set<SoundName>();

  private wanted: LoopName | null = null;
  private wantedFade: number = LOOP_FADE_SECONDS;
  private current: LoopVoice | null = null;
  private breathingRate: number = BREATHING_RATE_RANGE.min;
  private readonly unsubscribe: () => void;

  constructor(deps: AudioDeps = {}) {
    this.createContext = deps.createContext ?? defaultCreateContext;
    this.fetchBytes = deps.fetchBytes ?? defaultFetchBytes;
    this.settings = new AudioSettingsStore(deps.storage ?? null);
    this.unsubscribe = this.settings.subscribe((s) => this.applySettings(s));
  }

  /** True once the first gesture created the AudioContext. */
  get unlocked(): boolean {
    return this.isUnlocked;
  }

  /** The names of files that could not be loaded. They are skipped for the rest of the session. */
  get skipped(): readonly SoundName[] {
    return [...this.missing];
  }

  /** The shared context after the first gesture, else null. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** The bus UI sounds should connect to, else null before the first gesture. */
  get effectsOutput(): AudioNode | null {
    return this.effectsBus;
  }

  /** Call inside a click or key handler. Safe to call many times. Never throws. */
  unlock(): void {
    if (this.isUnlocked) {
      this.resumeContext();
      return;
    }
    try {
      const ctx = this.createContext();
      if (!ctx) return;
      this.ctx = ctx;
      this.buildGraph(ctx);
      this.isUnlocked = true;
      this.resumeContext();
    } catch {
      this.ctx = null;
      this.isUnlocked = false;
      return; // no audio, the game stays silent
    }
    const waiting = this.waiters;
    this.waiters = [];
    for (const fn of waiting) fn();
    this.applyLoop();
  }

  /** Starts fetching a set of files. Resolves when every file has loaded or been skipped. Never rejects. */
  async preloadSet(id: SoundSetId): Promise<void> {
    await this.preload(SOUND_SETS[id]);
  }

  async preload(names: readonly SoundName[]): Promise<void> {
    await Promise.all(names.map((n) => this.load(n)));
  }

  /** Plays a one-shot. Does nothing before the first click, or when the file is not loaded or is missing. */
  playSfx(name: SoundName, opts: PlayOptions = {}): void {
    const ctx = this.ctx;
    const bus = this.effectsBus;
    const buffer = this.buffers.get(name);
    if (!this.isUnlocked || !ctx || !bus || !buffer) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      if (opts.rate !== undefined && Number.isFinite(opts.rate) && opts.rate > 0) src.playbackRate.value = opts.rate;
      src.connect(bus);
      src.onended = () => {
        try {
          src.disconnect();
        } catch {
          // Already disconnected.
        }
      };
      src.start();
    } catch {
      // A sound must never break the game.
    }
  }

  /**
   * Sets the ambience loop. The new loop fades in while the old one fades out, with equal power curves, so the
   * total level does not rise during the change. `null` fades the loop out. Before the first click, or while the
   * file is still loading, the loop starts as soon as it can.
   */
  setLoop(name: LoopName | null, fadeSeconds: number = LOOP_FADE_SECONDS): void {
    this.wanted = name;
    this.wantedFade = fadeSeconds;
    this.applyLoop();
  }

  /** The loop that is playing or fading in, for tests and the debug overlay. */
  get loop(): LoopName | null {
    return this.current?.name ?? null;
  }

  /** Speeds the breathing loop up a little. `rate` is clamped to BREATHING_RATE_RANGE. Other loops are not affected. */
  setBreathingRate(rate: number): void {
    if (!Number.isFinite(rate)) return;
    this.breathingRate = Math.min(BREATHING_RATE_RANGE.max, Math.max(BREATHING_RATE_RANGE.min, rate));
    const v = this.current;
    const ctx = this.ctx;
    if (v && ctx && v.name === 'breathing-loop') {
      try {
        v.source.playbackRate.setTargetAtTime(this.breathingRate, ctx.currentTime, 0.5);
      } catch {
        // Keep the old rate.
      }
    }
  }

  dispose(): void {
    this.unsubscribe();
    this.wanted = null;
    try {
      this.current?.source.stop();
    } catch {
      // Already stopped.
    }
    this.current = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.isUnlocked = false;
    void ctx?.close?.().catch(() => undefined);
  }

  // ---- loading ----

  private load(name: SoundName): Promise<AudioBuffer | null> {
    const have = this.buffers.get(name);
    if (have) return Promise.resolve(have);
    let p = this.decoding.get(name);
    if (!p) {
      p = this.fetchAndDecode(name);
      this.decoding.set(name, p);
    }
    return p;
  }

  private async fetchAndDecode(name: SoundName): Promise<AudioBuffer | null> {
    try {
      let bytes = this.bytes.get(name);
      if (!bytes) {
        bytes = this.fetchBytes(soundUrl(name)).catch(() => null);
        this.bytes.set(name, bytes);
      }
      const data = await bytes;
      if (!data || data.byteLength === 0) return this.skip(name);
      await this.whenUnlocked(); // decoding needs the AudioContext, which exists only after the first click
      const ctx = this.ctx;
      if (!ctx) return this.skip(name);
      // decodeAudioData detaches the buffer it is given, so it gets a copy.
      const buffer = await ctx.decodeAudioData(data.slice(0));
      this.buffers.set(name, buffer);
      return buffer;
    } catch {
      return this.skip(name); // a file that does not decode is the same as a missing file
    }
  }

  private skip(name: SoundName): null {
    this.missing.add(name);
    return null;
  }

  private whenUnlocked(): Promise<void> {
    if (this.isUnlocked) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  // ---- graph and settings ----

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    const ambience = ctx.createGain();
    const effects = ctx.createGain();
    // The limiter: a fast compressor with a high ratio. The files are normalised well below it, so it only acts on
    // a sudden spike (several sounds on top of each other, or a loud master volume).
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    ambience.connect(master);
    effects.connect(master);
    master.connect(limiter);
    limiter.connect(ctx.destination);
    this.master = master;
    this.ambienceBus = ambience;
    this.effectsBus = effects;
    const s = this.settings.get();
    master.gain.value = s.muted ? 0 : s.master;
    ambience.gain.value = s.ambience;
    effects.gain.value = s.effects;
  }

  private applySettings(s: Readonly<AudioSettings>): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.ambienceBus || !this.effectsBus) return;
    try {
      const t = ctx.currentTime;
      this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, SETTING_SMOOTH_SECONDS);
      this.ambienceBus.gain.setTargetAtTime(s.ambience, t, SETTING_SMOOTH_SECONDS);
      this.effectsBus.gain.setTargetAtTime(s.effects, t, SETTING_SMOOTH_SECONDS);
    } catch {
      // Keep the old levels.
    }
  }

  private resumeContext(): void {
    try {
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    } catch {
      // Stays suspended: silent.
    }
  }

  // ---- loops ----

  private applyLoop(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isUnlocked) return;
    const name = this.wanted;
    if ((this.current?.name ?? null) === name) return;
    if (name === null) {
      this.fadeOut(this.current, this.wantedFade);
      this.current = null;
      return;
    }
    const buffer = this.buffers.get(name);
    if (!buffer) {
      // Not decoded yet. The old loop keeps playing until the new one is ready, then they crossfade.
      void this.load(name).then((b) => {
        if (this.wanted !== name) return;
        if (b) this.applyLoop();
        else {
          this.fadeOut(this.current, this.wantedFade); // the file is missing: silence, not the wrong loop
          this.current = null;
        }
      });
      return;
    }
    this.startVoice(name, buffer, this.wantedFade);
  }

  private startVoice(name: LoopName, buffer: AudioBuffer, fade: number): void {
    const ctx = this.ctx;
    const bus = this.ambienceBus;
    if (!ctx || !bus) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      if (name === 'breathing-loop') source.playbackRate.value = this.breathingRate;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain);
      gain.connect(bus);
      source.start();
      this.ramp(gain.gain, 0, 1, fade, 'in');
      this.fadeOut(this.current, fade);
      this.current = { name, source, gain };
    } catch {
      // No loop. The game stays silent.
    }
  }

  private fadeOut(voice: LoopVoice | null, seconds: number): void {
    const ctx = this.ctx;
    if (!voice || !ctx) return;
    try {
      this.ramp(voice.gain.gain, voice.gain.gain.value, 0, seconds, 'out');
      voice.source.onended = () => {
        try {
          voice.source.disconnect();
          voice.gain.disconnect();
        } catch {
          // Already disconnected.
        }
      };
      voice.source.stop(ctx.currentTime + Math.max(0, seconds) + 0.05);
    } catch {
      // Already stopped.
    }
  }

  /**
   * An equal power fade from `from` to `to`. 'in' follows sin, 'out' follows cos, so a fade out and a fade in
   * that run together keep the combined power constant (the sum of the squares is 1 at every point).
   */
  private ramp(param: AudioParam, from: number, to: number, seconds: number, kind: 'in' | 'out'): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    if (!(seconds > 0)) {
      param.setValueAtTime(to, now);
      return;
    }
    param.setValueAtTime(from, now);
    for (let i = 1; i <= FADE_STEPS; i++) {
      const p = i / FADE_STEPS;
      const k = kind === 'in' ? Math.sin((p * Math.PI) / 2) : 1 - Math.cos((p * Math.PI) / 2);
      param.linearRampToValueAtTime(from + (to - from) * k, now + seconds * p);
    }
  }
}
