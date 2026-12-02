// Processes the raw sound files in art-src/audio/ into public/assets/audio/ (same file names).
// Needs ffmpeg and ffprobe on the PATH. Nothing here is added to package.json.
//
//   node scripts/process-audio.mjs            process everything
//   node scripts/process-audio.mjs --analyze  only print what the raw files contain
//
// One-shots: silence trimmed at both ends, mono, 96 kbps MP3, about -20 LUFS (possession-sting and lever-pull: -17 LUFS).
// Loops: no trimming, stereo, 128 kbps MP3, about -30 LUFS, a gentle 8 kHz low-pass when the file has a lot of high
// frequency hiss, and the end crossfaded into the start so the loop repeats without a click.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = 'art-src/audio';
const OUT = 'public/assets/audio';

const LOOPS = new Set([
  'title-ambience-loop.mp3',
  'lab-ambience-loop.mp3',
  'corridor-drone-loop.mp3',
  'seance-ambience-loop.mp3',
  'breathing-loop.mp3',
]);
/** Integrated loudness targets in LUFS. */
const LOOP_LUFS = -24;
const ONE_SHOT_LUFS = -20;
/** Quieter one-shots that play often or together with other sounds. */
const QUIET = new Map([
  ['crimp.mp3', -30],
  ['spark-crackle.mp3', -27],
  ['wire-wrong.mp3', -26],
  ['strand-drop.mp3', -22],
]);
/** Loops with their own loudness target (LUFS). The lab loop holds the water drips, so it sits lower. */
const LOOP_TARGETS = new Map([['lab-ambience-loop.mp3', -27]]);
/** Loops that always get a low-pass, at this corner frequency (Hz), whatever the hiss check says. */
const LOWPASS_HZ = new Map([['lab-ambience-loop.mp3', 5000]]);
/** The two loudest sounds. The brief caps them at -16 LUFS, so the target keeps a margin. */
const LOUD = new Map([
  ['possession-sting.mp3', -17],
  ['lever-pull.mp3', -17],
]);
/** Highest sample peak allowed in the WAV before MP3 encoding (dBFS). MP3 adds a little overshoot. */
const ONE_SHOT_PEAK_DB = -2;
const LOOP_PEAK_DB = -3;
/** Loops get the 8 kHz low-pass when the band above 8 kHz is closer than this to the whole signal (dB, mean level). */
const HISS_THRESHOLD_DB = -35;
const LOOP_FADE_SECONDS = 1.5;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`${cmd} could not start: ${r.error.message}`);
  return r;
}

function ffmpeg(args) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args]);
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}\n${r.stderr}`);
  return r.stderr;
}

function probe(file) {
  const r = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=sample_rate,channels', '-of', 'json', file]);
  if (r.status !== 0) throw new Error(`ffprobe failed for ${file}\n${r.stderr}`);
  const j = JSON.parse(r.stdout);
  const s = j.streams[0];
  return { duration: Number(j.format.duration), sampleRate: Number(s.sample_rate), channels: Number(s.channels) };
}

/** Integrated loudness (LUFS), true peak (dBTP) and sample peak (dBFS) of a file. */
function measure(file) {
  const log = ffmpeg(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const num = (re) => {
    const m = summary.match(re);
    return m ? Number(m[1]) : null;
  };
  const lufs = num(/I:\s+(-?[\d.]+|-inf)\s+LUFS/);
  const truePeak = num(/Peak:\s+(-?[\d.]+|-inf)\s+dBFS/);
  const stats = ffmpeg(['-i', file, '-af', 'astats=metadata=0:reset=0', '-f', 'null', '-']);
  const overall = stats.slice(stats.lastIndexOf('Overall'));
  const m = overall.match(/Peak level dB:\s+(-?[\d.]+|-inf)/);
  return { lufs, truePeak, samplePeak: m ? Number(m[1]) : null };
}

/** Mean level in dB of the file, optionally after a filter. */
function meanDb(file, filter) {
  const log = ffmpeg(['-i', file, '-af', `${filter ? `${filter},` : ''}volumedetect`, '-f', 'null', '-']);
  const m = log.match(/mean_volume:\s+(-?[\d.]+) dB/);
  return m ? Number(m[1]) : -91;
}

const fmt = (v) => (v === null || v === undefined ? 'n/a' : Number(v).toFixed(1));

/** Decodes any input to 32 bit float WAV so every later step is lossless. */
function toWav(input, output, filter) {
  ffmpeg(['-i', input, ...(filter ? ['-af', filter] : []), '-c:a', 'pcm_f32le', output]);
}

function processOneShot(name, input, tmp) {
  const target = LOUD.get(name) ?? QUIET.get(name) ?? ONE_SHOT_LUFS;
  const trimmed = join(tmp, 'trimmed.wav');
  // Trim silence at the start, then reverse and trim again to cut the end. A few ms of fade removes the click at each cut.
  const silence = 'silenceremove=start_periods=1:start_duration=0:start_threshold=-55dB:detection=peak';
  toWav(
    input,
    trimmed,
    `aformat=channel_layouts=mono,${silence},afade=t=in:d=0.002,areverse,${silence},afade=t=in:d=0.008,areverse`,
  );
  const before = measure(trimmed);
  if (before.lufs === null || before.lufs < -69) throw new Error(`${name}: too short or too quiet to measure loudness`);
  let gain = target - before.lufs;
  let peakDb = ONE_SHOT_PEAK_DB;
  const shaped = join(tmp, 'shaped.wav');
  const dest = join(OUT, name);
  // MP3 encoding adds a little overshoot, so the encoded file is measured and the limiter ceiling is lowered until
  // its true peak stays below -1 dBTP.
  for (let attempt = 0; attempt < 4; attempt++) {
    const ceiling = 10 ** (peakDb / 20);
    for (let i = 0; i < 6; i++) {
      toWav(trimmed, shaped, `volume=${gain.toFixed(3)}dB,alimiter=limit=${ceiling.toFixed(4)}:attack=1:release=20:level=disabled`);
      const error = target - measure(shaped).lufs;
      if (Math.abs(error) < 0.2) break;
      gain += error;
    }
    ffmpeg(['-i', shaped, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', '-map_metadata', '-1', dest]);
    const tp = measure(dest).truePeak;
    if (tp === null || tp <= -1) break;
    peakDb -= tp + 1.5;
  }
  return { kind: 'one-shot', note: 'trimmed, mono 96k' };
}

function processLoop(name, input, tmp) {
  const raw = join(tmp, 'raw.wav');
  toWav(input, raw, 'aformat=channel_layouts=stereo');
  const info = probe(raw);
  const total = info.duration;
  const fade = Math.min(LOOP_FADE_SECONDS, total / 6);

  // Hiss check: how close is the band above 8 kHz to the whole signal?
  const hf = meanDb(raw, 'highpass=f=8000:poles=2') - meanDb(raw, '');
  const lowpassHz = LOWPASS_HZ.get(name) ?? 8000;
  const lowpass = LOWPASS_HZ.has(name) || hf > HISS_THRESHOLD_DB;
  const loopLufs = LOOP_TARGETS.get(name) ?? LOOP_LUFS;

  // Loop = middle part, then tail crossfaded into head. The last sample flows into the first one with no jump.
  const d = fade - 0.01;
  const graph = [
    '[0:a]asplit=3[a1][a2][a3]',
    `[a1]atrim=0:${fade},asetpts=PTS-STARTPTS[h]`,
    `[a2]atrim=${fade}:${total - fade},asetpts=PTS-STARTPTS[m]`,
    `[a3]atrim=${total - fade}:${total},asetpts=PTS-STARTPTS[t]`,
    `[t][h]acrossfade=d=${d}:c1=qsin:c2=qsin[x]`,
    '[m][x]concat=n=2:v=0:a=1[o]',
  ].join(';');
  const looped = join(tmp, 'looped.wav');
  const filtered = join(tmp, 'filtered.wav');
  ffmpeg(['-i', raw, '-filter_complex', lowpass ? `${graph};[o]lowpass=f=${lowpassHz}:poles=2[p]` : graph, '-map', lowpass ? '[p]' : '[o]', '-c:a', 'pcm_f32le', looped]);

  const before = measure(looped);
  const ceiling = 10 ** (LOOP_PEAK_DB / 20);
  let gain = loopLufs - before.lufs;
  for (let i = 0; i < 4; i++) {
    toWav(looped, filtered, `volume=${gain.toFixed(3)}dB,alimiter=limit=${ceiling.toFixed(4)}:attack=5:release=50:level=disabled`);
    const m = measure(filtered);
    const error = loopLufs - m.lufs;
    if (Math.abs(error) < 0.2) break;
    gain += error;
  }
  ffmpeg(['-i', filtered, '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', '-map_metadata', '-1', join(OUT, name)]);
  return { kind: 'loop', note: `${lowpass ? `low-pass ${lowpassHz / 1000}k` : 'no low-pass'} (hf ${fmt(hf)} dB), seam ${fade}s` };
}

function analyze(files) {
  console.log('file'.padEnd(28), 'sec'.padStart(6), 'ch'.padStart(3), 'rate'.padStart(6), 'LUFS'.padStart(7), 'TP'.padStart(6), 'hf dB'.padStart(7));
  for (const name of files) {
    const file = join(SRC, name);
    const p = probe(file);
    const m = measure(file);
    const hf = meanDb(file, 'highpass=f=8000:poles=2') - meanDb(file, '');
    console.log(name.padEnd(28), fmt(p.duration).padStart(6), String(p.channels).padStart(3), String(p.sampleRate).padStart(6), fmt(m.lufs).padStart(7), fmt(m.truePeak).padStart(6), fmt(hf).padStart(7));
  }
}

function main() {
  if (!existsSync(SRC)) throw new Error(`${SRC} does not exist`);
  const files = readdirSync(SRC).filter((f) => f.endsWith('.mp3')).sort();
  if (process.argv.includes('--analyze')) {
    analyze(files);
    return;
  }
  mkdirSync(OUT, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'frankenet-audio-'));
  const rows = [];
  let total = 0;
  try {
    for (const name of files) {
      const input = join(SRC, name);
      try {
        const info = LOOPS.has(name) ? processLoop(name, input, tmp) : processOneShot(name, input, tmp);
        const out = join(OUT, name);
        const m = measure(out);
        const p = probe(out);
        const size = statSync(out).size;
        total += size;
        rows.push({ name, ...info, size, seconds: p.duration, lufs: m.lufs, tp: m.truePeak, peak: m.samplePeak });
      } catch (err) {
        // A file that fails is copied unchanged so the game still has a sound, and the failure is reported.
        console.error(`SKIPPED ${name}: ${err instanceof Error ? err.message : String(err)}`);
        copyFileSync(input, join(OUT, name));
        total += statSync(join(OUT, name)).size;
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log('file'.padEnd(26), 'type'.padEnd(9), 'KB'.padStart(6), 'sec'.padStart(6), 'LUFS'.padStart(7), 'TP dB'.padStart(7), 'peak'.padStart(7), 'note');
  for (const r of rows) {
    console.log(r.name.padEnd(26), r.kind.padEnd(9), (r.size / 1024).toFixed(1).padStart(6), fmt(r.seconds).padStart(6), fmt(r.lufs).padStart(7), fmt(r.tp).padStart(7), fmt(r.peak).padStart(7), r.note);
  }
  console.log(`total ${(total / 1024 / 1024).toFixed(2)} MB`);
  if (total > 5 * 1024 * 1024) console.error('WARNING: total is over 5 MB');
}

main();
