import * as THREE from 'three';
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {AfterimagePass} from 'three/examples/jsm/postprocessing/AfterimagePass.js';
import {OutputPass} from 'three/examples/jsm/postprocessing/OutputPass.js';
import type {LyricLine, ProjectData, VisualSettings} from '../types';
import {
  CINEMA_FONTS,
  CINEMA_GLYPH_SCALE,
  createCinemaWord,
  disposeCinemaWord,
  ensureCinemaFonts,
  getCinemaFontSync,
  normalizeCinemaFont,
  setCinemaSideColors,
  type CinemaFont,
  type CinemaFontId,
  type CinemaWordObject,
} from './cinemaText';

export {CINEMA_FONTS};
export type {CinemaFontId};

export type CinemaColorTheme = 'energy' | 'neon' | 'violet' | 'gold';

export const CINEMA_COLOR_THEMES: Array<{id: CinemaColorTheme; label: string}> = [
  {id: 'energy', label: 'Energiya (sovuq ↔ iliq)'},
  {id: 'neon', label: 'Neon (moviy ↔ pushti)'},
  {id: 'violet', label: 'Binafsha (siyohrang)'},
  {id: 'gold', label: 'Oltin (iliq)'},
];

export function normalizeCinemaTheme(value: unknown): CinemaColorTheme {
  if (value === 'neon' || value === 'violet' || value === 'gold' || value === 'energy') return value;
  return 'energy';
}

// ============================================================
// Small math helpers (all deterministic, time-driven)
// ============================================================

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function easeInCubic(t: number): number {
  const c = clamp01(t);
  return c * c * c;
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutBounce(t: number): number {
  const c = clamp01(t);
  const n1 = 7.5625;
  const d1 = 2.75;
  if (c < 1 / d1) return n1 * c * c;
  if (c < 2 / d1) {
    const c2 = c - 1.5 / d1;
    return n1 * c2 * c2 + 0.75;
  }
  if (c < 2.5 / d1) {
    const c2 = c - 2.25 / d1;
    return n1 * c2 * c2 + 0.9375;
  }
  const c2 = c - 2.625 / d1;
  return n1 * c2 * c2 + 0.984375;
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothPulse(x: number, start: number, end: number): number {
  if (x <= start || x >= end) return 0;
  const t = (x - start) / (end - start);
  return Math.sin(t * Math.PI);
}

// ============================================================
// Palettes
// ============================================================

interface PalettePair {
  sideA: string;
  sideB: string;
  rimA: string;
  rimB: string;
  nebulaA: string;
  nebulaB: string;
  flare: string;
  dust: string;
  floor: string;
  fog: string;
}

const CALM_PALETTE: PalettePair = {
  sideA: '#18e3d8',
  sideB: '#6d4dff',
  rimA: '#2be8e0',
  rimB: '#7c5cff',
  nebulaA: '#17d3d6',
  nebulaB: '#5c49f0',
  flare: '#e8f4ff',
  dust: '#a6efff',
  floor: '#05060f',
  fog: '#030418',
};

const WARM_PALETTE: PalettePair = {
  sideA: '#ff2fd0',
  sideB: '#ff8a1f',
  rimA: '#ff45cf',
  rimB: '#ff9838',
  nebulaA: '#ff3fc8',
  nebulaB: '#ff8a2a',
  flare: '#fff0c8',
  dust: '#ffd7a8',
  floor: '#0b050b',
  fog: '#12030f',
};

const NEON_PALETTE: PalettePair = {
  sideA: '#16d9ff',
  sideB: '#ff2bd6',
  rimA: '#2ff0ff',
  rimB: '#ff39df',
  nebulaA: '#19cfe8',
  nebulaB: '#e02bd0',
  flare: '#ffe6f5',
  dust: '#b8f0ff',
  floor: '#05060f',
  fog: '#050318',
};

const VIOLET_PALETTE: PalettePair = {
  sideA: '#7d5cff',
  sideB: '#34d6ff',
  rimA: '#9b7bff',
  rimB: '#4fe0ff',
  nebulaA: '#5b52ff',
  nebulaB: '#27c8e8',
  flare: '#e8e6ff',
  dust: '#c9c6ff',
  floor: '#06050f',
  fog: '#05021a',
};

const GOLD_PALETTE: PalettePair = {
  sideA: '#ffb347',
  sideB: '#ff6a00',
  rimA: '#ffd27a',
  rimB: '#ff8a2a',
  nebulaA: '#ffc46b',
  nebulaB: '#d97a1e',
  flare: '#fff1c4',
  dust: '#ffe0b0',
  floor: '#0a0705',
  fog: '#120802',
};

interface CinemaPalette {
  sideA: THREE.Color;
  sideB: THREE.Color;
  rimA: THREE.Color;
  rimB: THREE.Color;
  nebulaA: THREE.Color;
  nebulaB: THREE.Color;
  flare: THREE.Color;
  dust: THREE.Color;
  floor: THREE.Color;
  fog: THREE.Color;
}

function mixPalette(a: PalettePair, b: PalettePair, t: number): CinemaPalette {
  // Named colors multiply scalar t via simple hex mix to avoid string parsing each frame
  const mixHex = (ha: string, hb: string) => {
    const ca = new THREE.Color(ha);
    const cb = new THREE.Color(hb);
    ca.lerp(cb, clamp01(t));
    return ca;
  };
  return {
    sideA: mixHex(a.sideA, b.sideA),
    sideB: mixHex(a.sideB, b.sideB),
    rimA: mixHex(a.rimA, b.rimA),
    rimB: mixHex(a.rimB, b.rimB),
    nebulaA: mixHex(a.nebulaA, b.nebulaA),
    nebulaB: mixHex(a.nebulaB, b.nebulaB),
    flare: mixHex(a.flare, b.flare),
    dust: mixHex(a.dust, b.dust),
    floor: mixHex(a.floor, b.floor),
    fog: mixHex(a.fog, b.fog),
  };
}

// Palette cache: rebuilt only when theme or strong bucket changes noticeably
let paletteCache: {key: string; value: CinemaPalette} | null = null;

function getPalette(theme: CinemaColorTheme, strong: number): CinemaPalette {
  const bucket = Math.round(strong * 20) / 20;
  const key = `${theme}:${bucket}`;
  if (paletteCache && paletteCache.key === key) return paletteCache.value;
  let value: CinemaPalette;
  if (theme === 'energy') {
    value = mixPalette(CALM_PALETTE, WARM_PALETTE, bucket);
  } else if (theme === 'neon') {
    value = mixPalette(NEON_PALETTE, WARM_PALETTE, bucket * 0.35);
  } else if (theme === 'violet') {
    value = mixPalette(VIOLET_PALETTE, NEON_PALETTE, bucket * 0.3);
  } else {
    value = mixPalette(GOLD_PALETTE, WARM_PALETTE, bucket * 0.4);
  }
  paletteCache = {key, value};
  return value;
}

// ============================================================
// Song energy analysis (bass / beats / loudness envelope)
// ============================================================

interface CinemaEnergyProfile {
  key: string;
  rate: number;
  energy: Float32Array;
  bass: Float32Array;
  beat: Float32Array;
}

let energyProfile: CinemaEnergyProfile | null = null;
const ENERGY_RATE = 50;

export function cinemaEnergyKey(
  project: Pick<ProjectData, 'id' | 'audioName' | 'duration'>
): string {
  return `${project.id}|${project.audioName || ''}|${Math.round((project.duration || 0) * 100)}`;
}

function normalizeEnvelope(arr: Float32Array): void {
  const copy = Array.from(arr);
  copy.sort((a, b) => a - b);
  const p = copy[Math.floor(copy.length * 0.95)] || copy[copy.length - 1] || 1;
  const scale = p > 1e-5 ? 1 / p : 0;
  for (let i = 0; i < arr.length; i += 1) arr[i] = clamp01(arr[i] * scale);
}

export function setCinemaEnergyFromBuffer(buffer: AudioBuffer, key: string): void {
  if (!buffer || buffer.length === 0) return;
  if (energyProfile && energyProfile.key === key) return;

  const sr = buffer.sampleRate || 44100;
  const hop = Math.max(1, Math.floor(sr / ENERGY_RATE));
  const total = Math.max(1, Math.floor(buffer.length / hop));
  const loud = new Float32Array(total);
  const bass = new Float32Array(total);
  const onset = new Float32Array(total);

  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const lpCoef = 1 - Math.exp((-2 * Math.PI * 140) / sr);
  let lp = 0;
  let prevLoud = 0;

  for (let w = 0; w < total; w += 1) {
    const s0 = w * hop;
    const s1 = Math.min(buffer.length, s0 + hop);
    let sum = 0;
    let bsum = 0;
    const n = Math.max(1, s1 - s0);
    for (let i = s0; i < s1; i += 1) {
      const x = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
      sum += x * x;
      lp += (x - lp) * lpCoef;
      bsum += lp * lp;
    }
    const r = Math.sqrt(sum / n);
    const b = Math.sqrt(bsum / n);
    loud[w] = r;
    bass[w] = b;
    onset[w] = Math.max(0, r - prevLoud);
    prevLoud = prevLoud * 0.78 + r * 0.22;
  }

  normalizeEnvelope(loud);
  normalizeEnvelope(bass);
  normalizeEnvelope(onset);

  const energy = new Float32Array(total);
  const beat = new Float32Array(total);
  let env = 0;
  for (let i = 0; i < total; i += 1) {
    const target = clamp01(loud[i] * 0.5 + bass[i] * 0.34 + onset[i] * 0.55);
    env = target > env ? env + (target - env) * 0.55 : env * 0.93 + target * 0.07;
    energy[i] = clamp01(env);
    beat[i] = clamp01(Math.max(0, onset[i] - 0.12) * 1.5);
  }

  energyProfile = {key, rate: ENERGY_RATE, energy, bass, beat};
}

interface EnergySample {
  energy: number;
  bass: number;
  beat: number;
}

function sampleEnergy(t: number): EnergySample {
  const prof = energyProfile;
  if (!prof) {
    // Deterministic calm fallback until the audio profile is ready
    return {
      energy: 0.3 + 0.1 * Math.sin(t * 0.7 + 1.2),
      bass: 0.24,
      beat: 0,
    };
  }
  const n = prof.energy.length;
  const x = t * prof.rate;
  const i0 = clamp(Math.floor(x), 0, n - 1);
  const i1 = Math.min(n - 1, i0 + 1);
  const f = clamp01(x - i0);
  return {
    energy: lerp(prof.energy[i0], prof.energy[i1], f),
    bass: lerp(prof.bass[i0], prof.bass[i1], f),
    beat: lerp(prof.beat[i0], prof.beat[i1], f),
  };
}

async function decodeAudioUrlToBuffer(url: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    const Ctor =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor();
    try {
      return await ctx.decodeAudioData(arr);
    } finally {
      ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

// ============================================================
// Phrases & timing (word-synced, 1-3 words per phrase, per-line cameras)
// ============================================================

interface PhraseWord {
  text: string;
  start: number;
  end: number;
  key: boolean;
}

interface CinemaPhrase {
  id: string;
  lineIdx: number;
  phraseIdxInLine: number;
  preset: number; // 0..7 camera preset index
  inType: number; // 0..4 word entrance animation
  words: PhraseWord[];
  start: number;
  outStart: number;
  outDur: number;
  seed: number;
  seedHash: number;
  totalEnd: number;
}

interface PhraseCache {
  linesRef: LyricLine[];
  keyWordsKey: string;
  duration: number;
  phrases: CinemaPhrase[];
}

let phraseCache: PhraseCache | null = null;

const AUTO_KEY_ROLES = new Set(['accent', 'keyword', 'argument']);

function buildPhrases(lines: LyricLine[], settings: VisualSettings, duration: number): CinemaPhrase[] {
  const userKeys = (settings.cinemaKeyWords || []).map((w) => w.toLowerCase());
  const keyWordsKey = userKeys.join(',');

  if (
    phraseCache &&
    phraseCache.linesRef === lines &&
    phraseCache.keyWordsKey === keyWordsKey &&
    phraseCache.duration === duration
  ) {
    return phraseCache.phrases;
  }

  const sorted = [...lines].sort((a, b) => a.start - b.start);
  const phrases: CinemaPhrase[] = [];
  const projectSeed = hashStr(
    sorted.map((l) => `${l.start.toFixed(2)}:${l.rawText || ''}`).join('|').slice(0, 400)
  );

  // Camera preset per line, never the same twice in a row
  const linePresets: number[] = [];
  let prevPreset = -1;
  for (let i = 0; i < sorted.length; i += 1) {
    let preset = Math.floor(hash01(i * 7.13 + projectSeed * 0.017 + 3.7) * 8);
    if (preset === prevPreset) {
      preset = (preset + 1 + Math.floor(hash01(i * 3.71 + 9.1) * 7)) % 8;
      if (preset === prevPreset) preset = (preset + 1) % 8;
    }
    linePresets.push(preset);
    prevPreset = preset;
  }

  for (let li = 0; li < sorted.length; li += 1) {
    const line = sorted[li];
    const tokens = [...(line.tokens || [])]
      .filter((tk) => (tk.text || '').trim().length > 0)
      .sort((a, b) => a.start - b.start);
    if (tokens.length === 0) continue;

    const lineStart = Number.isFinite(line.start) ? line.start : tokens[0].start;
    const lineEnd = Number.isFinite(line.end) ? line.end : tokens[tokens.length - 1].end;

    interface Group {
      tokens: typeof tokens;
      start: number;
      end: number;
    }
    const groups: Group[] = [];
    let cur: typeof tokens = [];
    let curChars = 0;
    for (const tk of tokens) {
      const prev = cur[cur.length - 1];
      const textLen = (tk.text || '').trim().length;
      const gap = prev ? tk.start - prev.end : 0;
      if (
        cur.length > 0 &&
        (cur.length >= 3 || curChars + textLen > 18 || gap > 0.55)
      ) {
        groups.push({tokens: cur, start: cur[0].start, end: cur[cur.length - 1].end});
        cur = [];
        curChars = 0;
      }
      cur.push(tk);
      curChars += textLen + 1;
    }
    if (cur.length > 0) {
      groups.push({tokens: cur, start: cur[0].start, end: cur[cur.length - 1].end});
    }

    for (let gi = 0; gi < groups.length; gi += 1) {
      const g = groups[gi];
      const phraseStart = Math.max(0, Number.isFinite(g.start) ? g.start : lineStart);
      const phraseEnd = Math.max(phraseStart + 0.25, Number.isFinite(g.end) ? g.end : phraseStart + 0.8);

      // Determine the key/largest word in this phrase for automatic gold highlighting
      let longestIdx = -1;
      let longestLen = 0;
      g.tokens.forEach((tk, idx) => {
        const len = (tk.text || '').trim().length;
        if (len > longestLen) {
          longestLen = len;
          longestIdx = idx;
        }
      });

      const words: PhraseWord[] = g.tokens.map((tk, idx) => {
        const clean = (tk.text || '').trim();
        const lower = clean.toLowerCase();
        const explicitKey = userKeys.length > 0 ? userKeys.includes(lower) : false;
        const autoKey =
          userKeys.length === 0 &&
          (AUTO_KEY_ROLES.has(tk.role) || (idx === longestIdx && longestLen >= 5));
        return {
          text: clean,
          start: Math.max(0, Number.isFinite(tk.start) ? tk.start : phraseStart),
          end: Math.max(phraseStart + 0.1, Number.isFinite(tk.end) ? tk.end : phraseEnd),
          key: explicitKey || autoKey,
        };
      });

      const phraseSeed = hash01((li + 1) * 13.7 + gi * 7.3 + projectSeed * 0.001);
      const phrase: CinemaPhrase = {
        id: `${line.id}_${gi}_${phraseStart.toFixed(2)}`,
        lineIdx: li,
        phraseIdxInLine: gi,
        preset: linePresets[li],
        inType: Math.floor(hash01(phraseSeed * 31.7 + 5.3) * 5) % 5,
        words,
        start: phraseStart,
        outStart: phraseEnd,
        outDur: 0.38,
        seed: phraseSeed,
        seedHash: hashStr(`${phraseStart.toFixed(2)}:${words.map((w) => w.text).join(' ')}`),
        totalEnd: phraseEnd + 0.38,
      };
      phrases.push(phrase);
    }
  }

  phraseCache = {linesRef: lines, keyWordsKey, duration, phrases};
  return phrases;
}

function findPhraseAt(phrases: CinemaPhrase[], t: number): CinemaPhrase | null {
  for (let i = 0; i < phrases.length; i += 1) {
    const ph = phrases[i];
    if (ph.start > t + 0.2) break;
    if (t < ph.start - 0.04 || t >= ph.totalEnd) continue;
    const next = phrases[i + 1];
    if (next && t >= next.start - 0.04) continue;
    return ph;
  }
  return null;
}

// ============================================================
// Three.js scene
// ============================================================

interface StarLayer {
  points: THREE.Points;
  material: THREE.PointsMaterial;
  maxCount: number;
  speed: number;
}

interface NebulaSprite {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  scale: number;
  phase: number;
  warm: boolean;
}

interface CinemaEngine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer | null;
  bloom: UnrealBloomPass | null;
  afterimage: AfterimagePass | null;
  width: number;
  height: number;
  starLayers: StarLayer[];
  dust: THREE.Points;
  dustMat: THREE.PointsMaterial;
  dustMax: number;
  nebula: NebulaSprite[];
  floor: THREE.Mesh;
  floorMat: THREE.MeshStandardMaterial;
  hemi: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  rimCyan: THREE.PointLight;
  rimMagenta: THREE.PointLight;
  rimWarm: THREE.PointLight;
  glowTex: THREE.Texture;
  glowMaterials: THREE.SpriteMaterial[];
  flashes: THREE.Sprite[];
  flashMats: THREE.SpriteMaterial[];
  vignette: THREE.Mesh;
  envRT: THREE.WebGLRenderTarget | null;
  activeStrong: number;
}

let engine: CinemaEngine | null = null;
let engineFailed = false;

function makeGlowTexture(inner = 0.2): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(inner, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeVignetteTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(
      size * 0.5,
      size * 0.47,
      size * 0.3,
      size * 0.5,
      size * 0.5,
      size * 0.78
    );
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.72, 'rgba(0,0,0,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNebulaTexture(seed: number): THREE.Texture {
  const size = 160;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'lighter';
    const rand = mulberry32(seed);
    for (let i = 0; i < 7; i += 1) {
      const cx = size * (0.32 + rand() * 0.36);
      const cy = size * (0.32 + rand() * 0.36);
      const r = size * (0.14 + rand() * 0.16);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(255,255,255,${(0.42 + rand() * 0.24).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(255,255,255,${(0.16 + rand() * 0.12).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    // Soft circular mask so the sprite quad never shows a hard rectangular edge
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    mask.addColorStop(0, 'rgba(0,0,0,1)');
    mask.addColorStop(0.7, 'rgba(0,0,0,0.85)');
    mask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ensureEngine(): CinemaEngine | null {
  if (engine) return engine;
  if (engineFailed) return null;
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      // Scene is rendered through EffectComposer render targets (no MSAA there),
      // so disabling default-framebuffer AA keeps the final blit fast on phones.
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x02010a, 1);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x02010a);
    scene.fog = new THREE.FogExp2(0x030418, 0.022);

    const camera = new THREE.PerspectiveCamera(38, 9 / 16, 0.1, 200);
    camera.position.set(0, 0.4, 7);
    scene.add(camera);

    // Light vignette lives in WebGL (camera-attached overlay) so preview and the
    // direct WebGL export path look identical with zero extra 2D canvas work.
    const vignetteMat = new THREE.MeshBasicMaterial({
      map: makeVignetteTexture(),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    vignetteMat.fog = false;
    const vignette = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), vignetteMat);
    vignette.position.set(0, 0, -1);
    vignette.renderOrder = 90;
    vignette.frustumCulled = false;
    camera.add(vignette);

    let envRT: THREE.WebGLRenderTarget | null = null;
    try {
      // Small procedural studio scene -> environment map for subtle reflections on faces/floor
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x0a0718);
      const envBox = new THREE.BoxGeometry(1, 1, 1);
      const envLights: Array<[number, [number, number, number], [number, number, number]]> = [
        [0xa8f2ee, [-4, 1, -3], [5, 3, 1]],
        [0xffc2ef, [4, 0, -3], [5, 3, 1]],
        [0xfff4e2, [0, 5, 3], [6, 2, 1]],
        [0x9c90ff, [0, -5, 0], [8, 1, 8]],
      ];
      for (const [color, pos, scale] of envLights) {
        const panel = new THREE.Mesh(
          envBox,
          new THREE.MeshBasicMaterial({color})
        );
        panel.position.set(pos[0], pos[1], pos[2]);
        panel.scale.set(scale[0], scale[1], scale[2]);
        envScene.add(panel);
      }
      const pmrem = new THREE.PMREMGenerator(renderer);
      envRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;
      pmrem.dispose();
      envBox.dispose();
    } catch {
      envRT = null;
    }

    const glowTex = makeGlowTexture(0.22);

    // Three parallax star layers (seeded, deterministic)
    const starLayers: StarLayer[] = [];
    const layerConfigs = [
      {count: 940, size: 0.2, opacity: 0.88, spread: 26, zNear: -86, zFar: -22, speed: 0.004},
      {count: 540, size: 0.28, opacity: 0.94, spread: 18, zNear: -42, zFar: -8, speed: 0.009},
      {count: 230, size: 0.42, opacity: 1, spread: 12, zNear: -11, zFar: 5, speed: 0.016},
    ];
    layerConfigs.forEach((cfg, layerIdx) => {
      const rand = mulberry32(1337 + layerIdx * 977);
      const positions = new Float32Array(cfg.count * 3);
      const colors = new Float32Array(cfg.count * 3);
      for (let i = 0; i < cfg.count; i += 1) {
        positions[i * 3] = (rand() - 0.5) * cfg.spread * 2;
        positions[i * 3 + 1] = (rand() - 0.5) * cfg.spread * 2.4;
        positions[i * 3 + 2] = lerp(cfg.zFar, cfg.zNear, rand());
        const tint = rand();
        const color = new THREE.Color().setHSL(
          tint < 0.55 ? 0.58 : tint < 0.82 ? 0.76 : 0.12,
          0.62,
          0.8 + rand() * 0.2
        );
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const material = new THREE.PointsMaterial({
        size: cfg.size,
        map: glowTex,
        transparent: true,
        opacity: cfg.opacity,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      });
      material.fog = false;
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      scene.add(points);
      starLayers.push({points, material, maxCount: cfg.count, speed: cfg.speed});
    });

    // Fine drifting dust near the camera
    const dustMax = 220;
    const dustPositions = new Float32Array(dustMax * 3);
    const dustRand = mulberry32(4242);
    for (let i = 0; i < dustMax; i += 1) {
      dustPositions[i * 3] = (dustRand() - 0.5) * 16;
      dustPositions[i * 3 + 1] = (dustRand() - 0.5) * 20;
      dustPositions[i * 3 + 2] = -2 + dustRand() * 10;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.055,
      map: glowTex,
      transparent: true,
      opacity: 0.42,
      color: 0xbfe4ff,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    dustMat.fog = false;
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.frustumCulled = false;
    scene.add(dust);

    // Nebula fog sprites (deep background) — spread deliberately across the frame
    const nebula: NebulaSprite[] = [];
    const nebRand = mulberry32(9001);
    const nebTexA = makeNebulaTexture(101);
    const nebTexB = makeNebulaTexture(202);
    const nebulaSpots: Array<{x: number; y: number; z: number; scale: number; warm: boolean}> = [
      {x: -4.8, y: 4.2, z: -22, scale: 20, warm: false},
      {x: 4.6, y: 3.4, z: -24, scale: 22, warm: true},
      {x: -4.2, y: -4.4, z: -20, scale: 21, warm: true},
      {x: 4.4, y: -4.0, z: -26, scale: 23, warm: false},
      {x: 0.2, y: 6.2, z: -32, scale: 27, warm: false},
      {x: -0.6, y: -5.8, z: -30, scale: 25, warm: true},
      {x: 0, y: 0.3, z: -38, scale: 34, warm: false},
    ];
    for (let i = 0; i < nebulaSpots.length; i += 1) {
      const spot = nebulaSpots[i];
      const material = new THREE.SpriteMaterial({
        map: spot.warm ? nebTexB : nebTexA,
        color: 0xffffff,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      material.fog = false;
      const sprite = new THREE.Sprite(material);
      sprite.position.set(spot.x, spot.y, spot.z);
      sprite.scale.set(spot.scale, spot.scale, 1);
      sprite.renderOrder = 1;
      scene.add(sprite);
      nebula.push({
        sprite,
        material,
        baseX: spot.x,
        baseY: spot.y,
        baseZ: spot.z,
        scale: spot.scale,
        phase: nebRand() * Math.PI * 2,
        warm: spot.warm,
      });
    }

    // Reflective floor (shown only in some camera presets)
    const floorGeo = new THREE.PlaneGeometry(90, 90);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x03040c,
      roughness: 0.4,
      metalness: 0.88,
      envMapIntensity: 0.16,
      transparent: true,
      opacity: 0,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.3;
    floor.visible = false;
    scene.add(floor);

    // Lights: cream key, cyan + magenta rim, warm fill
    const hemi = new THREE.HemisphereLight(0xfff0e2, 0x16101f, 0.38);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.8);
    keyLight.position.set(2.4, 3.2, 4.5);
    scene.add(keyLight);
    const rimCyan = new THREE.PointLight(0x2be8e0, 4.2, 26, 1.6);
    rimCyan.position.set(-4.2, -1.4, -2.2);
    scene.add(rimCyan);
    const rimMagenta = new THREE.PointLight(0xff45cf, 4.2, 26, 1.6);
    rimMagenta.position.set(4.2, 1.1, -2.2);
    scene.add(rimMagenta);
    const rimWarm = new THREE.PointLight(0xff9a3c, 1.6, 20, 1.8);
    rimWarm.position.set(0.4, -2.4, 2.4);
    scene.add(rimWarm);

    // Key word flash sprites (placed behind the letters, never covering them)
    const flashes: THREE.Sprite[] = [];
    const flashMats: THREE.SpriteMaterial[] = [];
    for (let i = 0; i < 4; i += 1) {
      const material = new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xfff0c8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      material.fog = false;
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 2;
      scene.add(sprite);
      flashes.push(sprite);
      flashMats.push(material);
    }

    let composer: EffectComposer | null = null;
    let bloom: UnrealBloomPass | null = null;
    let afterimage: AfterimagePass | null = null;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(8, 8), 0.55, 0.62, 0.78);
      composer.addPass(bloom);
      afterimage = new AfterimagePass(0.62);
      composer.addPass(afterimage);
      composer.addPass(new OutputPass());
    } catch {
      composer = null;
      bloom = null;
      afterimage = null;
    }

    engine = {
      renderer,
      scene,
      camera,
      composer,
      bloom,
      afterimage,
      width: 0,
      height: 0,
      starLayers,
      dust,
      dustMat,
      dustMax,
      nebula,
      floor,
      floorMat,
      hemi,
      keyLight,
      rimCyan,
      rimMagenta,
      rimWarm,
      glowTex,
      glowMaterials: [],
      flashes,
      flashMats,
      vignette,
      envRT,
      activeStrong: 0.3,
    };
    setCinemaSideColors(getPalette('energy', 0.3).sideA, getPalette('energy', 0.3).sideB);
    return engine;
  } catch {
    engineFailed = true;
    return null;
  }
}

// ============================================================
// Phrase runtime meshes & shatter particles
// ============================================================

interface RuntimeWord {
  obj: CinemaWordObject;
  baseX: number;
  seed: number;
  word: PhraseWord;
}

interface PhraseRuntime {
  key: string;
  phraseId: string;
  root: THREE.Group;
  words: RuntimeWord[];
  totalWidth: number;
  burst: THREE.Points | null;
  burstMat: THREE.PointsMaterial | null;
  burstBase: Float32Array | null;
  burstVel: Float32Array | null;
  burstCount: number;
}

const runtimeCache = new Map<string, PhraseRuntime>();
const RUNTIME_CACHE_LIMIT = 18;
let runtimeFontKey = '';

function clearRuntimeCache(): void {
  for (const rt of runtimeCache.values()) {
    for (const wr of rt.words) disposeCinemaWord(wr.obj);
    if (rt.burst) {
      rt.burst.removeFromParent();
      rt.burst.geometry.dispose();
      rt.burstMat?.dispose();
    }
    rt.root.removeFromParent();
  }
  runtimeCache.clear();
  for (const gh of ghostRuntimeCache.values()) {
    for (const wr of gh.words) disposeCinemaWord(wr.obj);
    gh.root.removeFromParent();
  }
  ghostRuntimeCache.clear();
}

function getPhraseRuntime(
  eng: CinemaEngine,
  phrase: CinemaPhrase,
  primaryId: CinemaFontId,
  primary: CinemaFont,
  fallback: CinemaFont,
  particleAmount: number
): PhraseRuntime | null {
  const fontKey = `${primaryId}:${phrase.id}`;
  if (runtimeFontKey && !runtimeFontKey.startsWith(primaryId + ':')) {
    clearRuntimeCache();
  }
  runtimeFontKey = fontKey;

  const existing = runtimeCache.get(fontKey);
  if (existing) return existing;

  const root = new THREE.Group();
  const words: RuntimeWord[] = [];
  let totalWidth = 0;
  const gap = 0.36;

  for (let i = 0; i < phrase.words.length; i += 1) {
    const w = phrase.words[i];
    const kind = w.key ? 'key' : 'normal';
    const obj = createCinemaWord(w.text, primaryId, primary, fallback, kind, w.key);
    if (!obj) continue;
    words.push({
      obj,
      baseX: 0,
      seed: hash01(phrase.seed * 41 + i * 9.7),
      word: w,
    });
    obj.group.userData.wordIndex = i;
    root.add(obj.group);
    const effectiveWidth = obj.width * (w.key ? 1.16 : 1);
    totalWidth += effectiveWidth + (words.length > 1 ? gap : 0);
  }

  if (words.length === 0) {
    return null;
  }

  // Center layout: x positions relative to phrase center (key words are 16% larger)
  let cursor = -totalWidth / 2;
  for (let i = 0; i < words.length; i += 1) {
    const wr = words[i];
    const effectiveWidth = wr.obj.width * (wr.word.key ? 1.16 : 1);
    wr.baseX = cursor + effectiveWidth / 2;
    wr.obj.group.position.set(wr.baseX, 0, 0);
    cursor += effectiveWidth + gap;
  }

  // Shatter particle system (reused when a word exits with particle shatter)
  const burstCount = Math.max(24, Math.round(42 + particleAmount * 70));
  const burstBase = new Float32Array(burstCount * 3);
  const burstVel = new Float32Array(burstCount * 3);
  const rand = mulberry32(Math.floor(phrase.seedHash) + 17);
  const halfW = Math.max(0.4, totalWidth / 2);
  for (let i = 0; i < burstCount; i += 1) {
    const bx = (rand() - 0.5) * halfW * 2;
    const by = (rand() - 0.5) * 0.85;
    const bz = (rand() - 0.5) * 0.3;
    burstBase[i * 3] = bx;
    burstBase[i * 3 + 1] = by;
    burstBase[i * 3 + 2] = bz;
    const ang = rand() * Math.PI * 2;
    const up = (rand() - 0.3) * 2.2;
    const speed = 1.4 + rand() * 3.4;
    burstVel[i * 3] = Math.cos(ang) * speed;
    burstVel[i * 3 + 1] = up + Math.sin(ang) * speed * 0.5;
    burstVel[i * 3 + 2] = (rand() - 0.2) * speed * 1.4;
  }
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', new THREE.BufferAttribute(burstBase.slice(), 3));
  const burstMat = new THREE.PointsMaterial({
    size: 0.09,
    map: eng.glowTex,
    transparent: true,
    opacity: 0,
    color: 0xfff0d2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  burstMat.fog = false;
  const burst = new THREE.Points(burstGeo, burstMat);
  burst.frustumCulled = false;
  burst.visible = false;
  burst.renderOrder = 3;
  eng.scene.add(burst);

  const rt: PhraseRuntime = {
    key: fontKey,
    phraseId: phrase.id,
    root,
    words,
    totalWidth,
    burst,
    burstMat,
    burstBase,
    burstVel,
    burstCount,
  };

  root.frustumCulled = false;
  eng.scene.add(root);
  runtimeCache.set(fontKey, rt);

  // LRU-ish eviction of old phrase runtimes (their root is removed; glyph geometries stay cached)
  while (runtimeCache.size > RUNTIME_CACHE_LIMIT) {
    const oldestKey = runtimeCache.keys().next().value as string | undefined;
    if (!oldestKey || oldestKey === fontKey) break;
    const old = runtimeCache.get(oldestKey);
    runtimeCache.delete(oldestKey);
    if (!old) continue;
    for (const wr of old.words) disposeCinemaWord(wr.obj);
    if (old.burst) {
      old.burst.removeFromParent();
      old.burst.geometry.dispose();
      old.burstMat?.dispose();
    }
    old.root.removeFromParent();
  }

  return rt;
}

function hideAllPhraseRuntimes(): void {
  for (const rt of runtimeCache.values()) {
    rt.root.visible = false;
    if (rt.burst) rt.burst.visible = false;
  }
  for (const fl of engine?.flashes || []) fl.visible = false;
}

// ----- Ghost words for pull-back preset ---------------------

interface GhostRuntime {
  root: THREE.Group;
  words: RuntimeWord[];
  seed: number;
}

const ghostRuntimeCache = new Map<string, GhostRuntime>();

function getGhostRuntime(
  eng: CinemaEngine,
  phrase: CinemaPhrase,
  primaryId: CinemaFontId,
  primary: CinemaFont,
  fallback: CinemaFont
): GhostRuntime | null {
  const key = `ghost:${primaryId}:${phrase.id}`;
  const cached = ghostRuntimeCache.get(key);
  if (cached) return cached;

  const root = new THREE.Group();
  const words: RuntimeWord[] = [];
  const gap = 0.36;
  let totalWidth = 0;
  for (let i = 0; i < phrase.words.length; i += 1) {
    const w = phrase.words[i];
    const obj = createCinemaWord(w.text, primaryId, primary, fallback, 'ghost', false);
    if (!obj) continue;
    words.push({obj, baseX: 0, seed: hash01(phrase.seed * 33 + i * 5.1), word: w});
    root.add(obj.group);
    totalWidth += obj.width + (words.length > 1 ? gap : 0);
  }
  if (words.length === 0) return null;

  let cursor = -totalWidth / 2;
  for (const wr of words) {
    wr.baseX = cursor + wr.obj.width / 2;
    wr.obj.group.position.set(wr.baseX, 0, 0);
    cursor += wr.obj.width + gap;
  }

  root.frustumCulled = false;
  eng.scene.add(root);
  const rt: GhostRuntime = {root, words, seed: hash01(phrase.seed * 57 + 3.3)};
  ghostRuntimeCache.set(key, rt);

  while (ghostRuntimeCache.size > 10) {
    const oldestKey = ghostRuntimeCache.keys().next().value as string | undefined;
    if (!oldestKey || oldestKey === key) break;
    const old = ghostRuntimeCache.get(oldestKey);
    ghostRuntimeCache.delete(oldestKey);
    if (!old) continue;
    for (const wr of old.words) disposeCinemaWord(wr.obj);
    old.root.removeFromParent();
  }
  return rt;
}

function hideAllGhosts(): void {
  for (const gh of ghostRuntimeCache.values()) {
    gh.root.visible = false;
  }
}

function updateGhosts(
  eng: CinemaEngine,
  phrases: CinemaPhrase[],
  active: CinemaPhrase,
  time: number,
  primaryId: CinemaFontId,
  primary: CinemaFont,
  fallback: CinemaFont
): void {
  const activeIdx = phrases.indexOf(active);
  const previous: CinemaPhrase[] = [];
  for (let i = activeIdx - 1; i >= 0 && previous.length < 4; i -= 1) {
    const ph = phrases[i];
    if (ph.lineIdx < active.lineIdx) previous.push(ph);
  }
  const wanted = new Set<GhostRuntime>();
  previous.forEach((ph, idx) => {
    const gh = getGhostRuntime(eng, ph, primaryId, primary, fallback);
    if (!gh) return;
    wanted.add(gh);
    const seed = gh.seed + idx * 3.7;
    const x = (hash01(seed + 1) - 0.5) * 6.8;
    const y = (hash01(seed + 2) - 0.5) * 3.8 - 0.25;
    const z = -6.5 - hash01(seed + 3) * 8.5 - idx * 1.2;
    gh.root.visible = true;
    gh.root.position.set(
      x + Math.sin(time * 0.4 + seed) * 0.18,
      y + Math.sin(time * 0.7 + seed * 2) * 0.16,
      z
    );
    gh.root.rotation.set(
      Math.sin(time * 0.3 + seed) * 0.12,
      (hash01(seed + 4) - 0.5) * 1.25 + Math.sin(time * 0.25 + seed) * 0.12,
      Math.sin(time * 0.35 + seed * 3) * 0.08
    );
    const sc = 0.55 + hash01(seed + 5) * 0.35;
    gh.root.scale.setScalar(sc);
  });
  for (const gh of ghostRuntimeCache.values()) {
    if (!wanted.has(gh)) gh.root.visible = false;
  }
}

// ============================================================
// Camera helpers
// ============================================================

const ORIGIN = new THREE.Vector3(0, 0, 0);
const TMP_A = new THREE.Vector3();
const TMP_B = new THREE.Vector3();
const TMP_C = new THREE.Vector3();
const TMP_D = new THREE.Vector3();

/** Positions the camera so the origin lands in the center of the safe zone. */
function aimCameraAtSafeCenter(camera: THREE.PerspectiveCamera, aspect: number): void {
  camera.up.set(0, 1, 0);
  camera.lookAt(ORIGIN);
  camera.updateMatrixWorld();

  TMP_A.setFromMatrixColumn(camera.matrixWorld, 0); // right
  TMP_B.setFromMatrixColumn(camera.matrixWorld, 1); // up
  const depth = Math.max(0.5, camera.position.distanceTo(ORIGIN));
  const halfH = Math.tan((camera.fov * Math.PI) / 360) * depth;
  const halfW = halfH * aspect;

  // Safe rect center (fractions): x (0.04..0.88) -> 0.46, y (0.12..0.80) -> 0.46
  // NDC: x = 2*0.46-1 = -0.08, y = 1-2*0.46 = +0.08
  TMP_C.copy(ORIGIN)
    .addScaledVector(TMP_A, 0.08 * halfW)
    .addScaledVector(TMP_B, -0.08 * halfH);
  camera.lookAt(TMP_C);
  camera.updateMatrixWorld();
}

interface CameraResult {
  floor: number;
}

function applyPhraseCamera(
  eng: CinemaEngine,
  phrase: CinemaPhrase,
  time: number,
  pLocal: number,
  energy: EnergySample,
  intensity: number,
  aspect: number
): CameraResult {
  const cam = eng.camera;
  const seed = phrase.seed;
  const side = hash01(seed + 11) > 0.5 ? 1 : -1;
  const preset = phrase.preset % 8;
  const pE = easeInOutCubic(pLocal);

  let px = 0;
  let py = 0;
  let pz = 6.5;
  let roll = 0;
  let floor = 0;
  let targetZ = 0;

  switch (preset) {
    case 0: {
      // Low-angle hero shot
      const a = -0.38 + 0.22 * Math.sin(time * 0.5 + seed);
      const d = 7.6 - 1.2 * pE;
      px = Math.sin(a) * d;
      py = -1.05 + 0.18 * Math.sin(time * 0.62 + seed);
      pz = Math.cos(a) * d;
      floor = 1;
      break;
    }
    case 1: {
      // Top-down tilt
      px = 0.45 * side * Math.sin(pE * Math.PI);
      py = 5.4 + 1.2 * (1 - pE);
      pz = 3.1 - 1.3 * pE;
      roll = 0.05 * Math.sin(time * 0.5);
      floor = 0.55;
      break;
    }
    case 2: {
      // Side view showing depth (40-55 deg)
      const a = side * (0.72 + 0.22 * pE);
      const d = 7.3 - 0.5 * pE;
      px = Math.sin(a) * d;
      py = 0.7 - 0.5 * pE;
      pz = Math.cos(a) * d;
      floor = 1;
      break;
    }
    case 3: {
      // Fast dolly-in close-up
      const d = 8.8 - 3.8 * easeOutCubic(pLocal);
      px = 0.28 * side * (1 - pLocal);
      py = 0.24 * Math.sin(time * 0.8 + seed);
      pz = d;
      break;
    }
    case 4: {
      // Slow orbit
      const span = 0.6 + 0.3 * energy.energy;
      const a = seed * 0.7 + span * pE * side;
      const d = 6.7;
      px = Math.sin(a) * d;
      py = 0.85 * Math.sin(pE * Math.PI) + 0.25;
      pz = Math.cos(a) * d;
      floor = 0.4;
      break;
    }
    case 5: {
      // Fly-through a letter into the next phrase
      const drift = 2.0 * easeOutCubic(pLocal);
      const rush = 5.6 * easeInCubic(clamp01((pLocal - 0.52) / 0.48));
      pz = 5.1 - drift - rush;
      px = side * 0.4 * Math.sin(pLocal * Math.PI);
      py = 0.12 + 0.1 * Math.sin(time * 1.2);
      targetZ = -8.5 * smoothstep(0.55, 1, pLocal);
      break;
    }
    case 6: {
      // Dutch angle with a whip pan
      const whip = smoothPulse(pLocal, 0.58, 0.82);
      const a = 0.2 * side + whip * 1.25 * side - 0.3 * side * pE;
      const d = 6.9;
      px = Math.sin(a) * d;
      py = 0.25 + 0.15 * Math.sin(time * 0.9 + seed);
      pz = Math.cos(a) * d;
      roll = side * (0.26 + 0.18 * whip);
      floor = 0.7;
      break;
    }
    case 7:
    default: {
      // Pull-back revealing previous words floating in space
      const d = 4.8 + 4.9 * easeOutCubic(pLocal);
      px = 0.4 * Math.sin(time * 0.35 + seed);
      py = 0.55 + 0.25 * Math.sin(time * 0.4 + seed);
      pz = d;
      floor = 0.65;
      break;
    }
  }

  // Handheld motion (scaled by camera intensity and energy)
  const hand = intensity * (0.45 + 0.35 * energy.energy);
  px += (Math.sin(time * 2.1 + seed * 9) * 0.07 + Math.sin(time * 3.7 + seed * 5) * 0.03) * hand;
  py += (Math.cos(time * 1.9 + seed * 7) * 0.055 + Math.sin(time * 4.1 + seed) * 0.02) * hand;
  pz += Math.sin(time * 1.3 + seed * 3) * 0.06 * hand;

  // Short camera shake when a key word hits
  let hit = 0;
  for (const w of phrase.words) {
    if (!w.key) continue;
    const dt = time - w.start;
    if (dt >= 0 && dt < 0.24) hit = Math.max(hit, 1 - dt / 0.24);
  }
  if (hit > 0) {
    const f = Math.floor(time * 60);
    const amp = hit * intensity * 0.16;
    px += (hash01(f * 1.7 + seed) - 0.5) * 2 * amp;
    py += (hash01(f * 2.9 + seed * 3 + 5) - 0.5) * 2 * amp;
    roll += (hash01(f * 3.3 + seed * 5 + 9) - 0.5) * 0.07 * hit * intensity;
  }

  cam.position.set(px, py, pz);
  aimCameraAtSafeCenter(cam, aspect);
  if (targetZ !== 0) {
    // Fly-through: look ahead into the stars as we pass the letters
    const depth = Math.max(0.6, cameraForwardDistance(cam));
    const halfH = Math.tan((cam.fov * Math.PI) / 360) * depth;
    const halfW = halfH * aspect;
    TMP_A.setFromMatrixColumn(cam.matrixWorld, 0);
    TMP_B.setFromMatrixColumn(cam.matrixWorld, 1);
    TMP_C.set(0, 0, 0)
      .addScaledVector(TMP_A, 0.08 * halfW)
      .addScaledVector(TMP_B, -0.08 * halfH);
    TMP_C.z = targetZ;
    cam.lookAt(TMP_C);
    cam.updateMatrixWorld();
  }
  if (roll !== 0) {
    cam.rotateZ(roll);
    cam.updateMatrixWorld();
  }

  // Floor fade in/out is computed from local phrase progress (deterministic)
  let floorOut = floor;
  if (preset === 1 || preset === 2 || preset === 4 || preset === 6 || preset === 7) {
    floorOut *= smoothstep(0, 0.18, pLocal) * (1 - smoothstep(0.86, 1, pLocal));
  }
  return {floor: floorOut};
}

function cameraForwardDistance(camera: THREE.PerspectiveCamera): number {
  TMP_D.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-1);
  return ORIGIN.clone().sub(camera.position).dot(TMP_D);
}

function applyIntroCamera(
  eng: CinemaEngine,
  time: number,
  energy: EnergySample,
  intensity: number,
  aspect: number
): void {
  const cam = eng.camera;
  const speed = 1 + 0.2 * energy.energy;
  const t = time * speed;
  const px = Math.sin(t * 0.32) * 3.6 + Math.sin(t * 0.17 + 1.3) * 1.2;
  const py = Math.sin(t * 0.24 + 0.7) * 1.7 + 0.4;
  const pz = 7.6 + Math.sin(t * 0.21 + 0.4) * 2.4;
  cam.position.set(px, py, pz);
  cam.up.set(0, 1, 0);
  cam.lookAt(
    Math.sin(t * 0.28 + 2.1) * 1.6,
    Math.sin(t * 0.21 + 0.3) * 0.9 + 0.1,
    -14
  );
  const hand = intensity * 0.6;
  cam.position.x += Math.sin(time * 2.3) * 0.05 * hand;
  cam.position.y += Math.cos(time * 2.7) * 0.04 * hand;
  cam.rotateZ(Math.sin(t * 0.22) * 0.05 * (0.4 + intensity));
  cam.updateMatrixWorld();
}

// ============================================================
// Word animations & safe-zone fitting
// ============================================================

function updatePhraseWords(
  eng: CinemaEngine,
  rt: PhraseRuntime,
  phrase: CinemaPhrase,
  time: number,
  strong: number,
  particleAmount: number
): void {
  const enterDur = 0.52 - 0.15 * strong;
  const outDur = phrase.outDur * (1 - 0.22 * strong);

  let burstActive = false;

  for (let wi = 0; wi < rt.words.length; wi += 1) {
    const wr = rt.words[wi];
    const word = wr.word;
    const g = wr.obj.group;
    const baseScale = wr.obj.baseScale;
    const keyScale = word.key ? 1.16 : 1;

    // Reset transforms every frame (all animation is derived from time, no hidden state)
    g.position.set(wr.baseX, 0, 0);
    g.rotation.set(0, 0, 0);
    g.scale.setScalar(baseScale);
    for (const lt of wr.obj.letters) {
      lt.mesh.position.set(lt.baseX, lt.baseY, 0);
      lt.mesh.rotation.set(0, 0, 0);
      lt.mesh.scale.setScalar(1);
    }

    if (time < word.start - 0.001) {
      g.visible = false;
      continue;
    }
    g.visible = true;

    const outStart = phrase.outStart + wi * 0.03;
    if (time >= outStart) {
      const p = clamp01((time - outStart) / Math.max(0.08, outDur));
      const e = p * p;
      const outKind = (phrase.seedHash + wi * 7) % 3;

      if (outKind === 0) {
        // Particle shatter: letters collapse while a burst flies outward
        const shrink = Math.max(0.01, 1 - p * 3.6);
        g.scale.setScalar(baseScale * keyScale * shrink);
        g.visible = p < 0.28;
        burstActive = true;
      } else if (outKind === 1) {
        // Rush past the camera
        const side = hash01(phrase.seed + wi * 3.3) > 0.5 ? 1 : -1;
        g.position.set(wr.baseX + side * 1.7 * e, 0.1 * e, 7.4 * e);
        g.rotation.set(0.1 * e, side * 0.7 * e, side * 0.24 * e);
        g.scale.setScalar(baseScale * keyScale * (1 + 2.4 * e));
        if (p >= 0.99) g.visible = false;
      } else {
        // Fall into depth
        g.position.set(wr.baseX, -3.0 * e, -5.6 * e);
        g.rotation.set(1.25 * e, 0.35 * e, 0);
        g.scale.setScalar(baseScale * keyScale * (1 - 0.35 * e));
        if (p >= 0.99) g.visible = false;
      }
      continue;
    }

    const enterT = clamp01((time - word.start) / Math.max(0.12, enterDur));
    const inType = phrase.inType % 5;

    if (enterT < 1) {
      const e = easeOutCubic(enterT);
      if (inType === 0) {
        // Fly from depth
        g.position.z = -5.6 * (1 - e);
        g.rotation.y = 0.95 * (1 - e);
        g.rotation.x = -0.35 * (1 - e);
        g.scale.setScalar(baseScale * keyScale * (0.55 + 0.45 * e));
      } else if (inType === 1) {
        // Y-axis flip
        g.rotation.y = Math.PI * (1 - e);
        g.scale.setScalar(baseScale * keyScale * (0.86 + 0.14 * e));
      } else if (inType === 2) {
        // Bounce drop
        const bounce = 1 - easeOutBounce(enterT);
        const squash = Math.sin(Math.min(1, enterT * 1.35) * Math.PI);
        g.position.y = bounce * 2.7;
        g.rotation.x = -0.45 * (1 - e);
        g.scale.set(
          baseScale * keyScale * (1 + 0.07 * squash),
          baseScale * keyScale * (1 - 0.15 * squash),
          baseScale * keyScale
        );
      } else if (inType === 3) {
        // Letter-by-letter assembly
        for (let li = 0; li < wr.obj.letters.length; li += 1) {
          const lt = wr.obj.letters[li];
          const ls = clamp01((time - word.start - li * 0.028) / 0.3);
          const le = easeOutCubic(ls);
          const s1 = lt.seed;
          lt.mesh.position.set(
            lt.baseX + (hash01(s1 * 9.1) - 0.5) * 1.5 * (1 - le),
            lt.baseY + (hash01(s1 * 5.3 + 2) - 0.5) * 1.5 * (1 - le),
            -0.9 * (1 - le)
          );
          lt.mesh.rotation.set(
            (hash01(s1 + 3) - 0.5) * 1.9 * (1 - le),
            (hash01(s1 + 5) - 0.5) * 1.9 * (1 - le),
            (hash01(s1 + 7) - 0.5) * 1.7 * (1 - le)
          );
          lt.mesh.scale.setScalar(0.35 + 0.65 * le);
        }
        g.scale.setScalar(baseScale * keyScale);
      } else {
        // Slide from behind the camera
        const side = hash01(phrase.seed * 3 + wi) > 0.5 ? 1 : -1;
        g.position.set(wr.baseX + side * 2.3 * (1 - e), 0.16 * (1 - e), 5.4 * (1 - e));
        g.rotation.y = side * 0.62 * (1 - e);
        g.scale.setScalar(baseScale * keyScale * (0.9 + 0.1 * e));
      }
      continue;
    }

    // Hold: gentle float + breathing scale (plus a tiny beat pulse on strong sections)
    const floatY = Math.sin(time * 1.35 + wr.seed * 6.28) * 0.055;
    const breathe = 1 + 0.02 * Math.sin(time * 1.9 + wr.seed * 4.1);
    const beatPulse = 0.014 * strong * (0.5 + 0.5 * Math.sin(time * Math.PI * 2 * 1.8));
    g.position.y = floatY;
    g.rotation.y = Math.sin(time * 0.85 + wr.seed * 5.1) * 0.06;
    g.rotation.x = Math.sin(time * 0.7 + wr.seed * 7.3) * 0.035;
    g.scale.setScalar(baseScale * keyScale * breathe * (1 + beatPulse));
  }

  // Update shatter burst
  const burst = rt.burst;
  if (burst && rt.burstBase && rt.burstVel && rt.burstMat) {
    if (burstActive) {
      const p = clamp01((time - phrase.outStart) / Math.max(0.1, outDur));
      const pos = burst.geometry.getAttribute('position') as THREE.BufferAttribute;
      const count = Math.min(rt.burstCount, pos.count);
      const travel = p * outDur * 2.2;
      for (let i = 0; i < count; i += 1) {
        const bx =
          rt.burstBase[i * 3] +
          (rt.burstBase[i * 3] * 0.15) +
          rt.burstVel[i * 3] * travel;
        const by = rt.burstBase[i * 3 + 1] + rt.burstVel[i * 3 + 1] * travel - 1.2 * p * p;
        const bz = rt.burstBase[i * 3 + 2] + rt.burstVel[i * 3 + 2] * travel;
        pos.setXYZ(i, bx, by, bz);
      }
      pos.needsUpdate = true;
      burst.visible = p < 0.99;
      burst.position.set(0, 0, 0);
      burst.rotation.set(0, 0, 0);
      burst.scale.setScalar(1);
      rt.burstMat.opacity = clamp01(1 - p) * (0.55 + particleAmount * 0.45);
      rt.burstMat.size = 0.075 + particleAmount * 0.06;
    } else {
      burst.visible = false;
    }
  }
}

function shouldFitSafeZone(phrase: CinemaPhrase, time: number, pLocal: number): boolean {
  if (time < phrase.start + 0.55 || time >= phrase.outStart) return false;
  if (phrase.preset === 5 && pLocal > 0.68) return false;
  if (phrase.preset === 6 && pLocal > 0.54 && pLocal < 0.86) return false;
  return true;
}

const CORNERS: THREE.Vector3[] = Array.from({length: 8}, () => new THREE.Vector3());

function projectRuntimeBox(
  rt: PhraseRuntime,
  cam: THREE.PerspectiveCamera
): {minX: number; maxX: number; minY: number; maxY: number} {
  const halfW = Math.max(0.3, rt.totalWidth / 2 + 0.08);
  const halfH = 0.65;
  const halfD = 0.28;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let idx = 0;
  for (let ix = -1; ix <= 1; ix += 2) {
    for (let iy = -1; iy <= 1; iy += 2) {
      for (let iz = -1; iz <= 1; iz += 2) {
        CORNERS[idx].set(ix * halfW, iy * halfH, iz * halfD);
        CORNERS[idx].applyMatrix4(rt.root.matrixWorld).project(cam);
        idx += 1;
      }
    }
  }
  for (const c of CORNERS) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y);
    maxY = Math.max(maxY, c.y);
  }
  return {minX, maxX, minY, maxY};
}

function fitPhraseToSafeZone(eng: CinemaEngine, rt: PhraseRuntime, aspect: number): void {
  const cam = eng.camera;
  const root = rt.root;
  root.updateMatrixWorld(true);
  cam.updateMatrixWorld();

  const SAFE_MIN_X = -0.92;
  const SAFE_MAX_X = 0.76;
  const SAFE_MIN_Y = -0.6;
  const SAFE_MAX_Y = 0.76;
  const safeW = SAFE_MAX_X - SAFE_MIN_X;
  const safeH = SAFE_MAX_Y - SAFE_MIN_Y;

  let box = projectRuntimeBox(rt, cam);
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;

  // Auto-scale: fill the safe zone — short words become big and cinematic,
  // long phrases shrink automatically so every letter stays inside the frame.
  let factor = Math.min((safeW * 0.92) / Math.max(1e-4, w), (safeH * 0.58) / Math.max(1e-4, h));
  factor = clamp(factor, 0.18, 2.6);
  if (Math.abs(factor - 1) > 0.012) {
    root.scale.multiplyScalar(factor);
    root.updateMatrixWorld(true);
    box = projectRuntimeBox(rt, cam);
  }

  // Safety pass: never exceed the safe rect after perspective changes
  const w2 = box.maxX - box.minX;
  const h2 = box.maxY - box.minY;
  if (w2 > safeW || h2 > safeH) {
    const shrink = Math.min(safeW / Math.max(1e-4, w2), safeH / Math.max(1e-4, h2)) * 0.98;
    if (shrink < 0.998) {
      root.scale.multiplyScalar(clamp(shrink, 0.1, 1));
      root.updateMatrixWorld(true);
      box = projectRuntimeBox(rt, cam);
    }
  }

  let dx = 0;
  let dy = 0;
  if (box.minX < SAFE_MIN_X) dx = SAFE_MIN_X - box.minX;
  else if (box.maxX > SAFE_MAX_X) dx = SAFE_MAX_X - box.maxX;
  if (box.minY < SAFE_MIN_Y) dy = SAFE_MIN_Y - box.minY;
  else if (box.maxY > SAFE_MAX_Y) dy = SAFE_MAX_Y - box.maxY;

  if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
    TMP_A.setFromMatrixColumn(cam.matrixWorld, 2).multiplyScalar(-1); // forward
    TMP_B.copy(root.position).sub(cam.position);
    const depth = Math.max(0.6, TMP_B.dot(TMP_A));
    const halfH = Math.tan((cam.fov * Math.PI) / 360) * depth;
    const halfW = halfH * aspect;
    TMP_C.setFromMatrixColumn(cam.matrixWorld, 0); // right
    TMP_D.setFromMatrixColumn(cam.matrixWorld, 1); // up
    root.position.addScaledVector(TMP_C, dx * halfW).addScaledVector(TMP_D, dy * halfH);
    root.updateMatrixWorld(true);
  }
}

// ============================================================
// Key flashes & environment update
// ============================================================

function updateFlashes(
  eng: CinemaEngine,
  rt: PhraseRuntime,
  phrase: CinemaPhrase,
  time: number,
  glow: number,
  flareColor: THREE.Color
): void {
  let used = 0;
  rt.root.updateMatrixWorld(true);
  const flashDur = 0.34;
  for (let wi = 0; wi < rt.words.length && used < eng.flashes.length; wi += 1) {
    const wr = rt.words[wi];
    const w = wr.word;
    if (!w.key) continue;
    const dt = time - w.start;
    if (dt < 0 || dt > flashDur) continue;
    const p = dt / flashDur;
    const sprite = eng.flashes[used];
    const mat = eng.flashMats[used];
    // Positioned slightly behind the letters so the flash never covers them
    TMP_A.set(wr.baseX, 0, -0.75 * CINEMA_GLYPH_SCALE * 100);
    TMP_B.copy(TMP_A).applyMatrix4(rt.root.matrixWorld);
    sprite.position.copy(TMP_B);
    const size = 1.5 + p * 2.6;
    sprite.scale.set(size, size, 1);
    mat.color.copy(flareColor);
    mat.opacity = (1 - p) * (0.35 + glow * 0.45);
    sprite.visible = mat.opacity > 0.01;
    used += 1;
  }
  for (let i = used; i < eng.flashes.length; i += 1) {
    eng.flashes[i].visible = false;
  }
}

function updateEnvironment(
  eng: CinemaEngine,
  time: number,
  energy: EnergySample,
  pal: CinemaPalette,
  particles: number,
  glow: number,
  strong: number,
  preview: boolean
): void {
  const factor = particles * (preview ? 0.7 : 1) * (0.55 + 0.45 * strong);

  for (let i = 0; i < eng.starLayers.length; i += 1) {
    const layer = eng.starLayers[i];
    const count = Math.max(20, Math.floor(layer.maxCount * clamp(factor, 0.12, 1.2)));
    layer.points.geometry.setDrawRange(0, Math.min(layer.maxCount, count));
    layer.points.rotation.y = time * layer.speed * (0.6 + energy.energy * 1.1);
    layer.points.rotation.x = Math.sin(time * 0.05 + i) * 0.04;
    layer.material.opacity = (0.55 + glow * 0.35) * (0.75 + 0.25 * strong);
  }

  eng.dust.rotation.y = time * 0.025;
  eng.dust.rotation.z = time * 0.012;
  eng.dustMat.opacity = 0.22 + glow * 0.3;
  eng.dustMat.color.copy(pal.dust);
  eng.dust.geometry.setDrawRange(
    0,
    Math.min(eng.dustMax, Math.max(20, Math.floor(eng.dustMax * clamp(particles, 0.1, 1))))
  );

  for (const neb of eng.nebula) {
    const drift = Math.sin(time * 0.06 + neb.phase) * 1.6;
    neb.sprite.position.set(
      neb.baseX + drift,
      neb.baseY + Math.cos(time * 0.05 + neb.phase) * 1.1,
      neb.baseZ
    );
    const pulse = 1 + 0.06 * Math.sin(time * 0.35 + neb.phase);
    neb.sprite.scale.set(neb.scale * pulse, neb.scale * pulse, 1);
    neb.material.color.copy(neb.warm ? pal.nebulaB : pal.nebulaA);
    neb.material.opacity = clamp01((0.4 + 0.26 * glow) * (0.72 + 0.45 * strong));
  }

  // Lights driven by glow strength and energy
  eng.hemi.intensity = 0.36 + glow * 0.3;
  eng.keyLight.intensity = 1.2 + glow * 0.95 + strong * 0.35;
  eng.rimCyan.color.copy(pal.rimA);
  eng.rimMagenta.color.copy(pal.rimB);
  eng.rimCyan.intensity = 1.8 + glow * 3.2 + strong * 1.2;
  eng.rimMagenta.intensity = 1.8 + glow * 3.2 + strong * 1.2;
  eng.rimCyan.position.set(
    Math.sin(time * 0.4 + 1) * 4.4,
    -1.2 + Math.sin(time * 0.5) * 0.4,
    -2.4
  );
  eng.rimMagenta.position.set(
    Math.sin(time * 0.4 + 3.4) * 4.4,
    1.0 + Math.cos(time * 0.45) * 0.4,
    -2.4
  );
  eng.rimWarm.intensity = 0.6 + strong * 2.2 * glow;
  eng.rimWarm.color.copy(pal.rimB);

  eng.floorMat.color.copy(pal.floor);
  eng.floorMat.envMapIntensity = 0.12 + glow * 0.12;
  if (eng.scene.fog instanceof THREE.FogExp2) {
    eng.scene.fog.color.copy(pal.fog);
    eng.scene.fog.density = 0.018 + 0.01 * (1 - strong);
  }
  if (eng.scene.background instanceof THREE.Color) {
    eng.scene.background.copy(pal.fog).multiplyScalar(0.35);
  } else {
    eng.scene.background = pal.fog.clone().multiplyScalar(0.35);
  }

  setCinemaSideColors(pal.sideA, pal.sideB);
  eng.activeStrong = strong;
}

// ============================================================
// Public frame renderer
// ============================================================

export interface CinemaRenderInput {
  width: number;
  height: number;
  time: number;
  duration: number;
  lines: LyricLine[];
  settings: VisualSettings;
  preview?: boolean;
}

export interface CinemaFrameParams extends CinemaRenderInput {
  ctx: CanvasRenderingContext2D;
}

function drawCinemaFallback2D(p: CinemaFrameParams): void {
  const {ctx, width: w, height: h, time, settings, lines} = p;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';

  // Deep space backdrop
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
  bg.addColorStop(0, '#130a30');
  bg.addColorStop(0.55, '#060315');
  bg.addColorStop(1, '#020106');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Seeded stars
  const rand = mulberry32(77);
  for (let i = 0; i < 90; i += 1) {
    const x = rand() * w;
    const y = rand() * h;
    const r = (0.4 + rand() * 1.4) * (w / 720);
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * (0.6 + rand() * 1.5) + i));
    ctx.globalAlpha = 0.5 * tw;
    ctx.fillStyle = i % 6 === 0 ? '#9fe8ff' : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Active phrase text in a stylised cream/gradient 3D-ish look
  const phrases = buildPhrases(lines, settings, p.duration);
  const active = findPhraseAt(phrases, time);
  let text = '';
  if (active && time >= active.start && time < active.outStart + active.outDur) {
    text = active.words.map((wd) => wd.text).join(' ');
  }
  if (text) {
    const upper = text.slice(0, 34);
    const maxW = w * 0.8;
    let fontSize = Math.min(h * 0.1, w * 0.2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(fontSize)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const measure = ctx.measureText(upper).width || 1;
    if (measure > maxW) {
      fontSize = Math.max(18, (fontSize * maxW) / measure);
      ctx.font = `900 ${Math.round(fontSize)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    }
    const cx = w * 0.46;
    const cy = h * 0.46;
    const depth = fontSize * 0.16;
    for (let i = 7; i >= 1; i -= 1) {
      const k = i / 7;
      ctx.fillStyle = `rgba(${Math.round(24 + k * 220)}, ${Math.round(210 - k * 150)}, ${Math.round(214 + k * 20)}, 0.9)`;
      ctx.fillText(upper, cx + depth * 0.5 * k, cy + depth * k);
    }
    ctx.fillStyle = '#fff0d2';
    ctx.shadowColor = 'rgba(180,225,255,0.9)';
    ctx.shadowBlur = fontSize * 0.4;
    ctx.fillText(upper, cx, cy);
    ctx.shadowBlur = 0;
    ctx.fillText(upper, cx, cy);
  }

  // Vignette
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function updateVignetteMesh(cam: THREE.PerspectiveCamera, vignette: THREE.Mesh, aspect: number): void {
  // Plane sits 1 unit in front of the camera; scale it to fill the frustum
  const vh = 2 * Math.tan((cam.fov * Math.PI) / 360) * 1;
  vignette.scale.set(vh * aspect, vh, 1);
}

function renderThreeFrame(
  p: CinemaRenderInput,
  eng: CinemaEngine,
  primaryId: CinemaFontId,
  primary: CinemaFont,
  fallback: CinemaFont
): void {
  const {settings: s, time, lines} = p;
  const preview = Boolean(p.preview);
  const internalScale = preview ? 0.72 : 1;
  const rw = Math.max(8, Math.round(p.width * internalScale));
  const rh = Math.max(8, Math.round(p.height * internalScale));

  if (eng.width !== rw || eng.height !== rh) {
    eng.width = rw;
    eng.height = rh;
    eng.renderer.setSize(rw, rh, false);
    if (eng.composer) eng.composer.setSize(rw, rh);
    // Bloom runs at half resolution: same soft glow, ~4x cheaper on phones
    if (eng.bloom) {
      eng.bloom.setSize(Math.max(8, Math.round(rw * 0.5)), Math.max(8, Math.round(rh * 0.5)));
    }
  }

  const aspect = p.width / p.height;
  const cam = eng.camera;
  if (Math.abs(cam.aspect - aspect) > 0.0005) {
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
  }
  updateVignetteMesh(cam, eng.vignette, aspect);

  const glow = clamp01(s.cinemaGlow ?? 0.65);
  const particles = clamp01(s.cinemaParticleAmount ?? 0.6);
  const camIntensity = clamp01(s.cinemaCameraIntensity ?? 0.6);
  const theme = normalizeCinemaTheme(s.cinemaTheme);
  const energy = sampleEnergy(time);
  const strong = smoothstep(0.28, 0.72, energy.energy * 0.72 + energy.bass * 0.45 + energy.beat * 0.15);
  const pal = getPalette(theme, strong);

  updateEnvironment(eng, time, energy, pal, particles, glow, strong, preview);

  const phrases = buildPhrases(lines, s, p.duration);
  const active = findPhraseAt(phrases, time);

  let floorOpacity = 0;

  if (active) {
    const rt = getPhraseRuntime(eng, active, primaryId, primary, fallback, particles);
    if (rt) {
      hideAllPhraseRuntimes();
      rt.root.visible = true;
      rt.root.position.set(0, 0, 0);
      rt.root.rotation.set(0, 0, 0);
      rt.root.scale.set(1, 1, 1);

      updatePhraseWords(eng, rt, active, time, strong, particles);

      const span = Math.max(0.4, active.outStart - active.start);
      const pLocal = clamp01((time - active.start) / span);
      const camResult = applyPhraseCamera(eng, active, time, pLocal, energy, camIntensity, aspect);
      floorOpacity = camResult.floor;

      if (shouldFitSafeZone(active, time, pLocal)) {
        fitPhraseToSafeZone(eng, rt, aspect);
      }

      updateFlashes(eng, rt, active, time, glow, pal.flare);

      if (active.preset === 7) {
        updateGhosts(eng, phrases, active, time, primaryId, primary, fallback);
      } else {
        hideAllGhosts();
      }
    }
  } else {
    hideAllPhraseRuntimes();
    hideAllGhosts();
    applyIntroCamera(eng, time, energy, camIntensity, aspect);
  }

  // Reflective floor toggle/fade
  eng.floor.visible = floorOpacity > 0.015;
  eng.floorMat.opacity = clamp01(floorOpacity) * 0.72;
  eng.floor.position.y = -2.3;

  // Post-processing tuning
  if (eng.bloom) {
    eng.bloom.strength = (0.34 + glow * 0.55) * (0.85 + strong * 0.38);
    eng.bloom.radius = 0.55 + glow * 0.15;
    eng.bloom.threshold = 0.78;
  }
  if (eng.afterimage) {
    const damp = 0.6 + strong * 0.12;
    const uniforms = (eng.afterimage as unknown as {uniforms?: {damp?: {value: number}}}).uniforms;
    if (uniforms?.damp) uniforms.damp.value = damp;
  }

  // Camera/root matrices needed by fit + flash placement are updated above;
  // the renderer updates the rest of the scene graph itself during render().
  if (eng.composer) eng.composer.render();
  else eng.renderer.render(eng.scene, cam);
}

/** Renders the 3D Cinema frame directly into its WebGL canvas (used by the fast exporter). */
export function renderCinemaFrameToWebGL(p: CinemaRenderInput): HTMLCanvasElement | null {
  const fontId = normalizeCinemaFont(p.settings.cinemaFont);
  const primary = getCinemaFontSync(fontId);
  const fallback = getCinemaFontSync('montserrat');
  const eng = ensureEngine();
  if (!primary || !fallback || !eng) return null;
  try {
    renderThreeFrame(p, eng, fontId, primary, fallback);
    return eng.renderer.domElement;
  } catch {
    return null;
  }
}

export function renderCinemaFrame(p: CinemaFrameParams): void {
  const fontId = normalizeCinemaFont(p.settings.cinemaFont);
  const primary = getCinemaFontSync(fontId);
  const fallback = getCinemaFontSync('montserrat');
  const eng = ensureEngine();

  if (!primary || !fallback || !eng) {
    void ensureCinemaFonts(fontId).catch(() => {});
    drawCinemaFallback2D(p);
    return;
  }

  try {
    renderThreeFrame(p, eng, fontId, primary, fallback);
    p.ctx.save();
    p.ctx.setTransform(1, 0, 0, 1, 0, 0);
    p.ctx.globalAlpha = 1;
    p.ctx.globalCompositeOperation = 'source-over';
    p.ctx.filter = 'none';
    p.ctx.fillStyle = '#02010a';
    p.ctx.fillRect(0, 0, p.width, p.height);
    p.ctx.drawImage(eng.renderer.domElement, 0, 0, p.width, p.height);
    p.ctx.restore();
  } catch {
    drawCinemaFallback2D(p);
  }
}

// ============================================================
// Async preparation (fonts + audio energy analysis)
// ============================================================

type CinemaProjectLike = Pick<ProjectData, 'id' | 'audioName' | 'duration' | 'settings'> &
  Partial<Pick<ProjectData, 'lines'>>;

export async function warmCinemaFont(fontId: CinemaFontId): Promise<void> {
  try {
    await ensureCinemaFonts(normalizeCinemaFont(fontId));
    ensureEngine();
  } catch {
    // renderer falls back to 2D preview
  }
}

export async function prepareCinema3D(
  project: CinemaProjectLike,
  opts?: {audioBuffer?: AudioBuffer; audioUrl?: string}
): Promise<void> {
  const fontId = normalizeCinemaFont(project.settings?.cinemaFont);
  await ensureCinemaFonts(fontId);
  ensureEngine();

  const key = cinemaEnergyKey(project);
  if (opts?.audioBuffer) {
    setCinemaEnergyFromBuffer(opts.audioBuffer, key);
  } else if (opts?.audioUrl && (!energyProfile || energyProfile.key !== key)) {
    const buf = await decodeAudioUrlToBuffer(opts.audioUrl);
    if (buf) setCinemaEnergyFromBuffer(buf, key);
  }

  if (project.lines) {
    buildPhrases(project.lines, project.settings, project.duration);
  }
}

export function getCinemaFrameCounts(): {glyphCache: number} {
  return {glyphCache: runtimeCache.size};
}
