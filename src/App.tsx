import {useCallback, useEffect, useRef, useState} from 'react';
import {Bookmark, Check, FileUp, Film, Play, RotateCcw, ShieldCheck, Upload, Video, Wand2} from 'lucide-react';
import {Image as ImageIcon} from 'lucide-react';
import {GlassButton} from '@/components/liquid-glass/glass-button';
import {GlassTabs} from '@/components/liquid-glass/glass-tabs';
import {RangeSlider} from '@/components/liquid-glass/controls/RangeSlider';
import {Switch} from '@/components/liquid-glass/controls/Switch';
import {AdminPanelModal} from './components/AdminPanelModal';
import {CanvasStage} from './components/CanvasStage';
import {ExportModal} from './components/ExportModal';
import {TemplateThumb} from './components/TemplateThumb';
import {VideoGallery} from './components/VideoGallery';
import type {
  AspectRatio,
  LyricLine,
  ProjectData,
  QuotaSnapshot,
  ServerStatus,
  TemplateMode,
  ThemeMode,
  TranscriptionLang,
  TranscriptionResult,
  VisualSettings,
} from './types';
import {uploadTempBlobToVercel} from './utils/blobUpload';
import {
  CINEMA_COLOR_THEMES,
  CINEMA_FONTS,
  prepareCinema3D,
  type CinemaColorTheme,
  type CinemaFontId,
} from './utils/cinema3d';
import {getOrCreateClientId} from './utils/clientId';
import {createDemoProject, DEMO_MEDIA_URL} from './utils/demoData';
import {
  buildLinesFromGroq,
  buildLinesFromPlainText,
  buildLinesFromSrt,
  DEFAULT_SETTINGS,
  formatTimeShort,
  makeOutroTitle,
  slugifyFileName,
} from './utils/formatter';
import {readJsonSafe} from './utils/safeFetch';
import {loadStylePreset, saveStylePreset, type StylePreset} from './utils/stylePreset';
import {
  deleteAudioBlob,
  deleteBgImageBlob,
  deleteLogoBlob,
  loadActiveProjectId,
  loadAudioBlob,
  loadBgImageBlob,
  loadLogoBlob,
  loadSavedProjects,
  persistActiveProjectId,
  persistProjects,
  saveAudioBlob,
  saveBgImageBlob,
  saveLogoBlob,
} from './utils/storage';
import {initTelegramMiniApp, triggerHaptic} from './utils/telegram';
import {pruneLibrary} from './utils/videoLibrary';

const TEMPLATES: Array<{id: ThemeMode; name: string; desc: string}> = [
  {id: 'kod-sher', name: "Kod-She'r", desc: 'Qora fon · ulkan kod satrlar · glitch'},
  {id: 'cosmic-3d', name: '3D Motion', desc: "Kosmik 3D kinetik so'zlar · har kadrda yangi joy"},
  {id: 'cinema-3d', name: '3D Cinema', desc: "Haqiqiy 3D harflar · kosmik kamera · 60fps"},
  {id: 'real-code', name: 'Real Code', desc: 'VS Code uslubida haqiqiy kod: () ; . {} //'},
  {id: 'editor', name: 'Editor', desc: '3D suzuvchi kod muharriri oynasi'},
  {id: 'neon-terminal', name: 'Neon Terminal', desc: 'CRT terminal · yashil kod buyruqlari'},
  {id: 'js-code', name: 'JS kod', desc: 'Dot-chained JS va me kursor'},
  {id: 'visual-code', name: 'Visual Code', desc: 'Shisha IDE oynasi va tablar'},
  {id: 'terminal', name: 'Terminal', desc: 'Buyruq qatori va blok kursor'},
];

const LANG_OPTIONS: Array<{value: TranscriptionLang; label: string}> = [
  {value: 'auto', label: 'Til: avtomatik'},
  {value: 'uz', label: "Til: o'zbekcha"},
  {value: 'en', label: 'Til: inglizcha'},
  {value: 'ru', label: 'Til: ruscha'},
  {value: 'tr', label: 'Til: turkcha'},
];

function createEmptyProject(overrides?: Partial<VisualSettings>): ProjectData {
  const now = Date.now();
  return {
    id: `proj_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: 'Yangi trek',
    fileName: 'yangi_trek.js',
    audioName: '',
    audioSourceType: 'none',
    bgImageSourceType: 'none',
    logoSourceType: 'none',
    duration: 45,
    language: 'auto',
    lines: [],
    settings: {...DEFAULT_SETTINGS, theme: 'kod-sher', ...overrides},
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeProject(p: ProjectData): ProjectData {
  return {...p, settings: {...DEFAULT_SETTINGS, ...(p.settings || {})}};
}

function lineText(line: LyricLine): string {
  const raw = (line.rawText || line.tokens.map((t) => t.text).join(' ')).trim();
  if (!raw) return '';
  if (line.kind === 'comment') return raw.startsWith('//') ? raw : `// ${raw}`;
  return raw;
}

function linesToText(lines: LyricLine[]): string {
  return lines
    .map((l) => lineText(l))
    .filter(Boolean)
    .join('\n');
}

function presetSettingsPatch(preset: StylePreset): Partial<VisualSettings> {
  return {
    theme: preset.theme,
    templateMode: preset.templateMode,
    accentColor: preset.accentColor,
    argColor: preset.argColor,
    brandName: preset.brandName,
    tagline: preset.tagline,
    handle: preset.handle,
    songLine: preset.songLine,
    codeLang: preset.codeLang,
    useAiImages: preset.useAiImages,
    bgDarkness: preset.bgDarkness,
  };
}

export default function App() {
  const [projects, setProjects] = useState<ProjectData[]>(() => {
    const saved = loadSavedProjects().map(normalizeProject);
    if (saved.length > 0) return saved;
    return [createDemoProject()];
  });

  const [activeId, setActiveId] = useState<string>(() => {
    const saved = loadSavedProjects().map(normalizeProject);
    const savedId = loadActiveProjectId();
    if (savedId && saved.some((p) => p.id === savedId)) return savedId;
    if (saved.length > 0) return saved[0].id;
    return 'demo_last_christmas';
  });

  const activeProject = projects.find((p) => p.id === activeId) || projects[0];
  const settings = activeProject.settings;

  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [bgImageElement, setBgImageElement] = useState<HTMLImageElement | null>(null);
  const [bgVideoElement, setBgVideoElement] = useState<HTMLVideoElement | null>(null);
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);

  const [tgState, setTgState] = useState<{isMiniApp: boolean; initData: string}>({
    isMiniApp: false,
    initData: '',
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekVersion, setSeekVersion] = useState(0);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStage, setTranscribeStage] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [lyricsText, setLyricsText] = useState<string>(() => linesToText(activeProject.lines));

  const [exportOpen, setExportOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [presetMsg, setPresetMsg] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('kodlyric_admin_token_v1');
    } catch {
      return null;
    }
  });
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);

  useEffect(() => {
    try {
      if (adminToken) localStorage.setItem('kodlyric_admin_token_v1', adminToken);
      else localStorage.removeItem('kodlyric_admin_token_v1');
    } catch {
      // ignore
    }
  }, [adminToken]);

  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const logoUrlRef = useRef<string | null>(null);
  const liveAudioRef = useRef<{projectId: string; blob: Blob; name: string; mimeType: string} | null>(null);
  const syntheticClockRef = useRef<number>(0);
  const lastRafRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const lyricsFileRef = useRef<HTMLInputElement | null>(null);
  const bgUrlRef = useRef<string | null>(null);
  const defaultsAppliedRef = useRef(false);
  const retentionPrunedRef = useRef(false);

  useEffect(() => {
    const init = initTelegramMiniApp();
    setTgState({isMiniApp: init.isMiniApp, initData: init.initData});
  }, []);

  useEffect(() => {
    persistProjects(projects);
  }, [projects]);

  useEffect(() => {
    persistActiveProjectId(activeProject.id);
  }, [activeProject.id]);

  // Server status (Groq, Telegram, Blob, template defaults)
  useEffect(() => {
    fetch('/api/status')
      .then((res) => readJsonSafe<ServerStatus>(res))
      .then((parsed) => {
        if (parsed.ok && parsed.data) setServerStatus(parsed.data);
      })
      .catch(() => {});
  }, []);

  // Apply admin template defaults to untouched projects once
  useEffect(() => {
    if (!serverStatus?.templateDefaults || defaultsAppliedRef.current) return;
    defaultsAppliedRef.current = true;
    const t = serverStatus.templateDefaults;
    setProjects((list) =>
      list.map((p) => {
        const isUntouched =
          p.settings.fontSize === DEFAULT_SETTINGS.fontSize &&
          p.settings.grainIntensity === DEFAULT_SETTINGS.grainIntensity &&
          p.settings.glitchIntensity === DEFAULT_SETTINGS.glitchIntensity &&
          p.settings.bgDarkness === DEFAULT_SETTINGS.bgDarkness;
        if (!isUntouched) return p;
        return {
          ...p,
          settings: {
            ...p.settings,
            fontSize: t.fontSize,
            grainIntensity: t.grain,
            glitchIntensity: t.glitch,
            bgDarkness: typeof t.bgDarkness === 'number' ? t.bgDarkness : p.settings.bgDarkness,
          },
        };
      })
    );
  }, [serverStatus]);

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

  // Auto-library retention: admin keeps everything forever; regular users'
  // videos and projects are removed automatically after 7 days.
  useEffect(() => {
    if (!quota || retentionPrunedRef.current) return;
    retentionPrunedRef.current = true;
    const isAdmin = Boolean(quota.unlimited);
    void pruneLibrary(isAdmin).catch(() => {});
    if (isAdmin) return;

    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const currentActiveId = activeId;
    setProjects((list) => {
      const stale = list.filter((p) => p.id !== currentActiveId && p.updatedAt < cutoff);
      if (stale.length === 0) return list;
      for (const p of stale) {
        void deleteAudioBlob(p.id);
        void deleteLogoBlob(p.id);
        void deleteBgImageBlob(p.id);
      }
      return list.filter((p) => p.id === currentActiveId || p.updatedAt >= cutoff);
    });
  }, [quota, activeId]);

  // Load audio for active project
  useEffect(() => {
    let cancelled = false;
    setIsPlaying(false);
    setCurrentTime(0);
    syntheticClockRef.current = 0;
    setSeekVersion((v) => v + 1);
    setTranscribeError(null);
    setLyricsText(linesToText(activeProject.lines));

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject.id, activeProject.audioSourceType]);

  // iOS WebKit does not start loading a display:none media element — nudge it once a source is set
  useEffect(() => {
    const el = mediaRef.current;
    if (el && audioUrl) {
      try {
        el.load();
      } catch {
        // ignore
      }
    }
  }, [audioUrl]);

  // 3D Cinema: warm up fonts/WebGL scene and analyse the song energy for the live preview
  useEffect(() => {
    if (activeProject.settings.theme !== 'cinema-3d') return;
    const url = activeProject.audioSourceType === 'demo' ? DEMO_MEDIA_URL : audioUrl || undefined;
    void prepareCinema3D(activeProject, {audioUrl: url}).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeProject.id,
    activeProject.settings.theme,
    activeProject.settings.cinemaFont,
    activeProject.audioSourceType,
    activeProject.audioName,
    activeProject.duration,
    audioUrl,
  ]);

  // Load background photo/video for active project
  useEffect(() => {
    let cancelled = false;
    setBgImageElement(null);
    setBgVideoElement(null);
    if (bgUrlRef.current) {
      URL.revokeObjectURL(bgUrlRef.current);
      bgUrlRef.current = null;
    }
    if (activeProject.bgImageSourceType === 'indexeddb') {
      loadBgImageBlob(activeProject.id).then((blob) => {
        if (cancelled || !blob) return;
        const url = URL.createObjectURL(blob);
        bgUrlRef.current = url;
        if (blob.type.startsWith('video/')) {
          const v = document.createElement('video');
          v.src = url;
          v.muted = true;
          v.loop = true;
          v.playsInline = true;
          v.onloadeddata = () => {
            if (cancelled) return;
            setBgVideoElement(v);
            v.play().catch(() => {});
          };
          v.load();
        } else {
          const img = new Image();
          img.onload = () => {
            if (!cancelled) setBgImageElement(img);
          };
          img.src = url;
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeProject.id, activeProject.bgImageSourceType]);

  // Load logo for active project
  useEffect(() => {
    let cancelled = false;
    if (logoUrlRef.current) {
      URL.revokeObjectURL(logoUrlRef.current);
      logoUrlRef.current = null;
    }
    setLogoImage(null);
    if (activeProject.logoSourceType === 'indexeddb') {
      loadLogoBlob(activeProject.id).then((blob) => {
        if (cancelled || !blob) return;
        const url = URL.createObjectURL(blob);
        logoUrlRef.current = url;
        const img = new Image();
        img.onload = () => {
          if (!cancelled) setLogoImage(img);
        };
        img.src = url;
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeProject.id, activeProject.logoSourceType]);

  // Playback clock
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
        const endDur = Math.max(4, activeProject.duration || 45);
        syntheticClockRef.current += dt;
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
  }, [isPlaying, audioUrl, activeProject.duration]);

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
        try {
          if (el.readyState === 0) el.load();
        } catch {
          // ignore
        }
        el.play()
          .then(() => {
            setIsPlaying(true);
            triggerHaptic('light');
          })
          .catch(() => setIsPlaying(false));
      }
    } else {
      setIsPlaying((v) => !v);
    }
  }, [audioUrl, isPlaying]);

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

  const handleUploadFile = async (file: File) => {
    setTranscribeError(null);
    if (!file || file.size === 0) {
      setTranscribeError("Fayl bo'sh (0 bayt). Boshqa audio yoki video fayl tanlang.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setTranscribeError('Fayl hajmi 25 MB dan oshmasligi kerak. Kichikroq audio yuklang.');
      return;
    }

    liveAudioRef.current = {
      projectId: activeProject.id,
      blob: file,
      name: file.name,
      mimeType: file.type || 'audio/mpeg',
    };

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
      duration: probedDuration > 0 ? Number(probedDuration.toFixed(2)) : 30,
      lines: [],
      settings: {
        ...prev.settings,
        outroTitle: makeOutroTitle(file.name),
      },
    }));
    setLyricsText('');
    setCurrentTime(0);
    setSeekVersion((v) => v + 1);
    triggerHaptic('success');
  };

  const handleUploadLogo = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    if (file.size > 5 * 1024 * 1024) return;
    await saveLogoBlob(activeProject.id, file);
    const url = URL.createObjectURL(file);
    if (logoUrlRef.current) URL.revokeObjectURL(logoUrlRef.current);
    logoUrlRef.current = url;
    const img = new Image();
    img.onload = () => setLogoImage(img);
    img.src = url;
    updateActiveProject((prev) => ({
      ...prev,
      logoSourceType: 'indexeddb',
      logoName: file.name,
    }));
    triggerHaptic('light');
  };

  const handleRemoveLogo = async () => {
    await deleteLogoBlob(activeProject.id);
    if (logoUrlRef.current) {
      URL.revokeObjectURL(logoUrlRef.current);
      logoUrlRef.current = null;
    }
    setLogoImage(null);
    updateActiveProject((prev) => ({
      ...prev,
      logoSourceType: 'none',
      logoName: undefined,
    }));
  };

  const handleUploadBgFile = async (file: File) => {
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isImage && !isVideo) return;
    if (file.size > 25 * 1024 * 1024) {
      setTranscribeError('Fon fayli 25 MB dan oshmasligi kerak.');
      return;
    }
    await saveBgImageBlob(activeProject.id, file);
    updateActiveProject((prev) => ({
      ...prev,
      bgImageSourceType: 'indexeddb',
      bgImageName: file.name,
    }));
    triggerHaptic('light');
  };

  const handleRemoveBg = async () => {
    await deleteBgImageBlob(activeProject.id);
    if (bgUrlRef.current) {
      URL.revokeObjectURL(bgUrlRef.current);
      bgUrlRef.current = null;
    }
    setBgImageElement(null);
    setBgVideoElement(null);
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
    setUploadPct(null);
    setTranscribeStage('Audio tayyorlanmoqda...');

    try {
      let blob: Blob | null = null;
      let filename = activeProject.audioName || 'audio.mp3';
      let mimeType = activeProject.audioMimeType || 'audio/mpeg';

      if (activeProject.audioSourceType === 'demo') {
        const res = await fetch(DEMO_MEDIA_URL);
        if (!res.ok) throw new Error('Demo audio yuklanmadi.');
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
        throw new Error("Audio fayl topilmadi yoki bo'sh. Iltimos, faylni qaytadan yuklang.");
      }

      const rawBytes = await blob.arrayBuffer();
      if (rawBytes.byteLength === 0) {
        throw new Error("Fayl ma'lumotlarini o'qib bo'lmadi. Boshqa fayl tanlab ko'ring.");
      }

      const MIME_EXT: Record<string, string> = {
        'audio/mpeg': '.mp3',
        'audio/mp3': '.mp3',
        'audio/mp4': '.m4a',
        'audio/x-m4a': '.m4a',
        'audio/m4a': '.m4a',
        'audio/wav': '.wav',
        'audio/x-wav': '.wav',
        'audio/ogg': '.ogg',
        'audio/flac': '.flac',
        'audio/webm': '.webm',
        'video/mp4': '.mp4',
        'video/webm': '.webm',
        'video/quicktime': '.mov',
      };
      const extMatch = filename.match(/\.(mp3|wav|m4a|mp4|mpeg|mpga|ogg|oga|flac|webm|mov)$/i);
      const safeExt = extMatch
        ? extMatch[0].toLowerCase()
        : MIME_EXT[(mimeType || '').toLowerCase()] || '.mp3';
      const safeAsciiName =
        (filename.replace(/\.[^/.]+$/, '').replace(/[^\w.-]/g, '_').replace(/_+/g, '_').slice(0, 60) ||
          'audio_track') + safeExt;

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
          (pct) => {
            setUploadPct(Math.round(pct));
            setTranscribeStage(`Fayl yuklanmoqda... ${Math.round(pct)}%`);
          },
          serverStatus?.blobAccess === 'public' ? 'public' : 'private'
        );
        setTranscribeStage('Groq Whisper tahlil qilmoqda...');
        response = await fetch('/api/transcribe', {
          method: 'POST',
          headers: {...reqHeaders, 'Content-Type': 'application/json'},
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
        TranscriptionResult & {error?: string; quota?: QuotaSnapshot}
      >(response);
      const payload = parsed.data;
      if (payload?.quota) setQuota(payload.quota);
      if (!parsed.ok || !payload) {
        throw new Error(parsed.error || payload?.error || 'Transkripsiya xatoligi yuz berdi.');
      }

      setTranscribeStage('Subtitr qatorlari tuzilmoqda...');
      const newLines = buildLinesFromGroq(payload.words || [], payload.segments || [], 'mixed')
        .slice()
        .sort((a, b) => a.start - b.start);
      if (newLines.length === 0) {
        throw new Error("Audioda aniq nutq yoki qo'shiq matni topilmadi.");
      }

      updateActiveProject((prev) => ({
        ...prev,
        duration: payload.duration > 0 ? Number(payload.duration.toFixed(2)) : prev.duration,
        lines: newLines,
      }));
      setLyricsText(linesToText(newLines));
      handleSeek(0);
      triggerHaptic('success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Transkripsiya amalga oshmadi.';
      setTranscribeError(msg);
      triggerHaptic('error');
    } finally {
      setIsTranscribing(false);
      setUploadPct(null);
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

  const handleCreateProject = async () => {
    const defaults = serverStatus?.templateDefaults;
    const overrides: Partial<VisualSettings> = {};
    if (defaults) {
      overrides.fontSize = defaults.fontSize;
      overrides.grainIntensity = defaults.grain;
      overrides.glitchIntensity = defaults.glitch;
      if (typeof defaults.bgDarkness === 'number') overrides.bgDarkness = defaults.bgDarkness;
    }
    const proj = createEmptyProject(overrides);
    const preset = loadStylePreset();
    if (preset) {
      proj.settings = {...proj.settings, ...presetSettingsPatch(preset)};
      if (proj.audioSourceType === 'none') {
        if (preset.theme === 'kod-sher') proj.duration = preset.templateMode === 'fast' ? 33 : 45;
        else if (preset.theme === 'real-code') proj.duration = 15;
        else if (preset.theme === 'cosmic-3d' || preset.theme === 'cinema-3d') proj.duration = 30;
      }
      if (preset.hasLogo) {
        const blob = await loadAudioBlob('preset_logo');
        if (blob) {
          await saveLogoBlob(proj.id, blob);
          proj.logoSourceType = 'indexeddb';
          proj.logoName = preset.logoName;
        }
      }
    }
    setProjects((prev) => [proj, ...prev]);
    setActiveId(proj.id);
    setLyricsText('');
  };

  const handleDeleteProject = (id: string) => {
    if (projects.length <= 1) return;
    const next = projects.filter((p) => p.id !== id);
    setProjects(next);
    if (activeId === id) setActiveId(next[0].id);
    deleteAudioBlob(id);
    deleteLogoBlob(id);
  };

  const handleUpdateSettings = (patch: Partial<VisualSettings>) => {
    updateActiveProject((prev) => ({
      ...prev,
      settings: {...prev.settings, ...patch},
    }));
  };

  const handleLyricsChange = (value: string) => {
    setLyricsText(value);
    const dur =
      activeProject.duration > 0 ? activeProject.duration : settings.templateMode === 'fast' ? 33 : 45;
    updateActiveProject((prev) => ({
      ...prev,
      lines: buildLinesFromPlainText(value, dur),
    }));
  };

  const handleTemplateChange = (theme: ThemeMode) => {
    updateActiveProject((prev) => {
      const nextMode = prev.settings.templateMode || 'slow';
      const isNoAudio = prev.audioSourceType === 'none';
      const nextDuration = isNoAudio
        ? theme === 'kod-sher'
          ? nextMode === 'fast'
            ? 33
            : 45
          : theme === 'real-code'
            ? 15
            : theme === 'cosmic-3d' || theme === 'cinema-3d'
              ? 30
              : prev.duration
        : prev.duration;
      const nextSettings = {...prev.settings, theme};
      const usingAppDefaults =
        prev.settings.accentColor.toLowerCase() === DEFAULT_SETTINGS.accentColor.toLowerCase() &&
        prev.settings.argColor.toLowerCase() === DEFAULT_SETTINGS.argColor.toLowerCase();
      if (usingAppDefaults && (theme === 'real-code' || theme === 'kod-sher')) {
        nextSettings.accentColor = '#ff2b3d';
        nextSettings.argColor = theme === 'real-code' ? '#ffd33d' : '#ffb84d';
      }
      return {
        ...prev,
        duration: nextDuration,
        settings: nextSettings,
        lines:
          nextDuration !== prev.duration ? buildLinesFromPlainText(lyricsText, nextDuration) : prev.lines,
      };
    });
    handleSeek(0);
  };

  const handleModeChange = (mode: TemplateMode) => {
    updateActiveProject((prev) => {
      const nextDuration = prev.audioSourceType === 'none' ? (mode === 'fast' ? 33 : 45) : prev.duration;
      return {
        ...prev,
        duration: nextDuration,
        settings: {...prev.settings, templateMode: mode},
        lines:
          nextDuration !== prev.duration ? buildLinesFromPlainText(lyricsText, nextDuration) : prev.lines,
      };
    });
    handleSeek(0);
  };

  const handleImportLyricsFile = async (file: File) => {
    try {
      const text = await file.text();
      if (!text.trim()) {
        setTranscribeError("Fayl bo'sh.");
        return;
      }
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.srt') || text.includes('-->')) {
        const lines = buildLinesFromSrt(text);
        if (lines.length === 0) {
          setTranscribeError("SRT fayldan vaqtli qatorlar topilmadi.");
          return;
        }
        const lastEnd = lines[lines.length - 1].end;
        updateActiveProject((prev) => ({
          ...prev,
          lines,
          duration: prev.audioSourceType === 'none' ? Number((lastEnd + 0.4).toFixed(2)) : prev.duration,
        }));
        setLyricsText(linesToText(lines));
      } else {
        const clean = text
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .join('\n');
        const lines = buildLinesFromPlainText(clean, activeProject.duration > 0 ? activeProject.duration : 45);
        if (lines.length === 0) {
          setTranscribeError("Matn fayldan qatorlar topilmadi.");
          return;
        }
        updateActiveProject((prev) => ({...prev, lines}));
        setLyricsText(clean);
      }
      setTranscribeError(null);
    } catch {
      setTranscribeError("Faylni o'qib bo'lmadi.");
    }
  };

  const handleSavePreset = async () => {
    let hasLogo = false;
    if (activeProject.logoSourceType === 'indexeddb') {
      const blob = await loadLogoBlob(activeProject.id);
      if (blob) {
        await saveAudioBlob('preset_logo', blob);
        hasLogo = true;
      }
    }
    saveStylePreset(settings, activeProject.logoName, hasLogo);
    setPresetMsg('Uslub saqlandi ✓');
    setTimeout(() => setPresetMsg(null), 2500);
  };

  const handleApplyPreset = async () => {
    const preset = loadStylePreset();
    if (!preset) {
      setPresetMsg("Saqlangan uslub yo'q");
      setTimeout(() => setPresetMsg(null), 2500);
      return;
    }
    let logoSrc: 'indexeddb' | 'none' = activeProject.logoSourceType || 'none';
    let logoName = activeProject.logoName;
    if (preset.hasLogo) {
      const blob = await loadAudioBlob('preset_logo');
      if (blob) {
        await saveLogoBlob(activeProject.id, blob);
        logoSrc = 'indexeddb';
        logoName = preset.logoName;
      }
    }
    updateActiveProject((prev) => ({
      ...prev,
      logoSourceType: logoSrc,
      logoName,
      settings: {...prev.settings, ...presetSettingsPatch(preset)},
    }));
    setPresetMsg("Uslub qo'llandi ✓");
    setTimeout(() => setPresetMsg(null), 2500);
  };

  const hasAudio = activeProject.audioSourceType !== 'none';
  const isKodSher = settings.theme === 'kod-sher';
  const isRealCode = settings.theme === 'real-code';
  const isCinema = settings.theme === 'cinema-3d';
  const cinemaKeyWords = settings.cinemaKeyWords || [];
  const cinemaWordCandidates = isCinema
    ? Array.from(
        new Set(
          activeProject.lines
            .flatMap((line) => line.tokens || [])
            .map((tk) => (tk.text || '').trim().toLowerCase())
            .filter((word) => word.replace(/[^\p{L}\p{N}]/gu, '').length >= 3)
        )
      ).slice(0, 24)
    : [];
  const modeOptions: Array<{value: TemplateMode; label: string}> = [
    {value: 'slow', label: 'Sekin · 45s'},
    {value: 'fast', label: 'Tez · 33s'},
  ];

  return (
    <div className="ambient-backdrop safe-top safe-bottom min-h-screen w-full text-[#F5F5FA]">
      {audioUrl && (
        <video
          ref={mediaRef}
          src={audioUrl}
          playsInline
          preload="auto"
          aria-hidden="true"
          tabIndex={-1}
          style={{position: 'fixed', left: 0, top: 0, width: '2px', height: '2px', opacity: 0, pointerEvents: 'none'}}
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0 && Math.abs(dur - activeProject.duration) > 0.5) {
              updateActiveProject((prev) => ({...prev, duration: Number(dur.toFixed(2))}));
            }
          }}
          onEnded={() => setIsPlaying(false)}
        />
      )}

      {/* Top bar */}
      <header className="glass-bar sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4">
        <span className="text-base font-extrabold tracking-tight text-white">
          Just<span className="text-[#FF5A6D]">Video</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleLoadDemo}
            className="rounded-full px-2 py-1 text-[11px] font-semibold text-[#C9C9D4] transition-colors hover:text-white"
          >
            Demo
          </button>
          <GlassButton
            size="md"
            material="tinted"
            className="w-10 !px-0 bg-white/10 text-white"
            aria-label="Mening videolarim"
            icon={<Film className="h-4 w-4" />}
            onClick={() => setGalleryOpen(true)}
          />
          <GlassButton
            size="md"
            material="tinted"
            className="w-10 !px-0 bg-white/10 text-white"
            aria-label="Admin panel"
            icon={<ShieldCheck className="h-4 w-4" />}
            onClick={() => setAdminOpen(true)}
          />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[460px] flex-col gap-3 px-3 pb-12 pt-3">
        {/* Live preview */}
        <section className="flex flex-col gap-2">
          <CanvasStage
            project={activeProject}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            getLiveTime={getLiveTime}
            seekVersion={seekVersion}
            bgImageElement={bgImageElement}
            bgVideoElement={bgVideoElement}
            logoImage={logoImage}
          />
          <div className="flex items-center justify-center gap-3">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white/12 text-white"
              icon={
                isPlaying ? (
                  <span className="block h-3 w-3 rounded-[2px] bg-current" />
                ) : (
                  <Play className="h-4 w-4" />
                )
              }
              onClick={handleTogglePlay}
            >
              {isPlaying ? 'Pauza' : 'Ijro etish'}
            </GlassButton>
            <GlassButton
              size="md"
              className="w-10 !px-0 text-white"
              aria-label="Boshiga qaytish"
              icon={<RotateCcw className="h-4 w-4" />}
              onClick={() => handleSeek(0)}
            />
            <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
              {formatTimeShort(currentTime)} / {formatTimeShort(activeProject.duration || 45)}
            </span>
          </div>
        </section>

        {/* Projects strip */}
        <section className="glass-panel flex items-center gap-2 overflow-x-auto rounded-2xl p-2">
          {projects.map((proj) => {
            const active = proj.id === activeProject.id;
            return (
              <button
                key={proj.id}
                type="button"
                onClick={() => setActiveId(proj.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-all ${
                  active
                    ? 'bg-[#ff2b3d] text-white shadow-[0_6px_18px_rgba(255,43,61,0.35)]'
                    : 'bg-white/8 text-[#C9C9D4] hover:bg-white/15'
                }`}
              >
                {proj.name.slice(0, 22)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleCreateProject}
            className="shrink-0 rounded-full border border-dashed border-white/25 px-3 py-1.5 text-[11px] font-semibold text-[#F5F5FA] hover:border-white/50"
          >
            + Yangi
          </button>
          {projects.length > 1 && activeProject.id !== 'demo_last_christmas' && (
            <button
              type="button"
              onClick={() => handleDeleteProject(activeProject.id)}
              className="shrink-0 rounded-full px-2 py-1.5 text-[11px] text-[#A2A2B4] hover:text-[#FF5A6D]"
            >
              O&apos;chirish
            </button>
          )}
        </section>

        {/* STEP 1 — Song */}
        <section className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold tracking-wide text-white">1 · Qo&apos;shiq yuklash</h3>
            {hasAudio && !isTranscribing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-400">
                <Check className="h-3 w-3" /> Yuklandi
              </span>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/mp4,video/webm,video/quicktime,.mp3,.wav,.m4a,.ogg,.flac"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadFile(file);
              e.target.value = '';
            }}
          />

          {!hasAudio ? (
            <div className="mt-3">
              <GlassButton
                material="tinted"
                size="lg"
                className="w-full bg-[#ff2b3d] text-white"
                icon={<Upload className="h-4 w-4" />}
                onClick={() => fileInputRef.current?.click()}
              >
                Qo&apos;shiq yoki video yuklash
              </GlassButton>
              <p className="mt-2 text-center text-[10px] text-[#A2A2B4]">
                MP3, WAV, M4A, MP4 · 25 MB gacha
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2">
                <span className="min-w-0 truncate font-mono text-[11px] text-[#E8E8F0]">
                  {activeProject.audioName || 'Audio tayyor'}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                  {formatTimeShort(activeProject.duration)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[11px] font-semibold text-[#FF8A99] hover:text-white"
              >
                Boshqa qo&apos;shiq tanlash
              </button>
            </div>
          )}

          {isTranscribing && (
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-[#C9C9D4]">
                <span className="truncate">{transcribeStage || 'Ishlanmoqda...'}</span>
                {uploadPct !== null && <span className="font-mono tabular-nums">{uploadPct}%</span>}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#ff2b3d] to-[#ff8a99] transition-all"
                  style={{width: `${uploadPct ?? 35}%`}}
                />
              </div>
            </div>
          )}

          {hasAudio && (
            <div className="mt-3 flex items-center gap-2">
              <select
                value={activeProject.language}
                onChange={(e) =>
                  updateActiveProject((prev) => ({
                    ...prev,
                    language: e.target.value as TranscriptionLang,
                  }))
                }
                className="glass-input min-w-0 flex-1 rounded-lg px-2 py-2 text-[11px]"
              >
                {LANG_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value} className="bg-[#121218] text-white">
                    {o.label}
                  </option>
                ))}
              </select>
              <GlassButton
                size="md"
                material="tinted"
                className="shrink-0 bg-white/12 text-white"
                disabled={isTranscribing}
                icon={<Wand2 className="h-4 w-4" />}
                onClick={handleTranscribe}
              >
                {isTranscribing ? 'Aniqlanmoqda...' : 'Whisper'}
              </GlassButton>
            </div>
          )}

          {transcribeError && (
            <p className="mt-2 rounded-lg border border-[#EF3B4F]/45 bg-[#EF3B4F]/15 px-2.5 py-2 text-[11px] leading-relaxed text-[#FFC4CC]">
              {transcribeError}
            </p>
          )}
          {quota && (
            <p className="mt-2 text-[10px] text-[#A2A2B4] tabular-nums">
              Kunlik limit: {quota.unlimited ? 'Cheksiz' : `${quota.used}/${quota.limit}`}
            </p>
          )}
        </section>

        {/* STEP 2 — Lyrics text */}
        <section className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold tracking-wide text-white">2 · Qo&apos;shiq matni</h3>
            <span className="text-[10px] text-[#A2A2B4]">
              {lyricsText.split('\n').filter((l) => l.trim()).length} qator
            </span>
          </div>
          <textarea
            value={lyricsText}
            onChange={(e) => handleLyricsChange(e.target.value)}
            rows={5}
            spellCheck={false}
            placeholder={'// friends since forever.\nhow.canWe.goBack(toBeingFriends);\nwhile (i.holdOn) { ... }'}
            className="glass-input mt-2 w-full rounded-xl p-3 font-mono text-xs leading-relaxed"
          />
          <p className="mt-2 text-[10px] leading-relaxed text-[#A2A2B4]">
            Har qator bitta satr. <span className="font-mono">//</span> bilan boshlasangiz izoh bo&apos;ladi.
            Whisper bosilsa matn qo&apos;shiq vaqtiga sinxron yoziladi.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <input
              ref={lyricsFileRef}
              type="file"
              accept=".txt,.srt,text/plain"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportLyricsFile(f);
                e.target.value = '';
              }}
            />
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-white/12 text-white"
              icon={<FileUp className="h-3.5 w-3.5" />}
              onClick={() => lyricsFileRef.current?.click()}
            >
              Fayldan yuklash (.txt / .srt)
            </GlassButton>
          </div>
        </section>

        {/* STEP 3 — Template & style */}
        <section className="glass-panel rounded-2xl p-4">
          <h3 className="text-xs font-bold tracking-wide text-white">3 · Shablon va uslub</h3>

          <div className="mt-3 grid grid-cols-2 gap-2">
            {TEMPLATES.map((tpl) => {
              const active = settings.theme === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleTemplateChange(tpl.id)}
                  className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-all ${
                    active
                      ? 'border-[#ff2b3d] bg-[#ff2b3d]/12 shadow-[0_8px_24px_rgba(255,43,61,0.18)]'
                      : 'border-white/10 bg-white/[0.04] hover:border-white/25'
                  }`}
                >
                  <span className="block h-[58px] w-[33px] shrink-0 overflow-hidden rounded-md border border-white/10 bg-black">
                    <TemplateThumb
                      theme={tpl.id}
                      mode={tpl.id === 'kod-sher' ? settings.templateMode : undefined}
                    />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[11px] font-bold text-white">{tpl.name}</span>
                    <span className="block text-[9px] leading-tight text-[#A2A2B4]">{tpl.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {isKodSher && (
            <div className="mt-3 flex flex-col items-center gap-2">
              <GlassTabs
                aria-label="Rejim"
                size="md"
                value={settings.templateMode}
                onValueChange={(v) => handleModeChange(v as TemplateMode)}
                options={modeOptions}
              />
            </div>
          )}

          {/* Format: aspect ratio + quality */}
          <div className="mt-3 space-y-2">
            <div className="flex justify-center">
              <GlassTabs
                aria-label="Kadr nisbati"
                size="md"
                value={settings.aspectRatio}
                onValueChange={(v) => handleUpdateSettings({aspectRatio: v as AspectRatio})}
                options={[
                  {value: '9:16', label: '9:16'},
                  {value: '1:1', label: '1:1'},
                  {value: '16:9', label: '16:9'},
                ]}
              />
            </div>
            <div className="flex justify-center">
              <GlassTabs
                aria-label="Sifat"
                size="md"
                value={settings.exportQuality}
                onValueChange={(v) => handleUpdateSettings({exportQuality: v as '720p' | '1080p'})}
                options={[
                  {value: '720p', label: '720p'},
                  {value: '1080p', label: '1080p'},
                ]}
              />
            </div>
          </div>

          {isKodSher && (
            <div className="mt-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
              <Switch
                checked={settings.useAiImages}
                onChange={(v) => handleUpdateSettings({useAiImages: v})}
                label="AI fon rasmlari (Pollinations)"
                description="Video yaratilganda 4 ta rasm yaratiladi va saqlanib qoladi"
                size="md"
                color="#ff2b3d"
              />
            </div>
          )}

          {isRealCode && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <input
                type="text"
                value={activeProject.fileName}
                onChange={(e) =>
                  updateActiveProject((prev) => ({
                    ...prev,
                    fileName: e.target.value.replace(/[^\w.\-]/g, '_').slice(0, 40),
                  }))
                }
                placeholder="2021-2025.js"
                className="glass-input w-full rounded-lg px-3 py-2 font-mono text-[11px]"
              />
              <select
                value={settings.codeLang}
                onChange={(e) => handleUpdateSettings({codeLang: e.target.value as 'js' | 'py'})}
                className="glass-input w-full rounded-lg px-2 py-2 text-[11px]"
              >
                <option value="js" className="bg-[#121218] text-white">
                  JavaScript (.js)
                </option>
                <option value="py" className="bg-[#121218] text-white">
                  Python (.py)
                </option>
              </select>
              <p className="col-span-2 text-[10px] leading-relaxed text-[#A2A2B4]">
                Kod belgilari () ; . {'{}'} // aynan saqlanadi — she&apos;riy kodni shundayligicha yozing.
              </p>
            </div>
          )}

          {isCinema && (
            <div className="mt-3 space-y-3 rounded-xl border border-white/10 bg-black/25 p-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 text-[10px] font-semibold text-[#D8D8E4]">
                  Rang uslubi
                  <select
                    value={settings.cinemaTheme}
                    onChange={(e) =>
                      handleUpdateSettings({cinemaTheme: e.target.value as CinemaColorTheme})
                    }
                    className="glass-input mt-1 w-full rounded-lg px-2 py-2 text-[11px]"
                  >
                    {CINEMA_COLOR_THEMES.map((opt) => (
                      <option key={opt.id} value={opt.id} className="bg-[#121218] text-white">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 text-[10px] font-semibold text-[#D8D8E4]">
                  Shrift
                  <select
                    value={settings.cinemaFont}
                    onChange={(e) =>
                      handleUpdateSettings({cinemaFont: e.target.value as CinemaFontId})
                    }
                    className="glass-input mt-1 w-full rounded-lg px-2 py-2 text-[11px]"
                  >
                    {CINEMA_FONTS.map((font) => (
                      <option key={font.id} value={font.id} className="bg-[#121218] text-white">
                        {font.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <RangeSlider
                value={settings.cinemaCameraIntensity}
                onChange={(v) =>
                  handleUpdateSettings({cinemaCameraIntensity: Number(v.toFixed(2))})
                }
                min={0}
                max={1}
                step={0.05}
                label="Kamera intensivligi"
                size="sm"
              />
              <RangeSlider
                value={settings.cinemaParticleAmount}
                onChange={(v) =>
                  handleUpdateSettings({cinemaParticleAmount: Number(v.toFixed(2))})
                }
                min={0}
                max={1}
                step={0.05}
                label="Zarrachalar miqdori"
                size="sm"
              />
              <RangeSlider
                value={settings.cinemaGlow}
                onChange={(v) => handleUpdateSettings({cinemaGlow: Number(v.toFixed(2))})}
                min={0}
                max={1}
                step={0.05}
                label="Glow kuchi"
                size="sm"
              />

              <div>
                <p className="text-[10px] font-semibold text-[#D8D8E4]">
                  Asosiy so&apos;zlar (oltin rang)
                </p>
                {cinemaWordCandidates.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {cinemaWordCandidates.map((word) => {
                      const active = cinemaKeyWords.includes(word);
                      return (
                        <button
                          key={word}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? cinemaKeyWords.filter((w) => w !== word)
                              : [...cinemaKeyWords, word];
                            handleUpdateSettings({cinemaKeyWords: next});
                          }}
                          className={`rounded-full border px-2 py-1 text-[10px] transition-colors ${
                            active
                              ? 'border-[#ffc24a] bg-[#ffc24a]/20 text-[#ffe0a0]'
                              : 'border-white/15 bg-white/[0.04] text-[#A2A2B4]'
                          }`}
                        >
                          {word}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-1 text-[10px] text-[#8f8f9c]">
                    Matn kiritilgach so&apos;zlar shu yerda chiqadi.
                  </p>
                )}
                <p className="mt-1.5 text-[9px] leading-relaxed text-[#8f8f9c]">
                  Belgilanmasa eng muhim so&apos;zlar avtomatik oltin rangda, kattaroq va yorqin
                  chaqnash bilan chiqadi.
                </p>
              </div>
            </div>
          )}

          {!isCinema && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[11px] text-[#D8D8E4]">
                Asosiy rang
                <input
                  type="color"
                  value={settings.accentColor}
                  onChange={(e) => handleUpdateSettings({accentColor: e.target.value})}
                  className="h-6 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[11px] text-[#D8D8E4]">
                Ikkinchi rang
                <input
                  type="color"
                  value={settings.argColor}
                  onChange={(e) => handleUpdateSettings({argColor: e.target.value})}
                  className="h-6 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                />
              </label>
            </div>
          )}

          <div className="mt-3 flex items-center gap-2">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadLogo(file);
                e.target.value = '';
              }}
            />
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white/12 text-white"
              icon={<Upload className="h-4 w-4" />}
              onClick={() => logoInputRef.current?.click()}
            >
              {activeProject.logoName ? 'Logoni almashtirish' : 'Logo yuklash'}
            </GlassButton>
            {activeProject.logoName && (
              <button
                type="button"
                onClick={handleRemoveLogo}
                className="text-[11px] text-[#A2A2B4] hover:text-[#FF5A6D]"
              >
                Olib tashlash
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={bgInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadBgFile(f);
                e.target.value = '';
              }}
            />
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white/12 text-white"
              icon={<ImageIcon className="h-4 w-4" />}
              onClick={() => bgInputRef.current?.click()}
            >
              {activeProject.bgImageName ? 'Fonni almashtirish' : 'Fon rasm / video'}
            </GlassButton>
            {activeProject.bgImageName && (
              <button
                type="button"
                onClick={handleRemoveBg}
                className="text-[11px] text-[#A2A2B4] hover:text-[#FF5A6D]"
              >
                Olib tashlash
              </button>
            )}
            {activeProject.bgImageName && (
              <span className="w-full truncate text-[10px] text-[#A2A2B4]">{activeProject.bgImageName}</span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white/12 text-white"
              icon={<Bookmark className="h-4 w-4" />}
              onClick={() => void handleSavePreset()}
            >
              Uslubni saqlash
            </GlassButton>
            <GlassButton
              size="md"
              className="px-4 text-white"
              onClick={() => void handleApplyPreset()}
            >
              Uslubni qo&apos;llash
            </GlassButton>
            {presetMsg && <span className="text-[10px] text-emerald-400">{presetMsg}</span>}
          </div>

          <details className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
            <summary className="cursor-pointer text-[11px] font-semibold text-[#C9C9D4]">
              Qo&apos;shimcha sozlamalar
            </summary>
            <div className="mt-3 space-y-3">
              <RangeSlider
                value={settings.bgDarkness}
                onChange={(v) => handleUpdateSettings({bgDarkness: Number(v.toFixed(2))})}
                min={0.3}
                max={0.88}
                step={0.02}
                label="Fon qorong'iligi"
                size="sm"
              />
              <RangeSlider
                value={settings.fontSize}
                onChange={(v) => handleUpdateSettings({fontSize: Math.round(v)})}
                min={24}
                max={96}
                step={1}
                label="Shrift o'lchami"
                size="sm"
              />
              <RangeSlider
                value={settings.grainIntensity}
                onChange={(v) => handleUpdateSettings({grainIntensity: Number(v.toFixed(2))})}
                min={0}
                max={1}
                step={0.02}
                label="Grain kuchi"
                size="sm"
              />
              <RangeSlider
                value={settings.glitchIntensity}
                onChange={(v) => handleUpdateSettings({glitchIntensity: Number(v.toFixed(2))})}
                min={0}
                max={1}
                step={0.02}
                label="Glitch darajasi"
                size="sm"
              />
              <RangeSlider
                value={settings.glowIntensity}
                onChange={(v) => handleUpdateSettings({glowIntensity: Number(v.toFixed(2))})}
                min={0}
                max={1}
                step={0.02}
                label="Glow kuchi"
                size="sm"
              />
              <Switch
                checked={settings.showLineNumbers}
                onChange={(v) => handleUpdateSettings({showLineNumbers: v})}
                label="Qator raqamlari"
                size="md"
              />
            </div>
          </details>
        </section>

        {/* STEP 4 — Create video */}
        <section className="glass-panel rounded-2xl p-4">
          <h3 className="text-xs font-bold tracking-wide text-white">4 · Video yaratish</h3>
          <p className="mt-1 text-[10px] leading-relaxed text-[#A2A2B4]">
            {isCinema
              ? "1080×1920 · 60fps · H.264 · qo'shiq bilan (-14 LUFS, 1s fade out) · 50 MB gacha"
              : "1080×1920 · 30fps · H.264 · qo'shiq bilan (-14 LUFS, 1s fade out) · 50 MB gacha"}
          </p>
          <div className="mt-3">
            <GlassButton
              material="tinted"
              size="lg"
              className="w-full bg-[#ff2b3d] text-white"
              icon={<Video className="h-4 w-4" />}
              disabled={activeProject.lines.length === 0 && !hasAudio}
              onClick={() => {
                if (isPlaying) handleTogglePlay();
                triggerHaptic('medium');
                setExportOpen(true);
              }}
            >
              Video yaratish
            </GlassButton>
          </div>
          {activeProject.lines.length === 0 && (
            <p className="mt-2 text-[10px] text-[#E9C46A]">
              Avval qo&apos;shiq matnini kiriting yoki Whisper bilan aniqlang.
            </p>
          )}
        </section>
      </main>

      <ExportModal
        open={exportOpen}
        project={activeProject}
        audioUrl={audioUrl}
        bgImageElement={bgImageElement}
        bgVideoElement={bgVideoElement}
        logoImage={logoImage}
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
        onAuthenticated={(token) => setAdminToken(token)}
        onLogout={() => setAdminToken(null)}
        onSettingsChanged={refreshQuota}
        onClose={() => setAdminOpen(false)}
      />

      <VideoGallery
        open={galleryOpen}
        isAdmin={Boolean(quota?.unlimited)}
        onClose={() => setGalleryOpen(false)}
        onCreateNew={() => {
          setGalleryOpen(false);
          window.scrollTo({top: 0, behavior: 'smooth'});
        }}
      />
    </div>
  );
}
