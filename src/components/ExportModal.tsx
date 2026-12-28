import {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  Download,
  FileCode,
  FileText,
  Loader2,
  Play,
  Send,
  Share2,
  Video,
  X,
  Zap,
} from 'lucide-react';
import type {
  ExportFps,
  ExportResolution,
  ProjectData,
  QuotaSnapshot,
  ServerStatus,
} from '../types';
import {uploadTempBlobToVercel} from '../utils/blobUpload';
import {GlassButton} from '@/components/liquid-glass/glass-button';
import {prepareCinema3D} from '../utils/cinema3d';
import {masterAudioBuffer} from '../utils/audioMaster';
import {getKodSherGallery} from '../utils/aiImages';
import {saveVideoToLibrary} from '../utils/videoLibrary';
import {createCameraState, getCanvasDimensions, renderKineticFrame} from '../utils/canvasRenderer';
import {getOrCreateClientId} from '../utils/clientId';
import {exportVideoWithWebCodecs, getCappedBitrate} from '../utils/fastVideoExporter';
import {exportLinesToSrt, exportLinesToVtt, formatTimeShort} from '../utils/formatter';
import {readJsonSafe} from '../utils/safeFetch';
import {triggerHaptic} from '../utils/telegram';

interface ExportModalProps {
  open: boolean;
  project: ProjectData;
  audioUrl: string | null;
  bgImageElement: HTMLImageElement | null;
  bgVideoElement: HTMLVideoElement | null;
  logoImage: HTMLImageElement | null;
  telegramInitData: string;
  isTelegramMiniApp: boolean;
  serverStatus: ServerStatus | null;
  adminToken: string | null;
  quota: QuotaSnapshot | null;
  onQuotaUpdated: (quota: QuotaSnapshot) => void;
  onClose: () => void;
}

const RESOLUTION_OPTIONS: Array<{id: ExportResolution; label: string; sub: string}> = [
  {id: '720p', label: '720p HD', sub: 'Tez · Ixcham'},
  {id: '1080p', label: '1080p Full HD', sub: 'Tavsiya'},
  {id: '2k', label: '2K QHD', sub: 'Yuqori tiniqlik'},
];

const FPS_OPTIONS: Array<{value: ExportFps; label: string; sub: string}> = [
  {value: 30, label: '30 fps', sub: 'Standart'},
  {value: 60, label: '60 fps', sub: 'Silliq'},
  {value: 120, label: '120 fps', sub: 'Ultra silliq'},
];

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function getAudioCtxCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext ||
    null
  );
}

function pickBestVideoMime(): {mimeType: string; ext: 'mp4' | 'webm'} {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return {mimeType: '', ext: 'mp4'};
  }
  const isAppleMobile =
    typeof navigator !== 'undefined' &&
    (/iP(hone|ad|od)/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const candidates: Array<{mime: string; ext: 'mp4' | 'webm'}> = isAppleMobile
    ? [
        {mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4'},
        {mime: 'video/mp4', ext: 'mp4'},
        {mime: 'video/webm;codecs=vp8,opus', ext: 'webm'},
        {mime: 'video/webm', ext: 'webm'},
      ]
    : [
        {mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4'},
        {mime: 'video/webm;codecs=vp9,opus', ext: 'webm'},
        {mime: 'video/webm;codecs=vp8,opus', ext: 'webm'},
        {mime: 'video/mp4', ext: 'mp4'},
        {mime: 'video/webm', ext: 'webm'},
      ];

  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mime)) {
        return {mimeType: c.mime, ext: c.ext};
      }
    } catch {
      // ignore invalid codec check
    }
  }
  return {mimeType: '', ext: isAppleMobile ? 'mp4' : 'webm'};
}

function canShareFile(blob: Blob | null, fileName: string): boolean {
  if (!blob || typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const file = new File([blob], fileName, {type: blob.type || 'video/mp4'});
    return navigator.canShare({files: [file]});
  } catch {
    return false;
  }
}

export function ExportModal({
  open,
  project,
  audioUrl,
  bgImageElement,
  bgVideoElement,
  logoImage,
  telegramInitData,
  isTelegramMiniApp,
  serverStatus,
  adminToken,
  quota,
  onQuotaUpdated,
  onClose,
}: ExportModalProps) {
  const [resolution, setResolution] = useState<ExportResolution>(
    project.settings.exportQuality === '720p' ? '720p' : '1080p'
  );
  const [fps, setFps] = useState<ExportFps>(project.settings.theme === 'cinema-3d' ? 60 : 30);
  const [isExporting, setIsExporting] = useState(false);
  const [isSendingTg, setIsSendingTg] = useState(false);
  const [tgSentOk, setTgSentOk] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [engineMeta, setEngineMeta] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedBlob, setCompletedBlob] = useState<Blob | null>(null);
  const [completedUrl, setCompletedUrl] = useState<string | null>(null);
  const [completedName, setCompletedName] = useState<string>('');
  const [previewPaused, setPreviewPaused] = useState(true);

  const exportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const cancelRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const completedUrlRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    completedUrlRef.current = completedUrl;
  }, [completedUrl]);

  // Try to start the finished preview automatically; if iOS blocks autoplay a big play button shows
  useEffect(() => {
    if (!completedUrl) {
      setPreviewPaused(true);
      return;
    }
    setPreviewPaused(true);
    const el = previewVideoRef.current;
    if (!el) return;
    const p = el.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }, [completedUrl]);

  // Studio "Format" quality choice applies to the export dialog every time it opens
  useEffect(() => {
    if (open) {
      setResolution(project.settings.exportQuality === '720p' ? '720p' : '1080p');
      // 3D Cinema is authored for 60 fps
      if (project.settings.theme === 'cinema-3d') setFps(60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project.settings.exportQuality, project.settings.theme]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      cancelRef.current = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      if (completedUrlRef.current) {
        URL.revokeObjectURL(completedUrlRef.current);
        completedUrlRef.current = null;
      }
    };
  }, []);

  if (!open) return null;

  const baseName = (project.fileName || project.name || 'kodlyric')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^\w-]+/g, '_')
    .toLowerCase();

  const lastEnd = project.lines.length > 0 ? project.lines[project.lines.length - 1].end : 0;
  const computedDuration = Math.max(
    4,
    project.duration > 0
      ? project.duration
      : lastEnd + (project.settings.outroEnabled ? project.settings.outroDuration + 2 : 1)
  );

  const dims = getCanvasDimensions(project.settings.aspectRatio, resolution);
  const estBitrate = getCappedBitrate(resolution, fps, computedDuration);
  const estSizeMb = ((estBitrate / 8) * computedDuration / (1024 * 1024)).toFixed(1);

  const buildAuthHeaders = (): Record<string, string> => {
    const h: Record<string, string> = {'x-client-id': getOrCreateClientId()};
    if (telegramInitData) h['x-telegram-init-data'] = telegramInitData;
    if (adminToken) h.Authorization = `Bearer ${adminToken}`;
    return h;
  };

  const replaceCompletedUrl = (blob: Blob | null, outName: string) => {
    if (completedUrlRef.current) {
      URL.revokeObjectURL(completedUrlRef.current);
      completedUrlRef.current = null;
    }
    if (!blob) {
      setCompletedBlob(null);
      setCompletedUrl(null);
      setCompletedName('');
      return;
    }
    const url = URL.createObjectURL(blob);
    completedUrlRef.current = url;
    setCompletedBlob(blob);
    setCompletedUrl(url);
    setCompletedName(outName);
  };

  const unlockAudioContext = (): AudioContext | null => {
    const Ctor = getAudioCtxCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  };

  const handleDownloadSrt = () => {
    const content = exportLinesToSrt(project.lines);
    triggerDownload(new Blob([content], {type: 'text/plain;charset=utf-8'}), `${baseName}.srt`);
  };

  const handleDownloadVtt = () => {
    const content = exportLinesToVtt(project.lines);
    triggerDownload(new Blob([content], {type: 'text/vtt;charset=utf-8'}), `${baseName}.vtt`);
  };

  const handleDownloadJson = () => {
    const content = JSON.stringify(project, null, 2);
    triggerDownload(new Blob([content], {type: 'application/json'}), `${baseName}_project.json`);
  };

  const handleCancelExport = () => {
    cancelRef.current = true;
    setIsExporting(false);
    setStatusMsg('Eksport bekor qilindi.');
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const recordVideoBlob = async (
    preUnlockedAudioCtx: AudioContext | null
  ): Promise<{blob: Blob; fileName: string} | null> => {
    setErrorMsg(null);
    setTgSentOk(false);
    setEngineMeta(null);
    replaceCompletedUrl(null, '');
    cancelRef.current = false;
    setIsExporting(true);
    setProgress(0);
    setStatusMsg('Tezkor render tayyorlanmoqda...');

    let activeAudioCtx: AudioContext | null = preUnlockedAudioCtx;
    let audioSource: AudioBufferSourceNode | null = null;
    let mediaStream: MediaStream | null = null;

    try {
      const canvas = exportCanvasRef.current;
      if (!canvas) {
        throw new Error("Eksport ekrani tayyor emas. Qaytadan urinib ko'ring.");
      }

      // 3D Cinema: load fonts, build the WebGL scene and analyse the song energy first
      if (project.settings.theme === 'cinema-3d') {
        setStatusMsg('3D Cinema sahnasi tayyorlanmoqda...');
        try {
          await prepareCinema3D(project, {audioUrl: audioUrl || undefined});
        } catch {
          // renderer falls back gracefully if WebGL is unavailable
        }
      }

      // Kod-She'r: generate / reuse 4 AI background images (Pollinations) before rendering
      // Skipped when the user uploaded their own background image or video
      let gallery: HTMLImageElement[] | null = null;
      if (
        project.settings.theme === 'kod-sher' &&
        project.settings.useAiImages &&
        !bgImageElement &&
        !bgVideoElement
      ) {
        setStatusMsg('AI fon rasmlari tayyorlanmoqda...');
        try {
          const res = await getKodSherGallery(project, (done, total) => {
            setStatusMsg(`AI rasmlar tayyorlanmoqda: ${done}/${total}`);
          });
          gallery = res.images.length > 0 ? res.images : null;
        } catch {
          gallery = null;
        }
      }

      // Keep background video paused so per-frame seeking in the fast exporter is exact
      if (bgVideoElement) {
        try {
          bgVideoElement.pause();
        } catch {
          // ignore
        }
      }

      // 1) Try ULTRA-FAST offline WebCodecs + MP4 Muxer engine first (3x-15x faster than real-time, true 30/60/120fps)
      const fastResult = await exportVideoWithWebCodecs({
        canvas,
        width: dims.width,
        height: dims.height,
        duration: computedDuration,
        resolution,
        fps,
        project,
        audioUrl,
        bgImage: bgImageElement,
        bgVideo: bgVideoElement,
        logoImage,
        gallery,
        baseFileName: baseName,
        isCancelled: () => cancelRef.current || !isMountedRef.current,
        onProgress: (pct, status) => {
          setProgress(pct);
          setStatusMsg(status);
        },
      });

      if (cancelRef.current) return null;

      if (fastResult) {
        if (activeAudioCtx) {
          activeAudioCtx.close().catch(() => {});
          if (audioCtxRef.current === activeAudioCtx) audioCtxRef.current = null;
          activeAudioCtx = null;
        }
        replaceCompletedUrl(fastResult.blob, fastResult.fileName);
        setProgress(100);
        setEngineMeta(
          `${fastResult.renderSeconds} s · ${fastResult.totalFrames} kadr · ${fastResult.effectiveFps} kadr/s (WebCodecs MP4)`
        );
        setStatusMsg('Kutubxonaga saqlanmoqda...');
        await saveVideoToLibrary({
          blob: fastResult.blob,
          fileName: fastResult.fileName,
          template: project.settings.theme,
          duration: computedDuration,
        });
        return {blob: fastResult.blob, fileName: fastResult.fileName};
      }

      // 2) Seamless universal fallback: DOM-mounted Canvas + MediaRecorder (iOS Safari / legacy WebViews)
      const fallbackStart = performance.now();
      setStatusMsg('Standart rejimda yozilmoqda...');
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error("Canvas kontekstini ochib bo'lmadi.");

      if (typeof canvas.captureStream !== 'function') {
        throw new Error(
          "Bu brauzerda video yozish (captureStream) qo'llab-quvvatlanmaydi. Safari yoki Chrome oxirgi versiyasidan foydalaning."
        );
      }
      if (typeof MediaRecorder === 'undefined') {
        throw new Error(
          "Bu brauzerda video yozish (MediaRecorder) mavjud emas. Chrome yoki Safari'da ochib urinib ko'ring."
        );
      }

      const camera = createCameraState();
      try {
        renderKineticFrame({
          ctx,
          width: canvas.width,
          height: canvas.height,
          time: 0,
          dt: 0.016,
          duration: computedDuration,
          fileName: project.fileName,
          lines: project.lines,
          settings: project.settings,
          camera,
          snapCamera: true,
          bgImage: bgImageElement,
          bgVideo: bgVideoElement,
          logoImage,
          gallery,
        });
      } catch {
        // keep recording even if a frame fails
      }

      // MediaRecorder fallback caps captureStream at 60fps for browser stability
      const streamFps = Math.min(60, fps);
      const canvasStream = canvas.captureStream(streamFps);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
      if (tracks.length === 0) throw new Error("Video oqimi yaratib bo'lmadi.");

      // Background video: play muted/looped from the start in real time while recording
      if (bgVideoElement) {
        try {
          bgVideoElement.muted = true;
          bgVideoElement.playsInline = true;
          bgVideoElement.loop = true;
          try {
            bgVideoElement.currentTime = 0;
          } catch {
            // ignore
          }
          await bgVideoElement.play().catch(() => {});
        } catch {
          // ignore
        }
      }

      if (audioUrl) {
        setStatusMsg('Qo\'shiq ulanmoqda...');
        let decoded: AudioBuffer;
        try {
          const response = await fetch(audioUrl);
          if (!response.ok) throw new Error('Audio faylni o\'qib bo\'lmadi.');
          const arrayBuf = await response.arrayBuffer();
          if (!activeAudioCtx) activeAudioCtx = unlockAudioContext();
          if (!activeAudioCtx) throw new Error('AudioContext mavjud emas.');
          audioCtxRef.current = activeAudioCtx;
          decoded = await activeAudioCtx.decodeAudioData(arrayBuf.slice(0));
        } catch (err) {
          throw new Error(
            'Qo\'shiqni o\'qib bo\'lmadi' +
              (err instanceof Error && err.message ? `: ${err.message}` : '.') +
              ' Boshqa formatda (MP3/M4A) yuklab ko\'ring.'
          );
        }
        // -14 LUFS + oxirgi 1s fade out
        masterAudioBuffer(decoded);
        if (project.settings.theme === 'cinema-3d') {
          try {
            await prepareCinema3D(project, {audioBuffer: decoded});
          } catch {
            // keep recording with the deterministic fallback energy
          }
        }
        const dest = activeAudioCtx.createMediaStreamDestination();
        audioSource = activeAudioCtx.createBufferSource();
        audioSource.buffer = decoded;
        audioSource.connect(dest);
        const audioTrack = dest.stream.getAudioTracks()[0];
        if (!audioTrack) throw new Error('Qo\'shiqni videoga qo\'shib bo\'lmadi.');
        tracks.push(audioTrack);
      }

      if (cancelRef.current) return null;

      const preferred = pickBestVideoMime();
      mediaStream = new MediaStream(tracks);

      let recorder: MediaRecorder;
      try {
        recorder = preferred.mimeType
          ? new MediaRecorder(mediaStream, {
              mimeType: preferred.mimeType,
              videoBitsPerSecond: estBitrate,
            })
          : new MediaRecorder(mediaStream);
      } catch {
        try {
          recorder = preferred.mimeType
            ? new MediaRecorder(mediaStream, {mimeType: preferred.mimeType})
            : new MediaRecorder(mediaStream);
        } catch {
          recorder = new MediaRecorder(mediaStream);
        }
      }
      recorderRef.current = recorder;

      const actualMime = (recorder.mimeType || preferred.mimeType || 'video/mp4').toLowerCase();
      const ext: 'mp4' | 'webm' = actualMime.includes('webm') ? 'webm' : 'mp4';
      const blobType =
        recorder.mimeType || preferred.mimeType || (ext === 'mp4' ? 'video/mp4' : 'video/webm');

      const chunks: BlobPart[] = [];
      let recorderError: string | null = null;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = (ev) => {
        const errObj = (ev as Event & {error?: Error}).error;
        recorderError = errObj?.message || 'Video yozishda brauzer xatoligi.';
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        let settled = false;
        const finish = (blob: Blob) => {
          if (settled) return;
          settled = true;
          resolve(blob);
        };
        const fail = (msg: string) => {
          if (settled) return;
          settled = true;
          reject(new Error(msg));
        };

        recorder.onstop = () => {
          if (recorderError && chunks.length === 0) {
            fail(recorderError);
            return;
          }
          finish(new Blob(chunks, {type: blobType}));
        };

        const maxWaitMs = Math.max(20_000, Math.round(computedDuration * 1500) + 12_000);
        setTimeout(() => {
          if (!settled) {
            if (chunks.length > 0) {
              finish(new Blob(chunks, {type: blobType}));
            } else {
              fail("Video yozish vaqti tugadi. Chrome yoki Safari'da qayta urinib ko'ring.");
            }
          }
        }, maxWaitMs);
      });

      if (ext === 'webm') {
        recorder.start(500);
      } else {
        recorder.start();
      }

      if (audioSource && activeAudioCtx) {
        try {
          if (activeAudioCtx.state === 'suspended') {
            await Promise.race([
              activeAudioCtx.resume(),
              new Promise((r) => setTimeout(r, 800)),
            ]);
          }
          audioSource.start(0);
        } catch {
          // continue video recording
        }
      }

      const startWall = performance.now();
      let lastWall = startWall;
      setStatusMsg(`Yozilmoqda (${resolution.toUpperCase()} · ${streamFps} fps)...`);

      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          if (cancelRef.current || !isMountedRef.current) {
            resolve();
            return;
          }
          const elapsed = (now - startWall) / 1000;
          const dt = Math.min(0.05, Math.max(0.001, (now - lastWall) / 1000));
          lastWall = now;

          try {
            renderKineticFrame({
              ctx,
              width: canvas.width,
              height: canvas.height,
              time: elapsed,
              dt,
              duration: computedDuration,
              fileName: project.fileName,
              lines: project.lines,
              settings: project.settings,
              camera,
              snapCamera: elapsed < 0.05,
              bgImage: bgImageElement,
              bgVideo: bgVideoElement,
              logoImage,
              gallery,
            });
          } catch {
            // never stop the recording loop because of one failed frame
          }

          const pct = Math.min(100, Math.round((elapsed / computedDuration) * 100));
          setProgress(pct);

          if (elapsed >= computedDuration) {
            resolve();
            return;
          }
          rafRef.current = requestAnimationFrame(step);
        };
        rafRef.current = requestAnimationFrame(step);
      });

      if (audioSource) {
        try {
          audioSource.stop();
        } catch {
          // ignore
        }
      }

      if (recorder.state !== 'inactive') {
        try {
          if (typeof recorder.requestData === 'function') recorder.requestData();
        } catch {
          // ignore
        }
        recorder.stop();
      }

      const finalBlob = await donePromise;
      if (cancelRef.current) return null;

      if (!finalBlob || finalBlob.size < 1024) {
        throw new Error(
          "Video bo'sh yaratildi (0 KB). Chrome yoki Safari'da 720p/1080p rejimida qayta urinib ko'ring."
        );
      }

      const outName = `${baseName}_${project.settings.aspectRatio.replace(':', 'x')}_${resolution}_${streamFps}fps.${ext}`;
      const renderSeconds = Number(((performance.now() - fallbackStart) / 1000).toFixed(1));
      replaceCompletedUrl(finalBlob, outName);
      setProgress(100);
      setEngineMeta(`${renderSeconds} s · MediaRecorder ${ext.toUpperCase()}`);
      setStatusMsg('Kutubxonaga saqlanmoqda...');
      await saveVideoToLibrary({
        blob: finalBlob,
        fileName: outName,
        template: project.settings.theme,
        duration: computedDuration,
      });
      return {blob: finalBlob, fileName: outName};
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Eksport jarayonida xatolik yuz berdi.';
      setErrorMsg(msg);
      return null;
    } finally {
      if (mediaStream) {
        mediaStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      }
      if (activeAudioCtx) {
        activeAudioCtx.close().catch(() => {});
        if (audioCtxRef.current === activeAudioCtx) audioCtxRef.current = null;
      }
      setIsExporting(false);
    }
  };

  const handleStartVideoExport = async () => {
    setErrorMsg(null);
    if (!audioUrl && project.audioSourceType !== 'none') {
      setErrorMsg("Qo'shiq hali yuklanmoqda. Bir soniyadan so'ng qayta urinib ko'ring.");
      return;
    }
    const unlockedCtx = audioUrl ? unlockAudioContext() : null;

    if (quota && !quota.unlimited && quota.used >= quota.limit) {
      if (unlockedCtx) unlockedCtx.close().catch(() => {});
      setErrorMsg(
        `Bugungi limitingiz tugadi (${quota.limit}/${quota.limit}). Ertaga qayta urinib ko'ring.`
      );
      triggerHaptic('error');
      return;
    }

    const result = await recordVideoBlob(unlockedCtx);
    if (!result) return;

    fetch('/api/usage/track', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', ...buildAuthHeaders()},
      body: JSON.stringify({
        theme: project.settings.theme,
        aspectRatio: project.settings.aspectRatio,
        initData: telegramInitData,
      }),
    })
      .then((qRes) => readJsonSafe<{quota?: QuotaSnapshot; error?: string}>(qRes))
      .then((qParsed) => {
        if (qParsed.data?.quota) onQuotaUpdated(qParsed.data.quota);
      })
      .catch(() => {});

    if (!isTelegramMiniApp) {
      triggerDownload(result.blob, result.fileName);
    }
    setStatusMsg(
      isTelegramMiniApp
        ? 'Video tayyor! "Telegram chatimga yuborish" yoki "Saqlash" tugmasini bosing.'
        : "Video tayyor! Quyida ko'rish yoki yuklab olishingiz mumkin."
    );
    triggerHaptic('success');
  };

  const handleShareSave = async () => {
    if (!completedBlob) return;
    try {
      const file = new File([completedBlob], completedName || `${baseName}.mp4`, {
        type: completedBlob.type || 'video/mp4',
      });
      await navigator.share({
        files: [file],
        title: project.name || 'KodLyric Studio',
      });
      triggerHaptic('success');
    } catch {
      // cancelled
    }
  };

  const handleSendToTelegram = async () => {
    setErrorMsg(null);
    const unlockedCtx = !completedBlob && audioUrl ? unlockAudioContext() : null;
    const alreadyExportedBlob = Boolean(completedBlob);
    let targetBlob = completedBlob;
    let targetName = completedName || `${baseName}.mp4`;

    if (!targetBlob) {
      const recorded = await recordVideoBlob(unlockedCtx);
      if (!recorded) return;
      targetBlob = recorded.blob;
      targetName = recorded.fileName;
    }

    setStatusMsg(
      targetBlob.size > 4.2 * 1024 * 1024
        ? "Video hajmi katta (Vercel'da ~4 MB limit). Yuborilmoqda..."
        : 'Telegram botga yuborilmoqda...'
    );
    setIsSendingTg(true);
    try {
      const rawVideoBytes = await targetBlob.arrayBuffer();
      if (rawVideoBytes.byteLength === 0) {
        throw new Error("Video fayl bo'sh (0 bayt). Qayta yarating.");
      }

      const safeAsciiVideoName =
        targetName.replace(/[^\w.-]/g, '_').replace(/_+/g, '_').slice(0, 80) || 'kodlyric_video.mp4';
      const captionText = `🎬 ${project.name} · KodLyric Studio (${project.settings.aspectRatio} · ${resolution.toUpperCase()} · ${fps}fps)`;
      const DIRECT_BLOB_THRESHOLD = 3.5 * 1024 * 1024;

      let res: Response;
      if (serverStatus?.blobConfigured && rawVideoBytes.byteLength > DIRECT_BLOB_THRESHOLD) {
        setStatusMsg('Katta video Vercel Blobga yuklanmoqda...');
        const blobUrl = await uploadTempBlobToVercel(
          new Blob([rawVideoBytes], {type: targetBlob.type || 'video/mp4'}),
          safeAsciiVideoName,
          targetBlob.type || 'video/mp4',
          (pct) => {
            setProgress(pct);
            setStatusMsg(`Video yuklanmoqda... ${pct}%`);
          },
          serverStatus?.blobAccess === 'public' ? 'public' : 'private'
        );
        setStatusMsg('Telegram botga yuborilmoqda...');
        res = await fetch('/api/telegram/send-video', {
          method: 'POST',
          headers: {
            ...buildAuthHeaders(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            blobUrl,
            fileName: safeAsciiVideoName,
            mimeType: targetBlob.type || 'video/mp4',
            initData: telegramInitData,
            countQuota: alreadyExportedBlob ? 'false' : 'true',
            caption: captionText,
          }),
        });
      } else {
        res = await fetch('/api/telegram/send-video', {
          method: 'POST',
          headers: {
            ...buildAuthHeaders(),
            'Content-Type': 'application/octet-stream',
            'x-file-name': safeAsciiVideoName,
            'x-file-mime': targetBlob.type || 'video/mp4',
            'x-count-quota': alreadyExportedBlob ? 'false' : 'true',
            'x-video-caption': encodeURIComponent(captionText),
          },
          body: rawVideoBytes,
        });
      }
      const parsed = await readJsonSafe<{ok?: boolean; error?: string; quota?: QuotaSnapshot}>(res);
      if (parsed.data?.quota) onQuotaUpdated(parsed.data.quota);
      if (!parsed.ok || !parsed.data?.ok) {
        throw new Error(
          parsed.error || parsed.data?.error || 'Telegram botga yuborishda xatolik yuz berdi.'
        );
      }
      setTgSentOk(true);
      setStatusMsg('Tayyor! Video Telegram chatga yuborildi.');
      triggerHaptic('success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Telegram yuborish xatoligi.';
      setErrorMsg(msg);
      triggerHaptic('error');
    } finally {
      setIsSendingTg(false);
    }
  };

  const showNativeShare = canShareFile(completedBlob, completedName || `${baseName}.mp4`);
  const sizeMb = completedBlob ? (completedBlob.size / (1024 * 1024)).toFixed(2) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-md sm:p-4">
      <div className="glass-modal flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-white/12 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#F5F5FA]">Videoni eksport qilish</h2>
            <p className="mt-0.5 text-xs text-[#A2A2B4] tabular-nums">
              {project.settings.aspectRatio} · {dims.width}×{dims.height} · {fps} fps · ~{estSizeMb} MB
              {quota && (
                <>
                  <span className="mx-1.5 text-white/25">·</span>
                  <span className={quota.unlimited ? 'text-emerald-400' : ''}>
                    {quota.unlimited ? 'Cheksiz' : `${quota.used}/${quota.limit}`}
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={isExporting || isSendingTg}
            onClick={onClose}
            aria-label="Yopish"
            className="glass-btn rounded-lg p-1.5 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Resolution 720p / 1080p / 2K */}
          <div>
            <h3 className="text-xs font-semibold text-[#F5F5FA]">Video sifati (Ruxsat)</h3>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {RESOLUTION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isExporting || isSendingTg}
                  onClick={() => setResolution(opt.id)}
                  className={`rounded-xl px-2.5 py-2.5 text-left transition-all ${
                    resolution === opt.id
                      ? 'glass-card-active text-[#F5F5FA]'
                      : 'border border-white/12 bg-white/[0.03] text-[#A2A2B4] hover:border-white/25'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="mt-0.5 text-[10px] opacity-75">{opt.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* FPS 30 / 60 / 120 */}
          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F5F5FA]">Kadr chastotasi (FPS)</h3>
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
                <Zap className="h-3 w-3" />
                <span>Tezkor WebCodecs</span>
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {FPS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isExporting || isSendingTg}
                  onClick={() => setFps(opt.value)}
                  className={`rounded-xl px-2.5 py-2.5 text-left transition-all ${
                    fps === opt.value
                      ? 'glass-card-active text-[#F5F5FA]'
                      : 'border border-white/12 bg-white/[0.03] text-[#A2A2B4] hover:border-white/25'
                  }`}
                >
                  <div className="font-mono text-xs font-semibold tabular-nums">{opt.label}</div>
                  <div className="mt-0.5 text-[10px] opacity-75">{opt.sub}</div>
                </button>
              ))}
            </div>
            {(resolution === '2k' || fps === 120) && (
              <p className="mt-2 text-[11px] leading-relaxed text-[#A2A2B4]">
                2K va 120 fps eng tiniq video beradi (fayl hajmi katta bo&apos;lishi mumkin). Telegram botga yuborish uchun 720p/1080p qulayroq.
              </p>
            )}
          </div>

          {/* Mounted DOM canvas for reliable export + live recording preview */}
          <div
            className={`flex justify-center overflow-hidden rounded-xl border border-white/12 bg-black/50 p-2 ${
              isExporting ? 'opacity-100' : 'pointer-events-none h-0 border-0 p-0 opacity-0'
            }`}
          >
            <canvas
              ref={exportCanvasRef}
              className="max-h-44 w-auto rounded-lg object-contain"
            />
          </div>

          {/* Playable inline preview once generated */}
          {completedUrl && !isExporting && (
            <div className="space-y-2 rounded-xl border border-white/15 bg-black/45 p-2.5">
              <div className="relative">
                <video
                  ref={previewVideoRef}
                  src={completedUrl}
                  controls
                  autoPlay
                  playsInline
                  onPlay={() => setPreviewPaused(false)}
                  onPause={() => setPreviewPaused(true)}
                  onEnded={() => setPreviewPaused(true)}
                  className="mx-auto max-h-52 w-full rounded-lg bg-black object-contain"
                />
                {previewPaused && (
                  <button
                    type="button"
                    aria-label="Ijro etish"
                    onClick={() => {
                      const el = previewVideoRef.current;
                      if (el) {
                        const p = el.play();
                        if (p && typeof p.catch === 'function') p.catch(() => {});
                      }
                    }}
                    className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/20"
                  >
                    <span className="glass-btn flex h-14 w-14 items-center justify-center rounded-full text-white">
                      <Play className="h-5 w-5 translate-x-0.5" />
                    </span>
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between px-1 text-[11px] text-[#A2A2B4] tabular-nums">
                <span className="truncate pr-2">{completedName}</span>
                {sizeMb && <span className="shrink-0 font-mono text-white/80">{sizeMb} MB</span>}
              </div>
              {engineMeta && (
                <div className="px-1 font-mono text-[10px] text-emerald-400 tabular-nums">
                  {engineMeta}
                </div>
              )}
            </div>
          )}

          {(isExporting || isSendingTg || statusMsg) && (
            <div className="space-y-2 rounded-xl border border-white/12 bg-black/35 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex min-w-0 items-center gap-1.5 text-[#F5F5FA]">
                  {tgSentOk && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                  <span className="truncate">{statusMsg}</span>
                </span>
                <span className="ml-2 shrink-0 font-mono text-[#FF5A6D] tabular-nums">
                  {progress}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-[#EF3B4F] to-[#FF7687] transition-all duration-100"
                  style={{width: `${progress}%`}}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="rounded-lg border border-[#EF3B4F]/45 bg-[#EF3B4F]/15 px-3 py-2 text-xs leading-relaxed text-[#FFC4CC]">
              {errorMsg}
            </p>
          )}

          {/* Action Buttons */}
          <div className="space-y-2.5">
            {!isExporting ? (
              <GlassButton
                material="tinted"
                size="lg"
                className="w-full bg-[#ff2b3d] text-white"
                disabled={isSendingTg}
                onClick={handleStartVideoExport}
                icon={<Video className="h-4 w-4" />}
              >
                {completedBlob
                  ? `Qayta yaratish (${resolution.toUpperCase()} · ${fps}fps)`
                  : `Video yaratish (${resolution.toUpperCase()} · ${fps}fps)`}
              </GlassButton>
            ) : (
              <div className="flex items-center gap-2">
                <div className="glass-btn flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-medium">
                  <Loader2 className="h-4 w-4 animate-spin text-[#FF5A6D]" />
                  <span>Tayyorlanmoqda... ({progress}%)</span>
                </div>
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="glass-btn rounded-xl px-4 py-2.5 text-xs font-medium"
                >
                  Bekor
                </button>
              </div>
            )}

            <GlassButton
              material="tinted"
              size="lg"
              className="w-full bg-[#1f8fd6] text-white"
              disabled={isExporting || isSendingTg}
              onClick={handleSendToTelegram}
              icon={<Send className="h-3.5 w-3.5" />}
            >
              {isSendingTg
                ? 'Telegramga yuborilmoqda...'
                : isTelegramMiniApp
                  ? 'Telegram bot chatimga yuborish'
                  : 'Telegram botga yuborish'}
            </GlassButton>
          </div>

          {completedUrl && !isExporting && (
            <div className={`grid gap-2 ${showNativeShare ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {showNativeShare && (
                <button
                  type="button"
                  onClick={handleShareSave}
                  className="glass-btn flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                >
                  <Share2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Saqlash / Ulashish</span>
                </button>
              )}
              <a
                href={completedUrl}
                download={completedName}
                className="glass-btn flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"
              >
                <Download className="h-3.5 w-3.5 text-[#FF5A6D]" />
                <span>Yuklab olish</span>
              </a>
            </div>
          )}

          <div className="border-t border-white/10 pt-4">
            <p className="text-[11px] leading-relaxed text-[#A2A2B4]">
              1080×1920 · 30fps · H.264 (yuv420p) · qo&apos;shiq bilan · audio -14 LUFS · 1s fade out · 50 MB gacha
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
