import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ASSETS, bootAssetList } from '../../ui/assets';
import { boardLetterLayout, MAP_SIZE } from '../floor2/boardTop';
import { ART_FILES, FLOOR_TEXTURES, retintGeometry, tuneTexture, TILE_METRES } from '../shared/artTextures';

const PUBLIC = join(process.cwd(), 'public', 'assets');
const LIMIT = 300 * 1024;

/** Reads the width of a WebP file from its header (VP8, VP8L or VP8X). */
function webpWidth(file: string): number {
  const b = readFileSync(file);
  expect(b.toString('ascii', 0, 4)).toBe('RIFF');
  expect(b.toString('ascii', 8, 12)).toBe('WEBP');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return 1 + b.readUIntLE(24, 3);
  if (kind === 'VP8L') return 1 + (b.readUInt16LE(21) & 0x3fff);
  return b.readUInt16LE(26) & 0x3fff;
}

const TEXTURE_FILES = Object.values(ART_FILES).map((f) => join(PUBLIC, 'textures', f));
const SPRITE_FILES = Object.values(ASSETS.art.tarot).map((p) => join(process.cwd(), 'public', p));
const BG_FILES = [ASSETS.art.endingDawn, ASSETS.art.autopsy, ASSETS.art.grimoire, ASSETS.art.scroll].map((p) => join(process.cwd(), 'public', p));

describe('converted art files', () => {
  it('every texture, sprite and background is a WebP under 300 KB', () => {
    for (const f of [...TEXTURE_FILES, ...SPRITE_FILES, ...BG_FILES]) {
      expect(existsSync(f), f).toBe(true);
      expect(statSync(f).size, f).toBeLessThan(LIMIT);
      expect(webpWidth(f), f).toBeGreaterThan(0);
    }
  });

  it('textures are 1024 px and backgrounds at most 1920 px wide', () => {
    for (const f of TEXTURE_FILES) expect(webpWidth(f), f).toBe(1024);
    for (const f of BG_FILES) expect(webpWidth(f), f).toBeLessThanOrEqual(1920);
  });
});

describe('lazy loading', () => {
  it('no floor texture, card face or overlay picture is in the boot list', () => {
    const boot = bootAssetList(1920).join('\n');
    for (const f of Object.values(ART_FILES)) expect(boot).not.toContain(f);
    for (const p of [...Object.values(ASSETS.art.tarot), ASSETS.art.endingDawn, ASSETS.art.autopsy, ASSETS.art.grimoire, ASSETS.art.scroll]) {
      expect(boot).not.toContain(p);
    }
  });

  it('each floor lists its own files, and the flagstone is on all four', () => {
    expect(FLOOR_TEXTURES.prologue).toContain(ART_FILES.brick);
    expect(FLOOR_TEXTURES.floor1).toContain(ART_FILES.stone);
    expect(FLOOR_TEXTURES.floor2).toEqual(expect.arrayContaining([ART_FILES.wood, ART_FILES.map]));
    expect(FLOOR_TEXTURES.finale).toContain(ART_FILES.tile);
    for (const files of Object.values(FLOOR_TEXTURES)) expect(files).toContain(ART_FILES.flagstone);
    // A wall texture belongs to one floor only.
    for (const wall of [ART_FILES.brick, ART_FILES.stone, ART_FILES.wood, ART_FILES.tile, ART_FILES.map]) {
      expect(Object.values(FLOOR_TEXTURES).filter((files) => (files as readonly string[]).includes(wall))).toHaveLength(1);
    }
  });
});

describe('tuneTexture', () => {
  it('repeats, is sRGB, mipmapped and anisotropic, with one tile every 2 m', () => {
    const t = tuneTexture(new THREE.Texture());
    expect(t.wrapS).toBe(THREE.RepeatWrapping);
    expect(t.wrapT).toBe(THREE.RepeatWrapping);
    expect(t.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(t.generateMipmaps).toBe(true);
    expect(t.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(t.anisotropy).toBeGreaterThan(1);
    // The clayKit uv is 1.1 per metre, so one tile per 2 m is a repeat of 1 / (2 * 1.1).
    expect(TILE_METRES).toBe(2);
    expect(t.repeat.x).toBeCloseTo(1 / 2.2, 6);
    expect(t.repeat.y).toBeCloseTo(1 / 2.2, 6);
  });
});

describe('retintGeometry', () => {
  it('turns dark palette colours into a light tint that keeps their hue', () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const n = g.getAttribute('position').count;
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colours.set([0.02, 0.01, 0.04], i * 3); // a very dark purple
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    retintGeometry(g);
    const c = g.getAttribute('color');
    for (let i = 0; i < n; i++) {
      const [r, gr, b] = [c.getX(i), c.getY(i), c.getZ(i)];
      expect(Math.min(r, gr, b)).toBeGreaterThan(0.6);
      expect(Math.max(r, gr, b)).toBeLessThan(1.25);
      expect(b).toBeGreaterThan(r); // still leans purple
    }
  });

  it('leaves geometry without a colour attribute alone', () => {
    expect(() => retintGeometry(new THREE.PlaneGeometry(1, 1))).not.toThrow();
  });
});

describe('ouija board letters', () => {
  it('has A to Z once each, YES and NO, all inside the map', () => {
    const labels = boardLetterLayout();
    const letters = labels.map((l) => l.text).filter((t) => t.length === 1).sort().join('');
    expect(letters).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(labels.map((l) => l.text)).toEqual(expect.arrayContaining(['YES', 'NO']));
    for (const l of labels) {
      expect(Math.abs(l.x)).toBeLessThan(MAP_SIZE[0] / 2);
      expect(Math.abs(l.z)).toBeLessThan(MAP_SIZE[1] / 2);
      // On the border band, clear of the planchette's landing spots (|z| <= 0.55).
      expect(Math.abs(l.z)).toBeGreaterThan(0.6);
    }
  });
});
