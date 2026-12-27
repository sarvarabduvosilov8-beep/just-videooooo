import {useCallback, useEffect, useRef, useState} from 'react';
import {Download, ShieldCheck, X} from 'lucide-react';
import {AdminPanelModal} from './components/AdminPanelModal';
import {CanvasStage} from './components/CanvasStage';
import {ExportModal} from './components/ExportModal';
import {LeftSidebar} from './components/LeftSidebar';
import {ManualLyricsModal} from './components/ManualLyricsModal';
import {RightInspector} from './components/RightInspector';
import {TimelineEditor} from './components/TimelineEditor';
import type {
  LineKind,
  ProjectData,
  QuotaSnapshot,
  ServerStatus,
  TelegramUserInfo,
  TokenRole,
  TranscriptionLang,
  TranscriptionResult,
  VisualSettings,
} from './types';
import {uploadTempBlobToVercel} from './utils/blobUpload';
import {getOrCreateClientId} from './utils/clientId';
import {createDemoProject, DEMO_MEDIA_URL} from './utils/demoData';
import {
  applySmartPattern,
  buildLinesFromGroq,
  buildLinesFromPlainText,
  DEFAULT_SETTINGS,
  makeId,
  makeOutroTitle,
  slugifyFileName,
} from './utils/formatter';
import {readJsonSafe} from './utils/safeFetch';
import {
  deleteAudioBlob,
  deleteBgImageBlob,
  loadActiveProjectId,
  loadAudioBlob,
  loadBgImageBlob,
  loadSavedProjects,
  persistActiveProjectId,
  persistProjects,
  saveAudioBlob,
  saveBgImageBlob,
} from './utils/storage';
import {initTelegramMiniApp, triggerHaptic} from './utils/telegram';

const ROLE_CYCLE: TokenRole[] = ['normal', 'accent', 'argument', 'muted'];

function createEmptyProject(): ProjectData {
  const now = Date.now();
  return {
    id: makeId('proj'),
    name: 'Yangi loyiha',
    fileName: 'yangi_trek.js',
    audioName: '',
    audioSourceType: 'none',
    bgImageSourceType: 'none',
    duration: 24,
    language: 'auto',
    lines: [],
    settings: {
      ...DEFAULT_SETTINGS,
      outroTitle: 'YANGI_TREK',
    },
    createdAt: now,
    updatedAt: now,
  };
}

export default function App() {
  const [projects, setProjects] = useState<ProjectData[]>(() => {
    const saved = loadSavedProjects();
    if (saved.length > 0) return saved;
    return [createDemoProject()];
  });

  const [activeId, setActiveId] = useState<string>(() => {
    const savedId = loadActiveProjectId();
    const saved = loadSavedProjects();
    if (savedId && saved.some((p) => p.id === savedId)) return savedId;
    if (saved.length > 0) return saved[0].id;
    return 'demo_last_christmas';
  });

  const activeProject = projects.find((p) => p.id === activeId) || projects[0];

  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [bgImageUrl, setBgImageUrl] = useState<string | null>(null);
  const [bgImageElement, setBgImageElement] = useState<HTMLImageElement | null>(null);

  const [tgState, setTgState] = useState<{
    isMiniApp: boolean;
    initData: string;
    user: TelegramUserInfo | null;
  }>({isMiniApp: false, initData: '', user: null});

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [seekVersion, setSeekVersion] = useState(0);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStage, setTranscribeStage] = useState('');
  const [transcribeError, setTranscribeError] = useState<string | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);

  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const bgObjectUrlRef = useRef<string | null>(null);
  const liveAudioRef = useRef<{projectId: string; blob: Blob; name: string; mimeType: string} | null>(null);
  const syntheticClockRef = useRef<number>(0);
  const lastRafRef = useRef<number>(0);

  // Initialize Telegram Mini App SDK safely
  useEffect(() => {
    setTgState(initTelegramMiniApp());
  }, []);

  useEffect(() => {
    persistProjects(projects);
  }, [projects]);

  useEffect(() => {
    persistActiveProjectId(activeProject.id);
  }, [activeProject.id]);

  // Fetch server Groq + Telegram + Blob availability
  useEffect(() => {
    fetch('/api/status')
      .then((res) => readJsonSafe<ServerStatus>(res))
      .then((parsed) => {
        if (parsed.ok && parsed.data) setServerStatus(parsed.data);
      })
      .catch(() => {});
  }, []);

  const refreshQuota = useCallback(() => {
    const headers: Record<string, string> = {'x-client-id': getOrCreateClientId()};
    if (tgState.initData) headers['x-telegram-init-data'] = tgState.initData;
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    fetch('/api/usage', {headers})
      .then((r) => readJsonSafe<QuotaSnapshot>(r))
      .then((parsed) => {
        if (parsed.ok && parsed.data) setQuota(parsed.data);
      })
      .catch(() => {});
  }, [tgState.initData, adminToken]);

  useEffect(() => {
    refreshQuota();
  }, [refreshQuota]);

  // Load media URL for active project
  useEffect(() => {
    let cancelled = false;
    setIsPlaying(false);
    setCurrentTime(0);
    syntheticClockRef.current = 0;
    setSeekVersion((v) => v + 1);
    setTranscribeError(null);

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    if (activeProject.audioSourceType === 'demo') {
      setAudioUrl(DEMO_MEDIA_URL);
      return;
    }

    if (activeProject.audioSourceType === 'indexeddb') {
      loadAudioBlob(activeProject.id).then((blob) => {
        if (cancelled) return;
        if (blob) {
          const url = URL.createObjectURL(blob);
          objectUrlRef.current = url;
          setAudioUrl(url);
        } else {
          setAudioUrl(null);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    setAudioUrl(null);
    return () => {
      cancelled = true;
    };
  }, [activeProject.id, activeProject.audioSourceType]);

  // Load custom background image from IndexedDB for active project
  useEffect(() => {
    let cancelled = false;
    if (bgObjectUrlRef.current) {
      URL.revokeObjectURL(bgObjectUrlRef.current);
      bgObjectUrlRef.current = null;
    }

    if (activeProject.bgImageSourceType === 'indexeddb') {
      loadBgImageBlob(activeProject.id).then((blob) => {
        if (cancelled) return;
        if (blob) {
          const url = URL.createObjectURL(blob);
          bgObjectUrlRef.current = url;
          setBgImageUrl(url);
          const img = new Image();
          img.onload = () => {
            if (!cancelled) setBgImageElement(img);
          };
          img.src = url;
        } else {
          setBgImageUrl(null);
          setBgImageElement(null);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    setBgImageUrl(null);
    setBgImageElement(null);
    return () => {
      cancelled = true;
    };
  }, [activeProject.id, activeProject.bgImageSourceType]);

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    lastRafRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastRafRef.current) / 1000);
      lastRafRef.current = now;
      const el = mediaRef.current;

      if (el && audioUrl) {
        setCurrentTime(el.currentTime);
      } else {
        const endDur = Math.max(
          5,
          activeProject.duration ||
            (activeProject.lines.length > 0
              ? activeProject.lines[activeProject.lines.length - 1].end + 4
              : 24)
        );
        syntheticClockRef.current += dt * playbackRate;
        if (syntheticClockRef.current >= endDur) {
          syntheticClockRef.current = 0;
          setIsPlaying(false);
        }
        setCurrentTime(syntheticClockRef.current);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioUrl, playbackRate, activeProject.duration, activeProject.lines]);

  const getLiveTime = useCallback(() => {
    const el = mediaRef.current;
    if (el && audioUrl) return el.currentTime;
    return syntheticClockRef.current;
  }, [audioUrl]);

  const updateActiveProject = useCallback(
    (updater: (prev: ProjectData) => ProjectData) => {
      setProjects((list) =>
        list.map((p) => (p.id === activeProject.id ? {...updater(p), updatedAt: Date.now()} : p))
      );
    },
    [activeProject.id]
  );

  const handleTogglePlay = useCallback(() => {
    const el = mediaRef.current;
    if (audioUrl && el) {
      if (isPlaying) {
        el.pause();
        setIsPlaying(false);
      } else {
        el.play()
          .then(() => {
            setIsPlaying(true);
            triggerHaptic('light');
          })
          .catch(() => setIsPlaying(false));
      }
    } else if (activeProject.lines.length > 0) {
      setIsPlaying((v) => !v);
      triggerHaptic('light');
    }
  }, [audioUrl, isPlaying, activeProject.lines.length]);

  const handleSeek = useCallback(
    (time: number) => {
      const safe = Math.max(0, Math.min(activeProject.duration || 120, time));
      if (mediaRef.current && audioUrl) {
        mediaRef.current.currentTime = safe;
      }
      syntheticClockRef.current = safe;
      setCurrentTime(safe);
      setSeekVersion((v) => v + 1);
    },
    [activeProject.duration, audioUrl]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (exportOpen || manualOpen || guideOpen) return;
      e.preventDefault();
      handleTogglePlay();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, exportOpen, manualOpen, guideOpen]);

  const handleUploadFile = async (file: File) => {
    setTranscribeError(null);
    if (!file || file.size === 0) {
      setTranscribeError("Fayl bo'sh (0 bayt). Iltimos, boshqa audio yoki video fayl tanlang.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setTranscribeError('Fayl hajmi 25 MB dan oshmasligi kerak. Kichikroq audio yuklang.');
      return;
    }

    // Keep live File reference in RAM (avoids iOS Telegram WebView IndexedDB Blob 0-byte bug!)
    liveAudioRef.current = {
      projectId: activeProject.id,
      blob: file,
      name: file.name,
      mimeType: file.type || 'audio/mpeg',
    };

    // Persist in IndexedDB in background (never blocks immediate transcription)
    saveAudioBlob(activeProject.id, file).catch(() => {});
    const tempUrl = URL.createObjectURL(file);

    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = tempUrl;
    const probedDuration = await new Promise<number>((resolve) => {
      const timer = setTimeout(() => resolve(0), 2500);
      probe.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve(Number.isFinite(probe.duration) ? probe.duration : 0);
      };
      probe.onerror = () => {
        clearTimeout(timer);
        resolve(0);
      };
    });

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    objectUrlRef.current = tempUrl;
    setAudioUrl(tempUrl);

    const newFileName = slugifyFileName(file.name, '.js');
    const newName = file.name.replace(/\.[^/.]+$/, '').slice(0, 42) || activeProject.name;
    updateActiveProject((prev) => ({
      ...prev,
      name: newName,
      fileName: newFileName,
      audioName: file.name,
      audioSourceType: 'indexeddb',
      audioMimeType: file.type || 'audio/mpeg',
      duration: probedDuration > 0 ? Number(probedDuration.toFixed(2)) : prev.duration,
      settings: {
        ...prev.settings,
        outroTitle: makeOutroTitle(file.name),
      },
    }));
    setCurrentTime(0);
    setSeekVersion((v) => v + 1);
    triggerHaptic('success');
  };

  const handleUploadBgImage = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    if (file.size > 10 * 1024 * 1024) return;
    await saveBgImageBlob(activeProject.id, file);
    const url = URL.createObjectURL(file);
    if (bgObjectUrlRef.current) URL.revokeObjectURL(bgObjectUrlRef.current);
    bgObjectUrlRef.current = url;
    setBgImageUrl(url);

    const img = new Image();
    img.onload = () => setBgImageElement(img);
    img.src = url;

    updateActiveProject((prev) => ({
      ...prev,
      bgImageSourceType: 'indexeddb',
      bgImageName: file.name,
    }));
    triggerHaptic('light');
  };

  const handleRemoveBgImage = async () => {
    await deleteBgImageBlob(activeProject.id);
    if (bgObjectUrlRef.current) {
      URL.revokeObjectURL(bgObjectUrlRef.current);
      bgObjectUrlRef.current = null;
    }
    setBgImageUrl(null);
    setBgImageElement(null);
    updateActiveProject((prev) => ({
      ...prev,
      bgImageSourceType: 'none',
      bgImageName: undefined,
    }));
  };

  const handleTranscribe = async () => {
    if (activeProject.audioSourceType === 'none') return;
    setTranscribeError(null);
    setIsTranscribing(true);
    setTranscribeStage('Audio tayyorlanmoqda...');

    try {
      let blob: Blob | null = null;
      let filename = activeProject.audioName || 'audio.mp3';
      let mimeType = activeProject.audioMimeType || 'audio/mpeg';

      if (activeProject.audioSourceType === 'demo') {
        const res = await fetch(DEMO_MEDIA_URL);
        if (!res.ok) throw new Error("Demo audio yuklanmadi.");
        blob = await res.blob();
        filename = 'demo_last_christmas.mp4';
        mimeType = blob.type || 'video/mp4';
      } else if (liveAudioRef.current && liveAudioRef.current.projectId === activeProject.id) {
        blob = liveAudioRef.current.blob;
        filename = liveAudioRef.current.name || filename;
        mimeType = liveAudioRef.current.mimeType || mimeType;
      } else {
        blob = await loadAudioBlob(activeProject.id);
      }

      if (!blob || blob.size === 0) {
        throw new Error('Audio fayl topilmadi yoki bo\'sh. Iltimos, faylni qaytadan yuklang.');
      }

      // Convert to raw ArrayBuffer in RAM to bypass iOS WKWebView FormData/IndexedDB Blob corruption
      const rawBytes = await blob.arrayBuffer();
      if (rawBytes.byteLength === 0) {
        throw new Error("Fayl ma'lumotlarini o'qib bo'lmadi. Boshqa fayl tanlab ko'ring.");
      }

      // Pure ASCII sanitized filename for HTTP header compatibility (fixes '?' and en-dash '–' bugs)
      const extMatch = filename.match(/\.(mp3|wav|m4a|mp4|mpeg|mpga|ogg|oga|flac|webm|mov)$/i);
      const safeExt = extMatch ? extMatch[0].toLowerCase() : '.mp3';
      const safeAsciiName =
        (filename.replace(/\.[^/.]+$/, '').replace(/[^\w.-]/g, '_').replace(/_+/g, '_').slice(0, 60) ||
          'audio_track') + safeExt;

      // If file > 3.5 MB and Vercel Blob is connected, upload directly to Blob (bypasses Vercel 4.5 MB limit -> up to 25 MB!)
      const DIRECT_BLOB_THRESHOLD = 3.5 * 1024 * 1024;
      const reqHeaders: Record<string, string> = {'x-client-id': getOrCreateClientId()};
      if (tgState.initData) reqHeaders['x-telegram-init-data'] = tgState.initData;
      if (adminToken) reqHeaders.Authorization = `Bearer ${adminToken}`;

      let response: Response;
      if (serverStatus?.blobConfigured && rawBytes.byteLength > DIRECT_BLOB_THRESHOLD) {
        setTranscribeStage('Katta fayl Vercel Blobga yuklanmoqda...');
        const blobUrl = await uploadTempBlobToVercel(
          new Blob([rawBytes], {type: mimeType || 'audio/mpeg'}),
          safeAsciiName,
          mimeType || 'audio/mpeg',
          (pct) => setTranscribeStage(`Fayl yuklanmoqda... ${pct}%`),
          serverStatus?.blobAccess === 'public' ? 'public' : 'private'
        );
        setTranscribeStage('Groq Whisper tahlil qilmoqda...');
        response = await fetch('/api/transcribe', {
          method: 'POST',
          headers: {
            ...reqHeaders,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            blobUrl,
            fileName: safeAsciiName,
            mimeType: mimeType || 'audio/mpeg',
            language: activeProject.language,
            initData: tgState.initData,
          }),
        });
      } else {
        setTranscribeStage('Groq Whisper tahlil qilmoqda...');
        response = await fetch('/api/transcribe', {
          method: 'POST',
          headers: {
            ...reqHeaders,
            'Content-Type': 'application/octet-stream',
            'x-file-name': safeAsciiName,
            'x-file-mime': mimeType || 'audio/mpeg',
            'x-audio-language': activeProject.language,
          },
          body: rawBytes,
        });
      }

      const parsed = await readJsonSafe<
        TranscriptionResult & {
          error?: string;
          quota?: QuotaSnapshot;
        }
      >(response);
      const payload = parsed.data;
      if (payload?.quota) setQuota(payload.quota);
      if (!parsed.ok || !payload) {
        throw new Error(parsed.error || payload?.error || 'Transkripsiya xatoligi yuz berdi.');
      }

      setTranscribeStage('Subtitr qatorlari tuzilmoqda...');
      const newLines = buildLinesFromGroq(payload.words || [], payload.segments || [], 'mixed');
      if (newLines.length === 0) {
        throw new Error("Audioda aniq nutq yoki qo'shiq matni topilmadi.");
      }

      updateActiveProject((prev) => ({
        ...prev,
        duration: payload.duration > 0 ? Math.max(prev.duration, payload.duration) : prev.duration,
        lines: newLines,
      }));
      handleSeek(0);
      triggerHaptic('success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Transkripsiya amalga oshmadi.';
      setTranscribeError(msg);
      triggerHaptic('error');
    } finally {
      setIsTranscribing(false);
      setTranscribeStage('');
    }
  };

  const handleLoadDemo = () => {
    const existing = projects.find((p) => p.id === 'demo_last_christmas');
    if (existing) {
      setActiveId(existing.id);
      return;
    }
    const demo = createDemoProject();
    setProjects((prev) => [demo, ...prev]);
    setActiveId(demo.id);
  };

  const handleCreateProject = () => {
    const proj = createEmptyProject();
    setProjects((prev) => [proj, ...prev]);
    setActiveId(proj.id);
  };

  const handleDeleteProject = (id: string) => {
    if (projects.length <= 1) return;
    const next = projects.filter((p) => p.id !== id);
    setProjects(next);
    if (activeId === id) {
      setActiveId(next[0].id);
    }
    deleteAudioBlob(id);
    deleteBgImageBlob(id);
  };

  const handleUpdateSettings = (patch: Partial<VisualSettings>) => {
    updateActiveProject((prev) => ({
      ...prev,
      settings: {...prev.settings, ...patch},
    }));
  };

  const handleApplyManualLyrics = (text: string) => {
    const lines = buildLinesFromPlainText(text, activeProject.duration || 24);
    if (lines.length === 0) return;
    updateActiveProject((prev) => ({
      ...prev,
      lines,
      duration: Math.max(prev.duration, lines[lines.length - 1].end + 3),
    }));
    handleSeek(0);
  };

  const handleUpdateLineKind = (lineId: string, kind: LineKind) => {
    updateActiveProject((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => (line.id === lineId ? {...line, kind} : line)),
    }));
  };

  const handleCycleTokenRole = (lineId: string, tokenId: string) => {
    updateActiveProject((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        if (line.id !== lineId) return line;
        return {
          ...line,
          tokens: line.tokens.map((tok) => {
            if (tok.id !== tokenId) return tok;
            const nextIdx = (ROLE_CYCLE.indexOf(tok.role) + 1) % ROLE_CYCLE.length;
            return {...tok, role: ROLE_CYCLE[nextIdx]};
          }),
        };
      }),
    }));
  };

  const handleUpdateTokenText = (lineId: string, tokenId: string, text: string) => {
    updateActiveProject((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        if (line.id !== lineId) return line;
        return {
          ...line,
          tokens: line.tokens.map((tok) => (tok.id === tokenId ? {...tok, text} : tok)),
        };
      }),
    }));
  };

  const handleShiftLineTiming = (lineId: string, delta: number) => {
    updateActiveProject((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        if (line.id !== lineId) return line;
        const shift = line.start + delta < 0 ? -line.start : delta;
        return {
          ...line,
          start: Number((line.start + shift).toFixed(2)),
          end: Number((line.end + shift).toFixed(2)),
          tokens: line.tokens.map((tok) => ({
            ...tok,
            start: Number((tok.start + shift).toFixed(2)),
            end: Number((tok.end + shift).toFixed(2)),
          })),
        };
      }),
    }));
  };

  const handleAddLine = () => {
    const lastEnd =
      activeProject.lines.length > 0
        ? activeProject.lines[activeProject.lines.length - 1].end
        : currentTime;
    const start = Number((lastEnd + 0.3).toFixed(2));
    const newLine = {
      id: makeId('ln'),
      kind: 'code' as LineKind,
      start,
      end: Number((start + 2.4).toFixed(2)),
      tokens: [
        {id: makeId('tok'), text: 'yangi', start, end: start + 0.8, role: 'normal' as TokenRole},
        {
          id: makeId('tok'),
          text: 'qator',
          start: start + 0.8,
          end: start + 1.6,
          role: 'accent' as TokenRole,
        },
        {
          id: makeId('tok'),
          text: 'matni',
          start: start + 1.6,
          end: start + 2.4,
          role: 'argument' as TokenRole,
        },
      ],
    };
    updateActiveProject((prev) => ({
      ...prev,
      lines: [...prev.lines, newLine],
      duration: Math.max(prev.duration, newLine.end + 3),
    }));
  };

  const handleDeleteLine = (lineId: string) => {
    updateActiveProject((prev) => ({
      ...prev,
      lines: prev.lines.filter((l) => l.id !== lineId),
    }));
  };

  const handleApplyPattern = (pattern: 'mixed' | 'code' | 'comment' | 'plain') => {
    updateActiveProject((prev) => ({
      ...prev,
      lines: applySmartPattern(prev.lines, pattern),
    }));
  };

  return (
    <div className="ambient-backdrop safe-top safe-bottom flex h-screen w-full flex-col overflow-hidden text-[#F5F5FA]">
      {audioUrl && (
        <video
          ref={mediaRef}
          src={audioUrl}
          playsInline
          preload="auto"
          className="hidden"
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0 && Math.abs(dur - activeProject.duration) > 0.5) {
              updateActiveProject((prev) => ({...prev, duration: Number(dur.toFixed(2))}));
            }
          }}
          onEnded={() => setIsPlaying(false)}
        />
      )}

      {/* Translucent Liquid Glass Top Bar (3 zones) */}
      <header className="glass-bar flex h-14 shrink-0 items-center justify-between gap-8 border-b px-5">
        <span className="whitespace-nowrap shrink-0 text-base font-bold tracking-tight text-white">
          KodLyric Studio
        </span>

        <nav className="hidden items-center gap-6 text-xs font-medium text-[#A2A2B4] md:flex">
          <button
            type="button"
            onClick={handleLoadDemo}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
          >
            Demo
          </button>
          <a
            href="#subtitrlar"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
          >
            Subtitrlar
          </a>
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
          >
            Matn kiritish
          </button>
          <button
            type="button"
            onClick={() => setAdminOpen(true)}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
          >
            Admin
          </button>
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
          >
            Qo&apos;llanma
          </button>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label="Admin panel"
            onClick={() => setAdminOpen(true)}
            className="glass-btn flex h-8 w-8 items-center justify-center rounded-lg md:hidden"
          >
            <ShieldCheck className="h-4 w-4 text-[#FF5A6D]" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (isPlaying) handleTogglePlay();
              triggerHaptic('medium');
              setExportOpen(true);
            }}
            className="glass-btn-primary flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Videoni yuklab olish</span>
            <span className="sm:hidden">Eksport</span>
          </button>
        </div>
      </header>

      {/* Floating Liquid Glass Studio Workspace */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 lg:flex-row lg:overflow-hidden">
        <LeftSidebar
          projects={projects}
          activeProject={activeProject}
          serverStatus={serverStatus}
          quota={quota}
          isTranscribing={isTranscribing}
          transcribeStage={transcribeStage}
          transcribeError={transcribeError}
          onSelectProject={setActiveId}
          onCreateProject={handleCreateProject}
          onDeleteProject={handleDeleteProject}
          onLoadDemo={handleLoadDemo}
          onUploadFile={handleUploadFile}
          onTranscribe={handleTranscribe}
          onChangeLanguage={(language: TranscriptionLang) =>
            updateActiveProject((prev) => ({...prev, language}))
          }
          onOpenManualModal={() => setManualOpen(true)}
          onRenameProject={(name) => updateActiveProject((prev) => ({...prev, name}))}
        />

        <main className="flex min-h-[420px] min-w-0 flex-1 flex-col gap-3 lg:min-h-0">
          <CanvasStage
            project={activeProject}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            getLiveTime={getLiveTime}
            seekVersion={seekVersion}
            bgImageElement={bgImageElement}
          />

          <TimelineEditor
            lines={activeProject.lines}
            duration={activeProject.duration}
            currentTime={currentTime}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            hasAudio={Boolean(audioUrl)}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onChangePlaybackRate={setPlaybackRate}
            onUpdateLineKind={handleUpdateLineKind}
            onCycleTokenRole={handleCycleTokenRole}
            onUpdateTokenText={handleUpdateTokenText}
            onShiftLineTiming={handleShiftLineTiming}
            onAddLine={handleAddLine}
            onDeleteLine={handleDeleteLine}
            onApplyPattern={handleApplyPattern}
          />
        </main>

        <RightInspector
          fileName={activeProject.fileName}
          settings={activeProject.settings}
          bgImageUrl={bgImageUrl}
          bgImageName={activeProject.bgImageName}
          onUpdateSettings={handleUpdateSettings}
          onUpdateFileName={(fileName) => updateActiveProject((prev) => ({...prev, fileName}))}
          onUploadBgImage={handleUploadBgImage}
          onRemoveBgImage={handleRemoveBgImage}
        />
      </div>

      {/* Modals */}
      <ExportModal
        open={exportOpen}
        project={activeProject}
        audioUrl={audioUrl}
        bgImageElement={bgImageElement}
        telegramInitData={tgState.initData}
        isTelegramMiniApp={tgState.isMiniApp}
        serverStatus={serverStatus}
        adminToken={adminToken}
        quota={quota}
        onQuotaUpdated={setQuota}
        onClose={() => setExportOpen(false)}
      />

      <AdminPanelModal
        open={adminOpen}
        adminToken={adminToken}
        telegramInitData={tgState.initData}
        onAuthenticated={(token) => {
          setAdminToken(token);
        }}
        onLogout={() => {
          setAdminToken(null);
        }}
        onSettingsChanged={refreshQuota}
        onClose={() => setAdminOpen(false)}
      />

      <ManualLyricsModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onApply={handleApplyManualLyrics}
      />

      {guideOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md">
          <div className="glass-modal w-full max-w-lg rounded-2xl">
            <div className="flex items-center justify-between border-b border-white/12 px-5 py-4">
              <h2 className="text-base font-semibold text-[#F5F5FA]">
                Telegram Mini App va Vercel sozlash
              </h2>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Yopish"
                className="glass-btn rounded-lg p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs leading-relaxed text-[#D8D8E4]">
              <p>
                <strong className="text-white">1. Vercel Environment Variables:</strong> Vercel loyihangizga{' '}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">GROQ_API_KEY</code>,{' '}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">TELEGRAM_BOT_TOKEN</code>,{' '}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">TELEGRAM_MINI_APP_URL</code>,{' '}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">TELEGRAM_ADMIN_ID</code> va{' '}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">ADMIN_PASSWORD</code> kiriting.
              </p>
              <p>
                <strong className="text-white">2. Vercel Blob ulash:</strong> Vercel Dashboard → <strong>Storage → Create Database → Blob</strong> tanlang. Vercel avtomatik{' '}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">BLOB_READ_WRITE_TOKEN</code> qo&apos;shadi.
              </p>
              <p>
                <strong className="text-white">3. Bot Webhook (1 bosish):</strong> Yuqoridagi <strong>Admin → Bot va Limit</strong> bo&apos;limiga kirib, Vercel HTTPS manzilingizni yozing va <strong>Webhookni ulash</strong> tugmasini bosing. Shunda bot ko&apos;k/yashil tugmali panel bilan ishga tushadi!
              </p>
              <p>
                <strong className="text-white">4. @BotFather Mini App:</strong> <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">/mybots</code> → botingiz → <strong>Bot Settings → Menu Button → Configure menu button</strong> → Vercel HTTPS manzilingizni kiriting.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
