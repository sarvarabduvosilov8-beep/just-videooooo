import {deleteAudioBlob, loadAudioBlob, saveAudioBlob} from './storage';

export interface LibraryVideoMeta {
  id: string;
  fileName: string;
  template: string;
  templateLabel: string;
  duration: number;
  size: number;
  createdAt: number;
  thumbnail?: string;
}

const META_KEY = 'kodlyric_video_library_v1';
const KEEP_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const TEMPLATE_LABELS: Record<string, string> = {
  'kod-sher': "Kod-She'r",
  'real-code': 'Real Code',
  editor: 'Editor',
  'neon-terminal': 'Neon Terminal',
  'cosmic-3d': '3D Motion',
  'cinema-3d': '3D Cinema',
  'js-code': 'JS kod',
  'visual-code': 'Visual Code',
  terminal: 'Terminal',
};

export function templateLabel(theme: string): string {
  return TEMPLATE_LABELS[theme] || theme;
}

function readMeta(): LibraryVideoMeta[] {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as LibraryVideoMeta[]).filter((v) => v && typeof v.id === 'string');
  } catch {
    return [];
  }
}

function writeMeta(list: LibraryVideoMeta[]): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(list));
  } catch {
    // localStorage full — try without thumbnails
    try {
      localStorage.setItem(
        META_KEY,
        JSON.stringify(list.map((v) => ({...v, thumbnail: undefined})))
      );
    } catch {
      // ignore
    }
  }
}

export function listLibraryVideos(): LibraryVideoMeta[] {
  return readMeta().sort((a, b) => b.createdAt - a.createdAt);
}

async function makeThumbnail(blob: Blob, duration: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val?: string) => {
      if (done) return;
      done = true;
      resolve(val);
    };
    try {
      const url = URL.createObjectURL(blob);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      const timer = setTimeout(() => {
        URL.revokeObjectURL(url);
        finish(undefined);
      }, 6000);
      video.onloadeddata = () => {
        try {
          // Pick a frame deeper into the video so the thumbnail shows actual lyrics, not an empty intro
          const target = Math.min(Math.max(0.5, duration * 0.3), Math.max(0.5, duration - 0.2), 10);
          video.currentTime = Number.isFinite(target) ? target : 1;
        } catch {
          // ignore
        }
      };
      video.onseeked = () => {
        try {
          const w = 180;
          const h = 320;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const vw = video.videoWidth || w;
            const vh = video.videoHeight || h;
            const scale = Math.max(w / vw, h / vh);
            const dw = vw * scale;
            const dh = vh * scale;
            ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
            clearTimeout(timer);
            URL.revokeObjectURL(url);
            finish(dataUrl);
            return;
          }
        } catch {
          // fall through
        }
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        finish(undefined);
      };
      video.onerror = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        finish(undefined);
      };
      video.src = url;
    } catch {
      finish(undefined);
    }
  });
}

export async function saveVideoToLibrary(info: {
  blob: Blob;
  fileName: string;
  template: string;
  duration: number;
}): Promise<LibraryVideoMeta | null> {
  try {
    const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    // Save the video blob first; abort only if IndexedDB actually rejected the write
    const saved = await saveAudioBlob(`vid_${id}`, info.blob);
    if (!saved) return null;

    const meta: LibraryVideoMeta = {
      id,
      fileName: info.fileName || 'video.mp4',
      template: info.template,
      templateLabel: templateLabel(info.template),
      duration: Math.max(0, Number(info.duration.toFixed(1))),
      size: info.blob.size,
      createdAt: Date.now(),
      thumbnail: undefined,
    };
    // Metadata is stored right away so the video is in the library even if the app
    // closes while the thumbnail is still being generated.
    const list = readMeta();
    list.unshift(meta);
    writeMeta(list);

    // Thumbnail is generated in the background and patched into the saved entry
    makeThumbnail(info.blob, info.duration)
      .then((thumbnail) => {
        if (!thumbnail) return;
        const current = readMeta();
        const target = current.find((v) => v.id === id);
        if (!target) return;
        target.thumbnail = thumbnail;
        writeMeta(current);
      })
      .catch(() => {});

    return meta;
  } catch {
    return null;
  }
}

export async function loadLibraryVideoBlob(id: string): Promise<Blob | null> {
  return loadAudioBlob(`vid_${id}`);
}

export async function deleteLibraryVideo(id: string): Promise<void> {
  const list = readMeta().filter((v) => v.id !== id);
  writeMeta(list);
  await deleteAudioBlob(`vid_${id}`);
}

/**
 * Retention: normal users keep videos for 7 days; admin keeps them forever.
 */
export async function pruneLibrary(isAdmin: boolean): Promise<LibraryVideoMeta[]> {
  let list = readMeta().sort((a, b) => b.createdAt - a.createdAt);
  if (isAdmin) {
    writeMeta(list);
    return list;
  }
  const cutoff = Date.now() - KEEP_DAYS_MS;
  const keep: LibraryVideoMeta[] = [];
  const remove: LibraryVideoMeta[] = [];
  for (const v of list) {
    if (v.createdAt < cutoff) remove.push(v);
    else keep.push(v);
  }
  if (remove.length > 0) {
    writeMeta(keep);
    for (const v of remove) deleteAudioBlob(`vid_${v.id}`).catch(() => {});
  }
  list = keep;
  return list;
}
