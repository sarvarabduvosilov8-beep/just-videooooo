import type {ProjectData} from '../types';
import {loadAudioBlob, saveAudioBlob} from './storage';

/** AI background images for Kod-She'r generated with Pollinations, cached in IndexedDB. */

const SCENES = [
  'moonlit night sky with full moon and stars, dark silhouettes, cinematic vertical photo',
  'snowy dark forest at night, fog between tall pine trees, cinematic vertical photo',
  'rainy city street at night, red neon reflections on wet asphalt, bokeh, cinematic vertical photo',
  'dark ocean under a stormy night sky, dramatic clouds, cinematic vertical photo',
];

const STOP = new Set([
  'the', 'and', 'that', 'this', 'with', 'you', 'your', 'have', 'from', 'they', 'were', 'been',
  'will', 'would', 'could', 'should', 'about', 'there', 'their', 'what', 'when', 'where', 'which',
  'were', 'just', 'like', 'into', 'over', 'some', 'than', 'them', 'then', 'very', 'much', 'only',
  'also', 'back', 'still', 'even', '因为', 'uchun', 'bilan', 'lekin', 'ammo', 'yana', 'juda',
]);

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function projectText(project: ProjectData): string {
  return project.lines
    .map((l) => `${l.rawText || ''} ${l.tokens.map((t) => t.text).join(' ')}`)
    .join(' ')
    .toLowerCase();
}

function pickKeywords(project: ProjectData): string[] {
  const words: string[] = [];
  for (const raw of projectText(project).split(/\s+/)) {
    const clean = raw.replace(/[^\p{L}\p{N}]/gu, '');
    if (clean.length < 4 || STOP.has(clean)) continue;
    if (!/^[a-zа-яё]+$/i.test(clean)) continue;
    if (!words.includes(clean)) words.push(clean);
    if (words.length >= 6) break;
  }
  if (words.length === 0) words.push('lonely', 'night', 'memory');
  return words;
}

export function buildKodSherPrompts(project: ProjectData): string[] {
  const kw = pickKeywords(project).slice(0, 3).join(', ');
  return SCENES.map((scene) => `${kw}, ${scene}, moody, film grain, no text, no watermark`);
}

export function buildKodSherSeeds(project: ProjectData): number[] {
  const base = `${project.id}|${project.lines.map((l) => l.rawText || l.tokens.map((t) => t.text).join(' ')).join('|')}`;
  return [0, 1, 2, 3].map((i) => hashStr(`${base}#${i}`) % 999983);
}

const imageMemory = new Map<string, HTMLImageElement>();

function imageFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

async function fetchAiImage(prompt: string, seed: number): Promise<HTMLImageElement | null> {
  try {
    const url = `/api/image?prompt=${encodeURIComponent(prompt)}&seed=${seed}&w=768&h=1344`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size < 2000) return null;
    return await imageFromBlob(blob);
  } catch {
    return null;
  }
}

export interface GalleryLoadResult {
  images: HTMLImageElement[];
  generated: number;
  cached: number;
}

/**
 * Returns 4 background images for Kod-She'r. Images are generated once with
 * Pollinations and stored in IndexedDB, so later renders reuse them instantly.
 */
export async function getKodSherGallery(
  project: ProjectData,
  onProgress?: (done: number, total: number) => void,
  forceNew = false
): Promise<GalleryLoadResult> {
  const prompts = buildKodSherPrompts(project);
  const seeds = buildKodSherSeeds(project);
  const total = prompts.length;
  let done = 0;
  let generated = 0;
  let cached = 0;
  onProgress?.(0, total);

  const tasks = prompts.map(async (prompt, i) => {
    const seed = seeds[i];
    const key = `aiimg_${hashStr(`${prompt}|${seed}`).toString(36)}`;
    if (!forceNew) {
      const mem = imageMemory.get(key);
      if (mem) {
        cached += 1;
        done += 1;
        onProgress?.(done, total);
        return mem;
      }
      const blob = await loadAudioBlob(key);
      if (blob && blob.size > 2000) {
        const img = await imageFromBlob(blob);
        if (img) {
          imageMemory.set(key, img);
          cached += 1;
          done += 1;
          onProgress?.(done, total);
          return img;
        }
      }
    }
    const img = await fetchAiImage(prompt, seed);
    if (img) {
      generated += 1;
      imageMemory.set(key, img);
      try {
        const res = await fetch(img.src);
        const blob = await res.blob();
        saveAudioBlob(key, blob).catch(() => {});
      } catch {
        // cache write failure is fine
      }
    }
    done += 1;
    onProgress?.(done, total);
    return img;
  });

  const results = await Promise.all(tasks);
  const images = results.filter(Boolean) as HTMLImageElement[];
  return {images, generated, cached};
}
