import {useCallback, useEffect, useRef, useState} from 'react';
import {Film, MoreVertical, Play, Trash2} from 'lucide-react';
import {GlassButton} from '@/components/liquid-glass/glass-button';
import {
  deleteLibraryVideo,
  listLibraryVideos,
  loadLibraryVideoBlob,
  pruneLibrary,
  type LibraryVideoMeta,
} from '@/utils/videoLibrary';

interface VideoGalleryProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onCreateNew: () => void;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(ms: number): string {
  try {
    const d = new Date(ms);
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  } catch {
    return '';
  }
}

function formatDur(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VideoGallery({open, isAdmin, onClose, onCreateNew}: VideoGalleryProps) {
  const [videos, setVideos] = useState<LibraryVideoMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [previewMeta, setPreviewMeta] = useState<LibraryVideoMeta | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [galleryPaused, setGalleryPaused] = useState(true);
  const previewUrlRef = useRef<string | null>(null);
  const galleryVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!previewUrl) {
      setGalleryPaused(true);
      return;
    }
    setGalleryPaused(true);
    const el = galleryVideoRef.current;
    if (!el) return;
    const p = el.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }, [previewUrl]);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const list = await pruneLibrary(isAdmin);
      setVideos(list);
    } catch {
      setVideos(listLibraryVideos());
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!open) return;
    setMenuId(null);
    setConfirmId(null);
    setPreviewMeta(null);
    setPreviewUrl(null);
    void loadList();
  }, [open, loadList]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  if (!open) return null;

  const openPreview = async (meta: LibraryVideoMeta) => {
    setMenuId(null);
    const blob = await loadLibraryVideoBlob(meta.id);
    if (!blob) {
      await deleteLibraryVideo(meta.id);
      void loadList();
      return;
    }
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    setPreviewUrl(url);
    setPreviewMeta(meta);
  };

  const closePreview = () => {
    setPreviewMeta(null);
    setPreviewUrl(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  const handleDownload = async (meta: LibraryVideoMeta) => {
    const blob = await loadLibraryVideoBlob(meta.id);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = meta.fileName || 'justvideo.mp4';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleShare = async (meta: LibraryVideoMeta) => {
    try {
      const blob = await loadLibraryVideoBlob(meta.id);
      if (!blob) return;
      const file = new File([blob], meta.fileName || 'justvideo.mp4', {type: 'video/mp4'});
      if (navigator.canShare && navigator.canShare({files: [file]})) {
        await navigator.share({files: [file], title: 'JustVideo'});
      } else {
        await handleDownload(meta);
      }
    } catch {
      // cancelled
    }
  };

  const handleDelete = async (id: string) => {
    setConfirmId(null);
    setMenuId(null);
    await deleteLibraryVideo(id);
    if (previewMeta?.id === id) closePreview();
    void loadList();
  };

  return (
    <div className="ambient-backdrop safe-top safe-bottom fixed inset-0 z-50 flex flex-col text-[#F5F5FA]">
      {previewMeta && previewUrl ? (
        // Full-screen preview
        <div className="flex h-full flex-col">
          <header className="glass-bar flex h-14 shrink-0 items-center gap-3 border-b px-4">
            <GlassButton size="md" material="tinted" className="bg-white/12 text-white" onClick={closePreview}>
              Orqaga
            </GlassButton>
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{previewMeta.templateLabel}</span>
          </header>
          <div className="flex min-h-0 flex-1 items-center justify-center p-3">
            <div className="relative flex max-h-full max-w-full items-center justify-center">
              <video
                ref={galleryVideoRef}
                src={previewUrl}
                controls
                autoPlay
                playsInline
                onPlay={() => setGalleryPaused(false)}
                onPause={() => setGalleryPaused(true)}
                onEnded={() => setGalleryPaused(true)}
                className="max-h-full max-w-full rounded-2xl bg-black object-contain"
              />
              {galleryPaused && (
                <button
                  type="button"
                  aria-label="Ijro etish"
                  onClick={() => {
                    const el = galleryVideoRef.current;
                    if (el) {
                      const p = el.play();
                      if (p && typeof p.catch === 'function') p.catch(() => {});
                    }
                  }}
                  className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/20"
                >
                  <span className="glass-btn flex h-14 w-14 items-center justify-center rounded-full text-white">
                    <Play className="h-5 w-5 translate-x-0.5" />
                  </span>
                </button>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-center gap-2 p-4">
            <GlassButton
              material="tinted"
              size="lg"
              className="bg-[#ff2b3d] text-white"
              onClick={() => void handleDownload(previewMeta)}
            >
              Yuklab olish
            </GlassButton>
            <GlassButton
              material="clear"
              size="lg"
              className="bg-white/12 text-white"
              onClick={() => void handleShare(previewMeta)}
            >
              Ulashish
            </GlassButton>
          </div>
        </div>
      ) : (
        <>
          <header className="glass-bar flex h-14 shrink-0 items-center gap-3 border-b px-4">
            <GlassButton size="md" material="tinted" className="bg-white/12 text-white" onClick={onClose}>
              Orqaga
            </GlassButton>
            <h2 className="flex-1 text-base font-extrabold tracking-tight text-white">Mening videolarim</h2>
            <span className="text-[10px] text-[#A2A2B4]">{videos.length} ta</span>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {loading ? (
              <p className="mt-16 text-center text-xs text-[#A2A2B4]">Yuklanmoqda...</p>
            ) : videos.length === 0 ? (
              <div className="mt-20 flex flex-col items-center gap-3 text-center">
                <Film className="h-10 w-10 text-[#5b5b6a]" />
                <p className="text-sm font-semibold text-[#D8D8E4]">Hali video yaratilmagan</p>
                <p className="max-w-[240px] text-[11px] text-[#A2A2B4]">
                  Yaratilgan videolaringiz shu joyda saqlanadi va qayta yuklab olinadi.
                </p>
                <GlassButton
                  material="tinted"
                  size="lg"
                  className="mt-2 bg-[#ff2b3d] text-white"
                  icon={<Play className="h-4 w-4" />}
                  onClick={onCreateNew}
                >
                  Yangi video yaratish
                </GlassButton>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  {videos.map((v) => (
                    <div key={v.id} className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
                      <button
                        type="button"
                        onClick={() => void openPreview(v)}
                        className="relative block aspect-[9/16] w-full overflow-hidden bg-black"
                      >
                        {v.thumbnail ? (
                          <img src={v.thumbnail} alt={v.templateLabel} className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center">
                            <Play className="h-8 w-8 text-white/40" />
                          </span>
                        )}
                        <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums">
                          {formatDur(v.duration)}
                        </span>
                      </button>
                      <div className="flex items-start justify-between gap-1 p-2">
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-bold text-white">{v.templateLabel}</p>
                          <p className="text-[9px] text-[#A2A2B4] tabular-nums">
                            {formatDate(v.createdAt)} · {formatSize(v.size)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Menyu"
                          onClick={() => setMenuId(menuId === v.id ? null : v.id)}
                          className="rounded-full p-1 text-[#A2A2B4] hover:text-white"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>
                      {menuId === v.id && (
                        <div className="border-t border-white/10 p-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmId(v.id)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-[#FF8A99] hover:bg-white/8"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> O&apos;chirish
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-center text-[10px] text-[#8f8f9c]">
                  {isAdmin
                    ? 'Admin: videolar cheksiz saqlanadi.'
                    : "Videolar 7 kun saqlanadi, keyin avtomatik o'chadi."}
                </p>
              </>
            )}
          </div>

          {confirmId && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-5 backdrop-blur-sm">
              <div className="glass-modal w-full max-w-xs rounded-2xl p-5 text-center">
                <h3 className="text-sm font-bold text-white">Videoni o&apos;chirish?</h3>
                <p className="mt-1 text-[11px] text-[#A2A2B4]">Bu amalni qaytarib bo&apos;lmaydi.</p>
                <div className="mt-4 flex justify-center gap-2">
                  <GlassButton
                    size="md"
                    material="tinted"
                    className="bg-white/12 text-white"
                    onClick={() => setConfirmId(null)}
                  >
                    Bekor
                  </GlassButton>
                  <GlassButton
                    size="md"
                    material="tinted"
                    className="bg-[#ff2b3d] text-white"
                    onClick={() => void handleDelete(confirmId)}
                  >
                    O&apos;chirish
                  </GlassButton>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
