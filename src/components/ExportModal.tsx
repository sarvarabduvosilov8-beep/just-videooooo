import {useEffect, useRef, useState} from 'react';
import {CheckCircle2, Download, FileCode, FileText, Loader2, Send, Video, X} from 'lucide-react';
import type {ExportQuality, ProjectData, QuotaSnapshot, ServerStatus} from '../types';
import {createCameraState, getCanvasDimensions, renderKineticFrame} from '../utils/canvasRenderer';
import {getOrCreateClientId} from '../utils/clientId';
import {exportLinesToSrt, exportLinesToVtt, formatTimeShort} from '../utils/formatter';
import {readJsonSafe} from '../utils/safeFetch';
import {triggerHaptic} from '../utils/telegram';

interface ExportModalProps {
  open: boolean;
  project: ProjectData;
  audioUrl: string | null;
  bgImageElement: HTMLImageElement | null;
  telegramInitData: string;
  isTelegramMiniApp: boolean;
  serverStatus: ServerStatus | null;
  adminToken: string | null;
  quota: QuotaSnapshot | null;
  onQuotaUpdated: (quota: QuotaSnapshot) => void;
  onClose: () => void;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function pickBestVideoMime(): {mimeType: string; ext: 'mp4' | 'webm'} {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return {mimeType: '', ext: 'mp4'};
  }
  const candidates: Array<{mime: string; ext: 'mp4' | 'webm'}> = [
    {mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4'},
    {mime: 'video/mp4', ext: 'mp4'},
    {mime: 'video/webm;codecs=vp9,opus', ext: 'webm'},
    {mime: 'video/webm;codecs=vp8,opus', ext: 'webm'},
    {mime: 'video/webm', ext: 'webm'},
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mime)) {
        return {mimeType: c.mime, ext: c.ext};
      }
    } catch {
      // ignore invalid codec check on older Safari
    }
  }
  return {mimeType: '', ext: 'webm'};
}

export function ExportModal({
  open,
  project,
  audioUrl,
  bgImageElement,
  telegramInitData,
  isTelegramMiniApp,
  serverStatus,
  adminToken,
  quota,
  onQuotaUpdated,
  onClose,
}: ExportModalProps) {
  const [quality, setQuality] = useState<ExportQuality>({
    id: '720p',
    label: '720p HD',
    fps: 30,
  });
  const [isExporting, setIsExporting] = useState(false);
  const [isSendingTg, setIsSendingTg] = useState(false);
  const [tgSentOk, setTgSentOk] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedBlob, setCompletedBlob] = useState<Blob | null>(null);
  const [completedUrl, setCompletedUrl] = useState<string | null>(null);
  const [completedName, setCompletedName] = useState<string>('');

  const cancelRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);

  useEffect(() => {
    return () => {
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
      }
      if (completedUrl) URL.revokeObjectURL(completedUrl);
    };
  }, [completedUrl]);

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

  const dims = getCanvasDimensions(project.settings.aspectRatio, quality.id);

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

  const recordVideoBlob = async (): Promise<{blob: Blob; fileName: string} | null> => {
    setErrorMsg(null);
    setTgSentOk(false);
    cancelRef.current = false;
    setIsExporting(true);
    setProgress(0);
    setStatusMsg('Video oqimi tayyorlanmoqda...');

    try {
      const canvas = document.createElement('canvas');
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error("Canvas kontekstini ochib bo'lmadi.");

      if (typeof canvas.captureStream !== 'function') {
        throw new Error("Bu brauzerda video yozish (captureStream) qo'llab-quvvatlanmaydi. Safari/Chrome oxirgi versiyasidan foydalaning.");
      }
      if (typeof MediaRecorder === 'undefined') {
        throw new Error("Bu brauzerda MediaRecorder mavjud emas. Yangiroq brauzer yoki Telegram ilovasidan foydalaning.");
      }

      const canvasStream = canvas.captureStream(quality.fps);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      let audioCtx: AudioContext | null = null;
      let audioSource: AudioBufferSourceNode | null = null;

      if (audioUrl) {
        setStatusMsg('Audio yuklanmoqda...');
        try {
          const response = await fetch(audioUrl);
          if (!response.ok) throw new Error('Audio fetch failed');
          const arrayBuf = await response.arrayBuffer();
          const AudioCtxCtor =
            window.AudioContext ||
            (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
          if (!AudioCtxCtor) throw new Error('AudioContext unavailable');
          audioCtx = new AudioCtxCtor();
          audioCtxRef.current = audioCtx;
          const decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
          const dest = audioCtx.createMediaStreamDestination();
          audioSource = audioCtx.createBufferSource();
          audioSource.buffer = decoded;
          audioSource.connect(dest);
          const audioTrack = dest.stream.getAudioTracks()[0];
          if (audioTrack) tracks.push(audioTrack);
        } catch {
          setStatusMsg("Audio qo'shilmadi — faqat video yozilmoqda...");
        }
      }

      if (cancelRef.current) return null;

      const preferred = pickBestVideoMime();
      const combinedStream = new MediaStream(tracks);
      const bitRate = quality.id === '1080p' ? 7_500_000 : 4_200_000;
      let recorder: MediaRecorder;
      try {
        recorder = preferred.mimeType
          ? new MediaRecorder(combinedStream, {
              mimeType: preferred.mimeType,
              videoBitsPerSecond: bitRate,
            })
          : new MediaRecorder(combinedStream);
      } catch {
        // Fallback for iOS Safari WebView when explicit mimeType string is rejected
        recorder = new MediaRecorder(combinedStream);
      }
      recorderRef.current = recorder;

      const actualMime = (recorder.mimeType || preferred.mimeType || 'video/mp4').toLowerCase();
      const ext: 'mp4' | 'webm' = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blobType = recorder.mimeType || preferred.mimeType || (ext === 'mp4' ? 'video/mp4' : 'video/webm');

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, {type: blobType}));
        };
      });

      const camera = createCameraState();
      recorder.start(250);

      if (audioSource && audioCtx) {
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
        audioSource.start(0);
      }

      const startWall = performance.now();
      let lastWall = startWall;
      setStatusMsg('Kadrlar yozilmoqda...');

      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          if (cancelRef.current) {
            resolve();
            return;
          }
          const elapsed = (now - startWall) / 1000;
          const dt = Math.min(0.05, Math.max(0.001, (now - lastWall) / 1000));
          lastWall = now;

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
          });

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
          // already ended
        }
      }

      if (recorder.state !== 'inactive') {
        recorder.stop();
      }

      const finalBlob = await donePromise;
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtxRef.current = null;
      }

      if (cancelRef.current) return null;

      const outName = `${baseName}_${project.settings.aspectRatio.replace(':', 'x')}.${ext}`;
      if (completedUrl) URL.revokeObjectURL(completedUrl);
      setCompletedBlob(finalBlob);
      setCompletedUrl(URL.createObjectURL(finalBlob));
      setCompletedName(outName);
      setProgress(100);
      return {blob: finalBlob, fileName: outName};
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Eksport jarayonida xatolik yuz berdi.';
      setErrorMsg(msg);
      return null;
    } finally {
      setIsExporting(false);
    }
  };

  const buildAuthHeaders = (): Record<string, string> => {
    const h: Record<string, string> = {'x-client-id': getOrCreateClientId()};
    if (telegramInitData) h['x-telegram-init-data'] = telegramInitData;
    if (adminToken) h.Authorization = `Bearer ${adminToken}`;
    return h;
  };

  const handleStartVideoExport = async () => {
    setErrorMsg(null);
    // Check & consume daily quota on server before recording
    try {
      const qRes = await fetch('/api/usage/track', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...buildAuthHeaders()},
        body: JSON.stringify({
          theme: project.settings.theme,
          aspectRatio: project.settings.aspectRatio,
          initData: telegramInitData,
        }),
      });
      const qParsed = await readJsonSafe<{quota?: QuotaSnapshot; error?: string}>(qRes);
      if (qParsed.data?.quota) onQuotaUpdated(qParsed.data.quota);
      if (qRes.status === 429) {
        setErrorMsg(qParsed.error || qParsed.data?.error || 'Bugungi limitingiz tugadi.');
        triggerHaptic('error');
        return;
      }
    } catch {
      // Allow offline download if server unreachable
    }

    const result = await recordVideoBlob();
    if (result) {
      triggerDownload(result.blob, result.fileName);
      setStatusMsg('Tayyor! Video fayl yuklab olindi.');
      triggerHaptic('success');
    }
  };

  const handleSendToTelegram = async () => {
    setErrorMsg(null);
    const alreadyExportedBlob = Boolean(completedBlob);
    let targetBlob = completedBlob;
    let targetName = completedName || `${baseName}.webm`;

    if (!targetBlob) {
      const recorded = await recordVideoBlob();
      if (!recorded) return;
      targetBlob = recorded.blob;
      targetName = recorded.fileName;
    }

    setIsSendingTg(true);
    setStatusMsg('Telegram botga yuborilmoqda...');
    try {
      const form = new FormData();
      form.append('video', targetBlob, targetName);
      form.append('initData', telegramInitData);
      form.append('countQuota', alreadyExportedBlob ? 'false' : 'true');
      form.append('caption', `🎬 ${project.name} · KodLyric Studio (${project.settings.aspectRatio})`);

      const res = await fetch('/api/telegram/send-video', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: form,
      });
      const parsed = await readJsonSafe<{ok?: boolean; error?: string; quota?: QuotaSnapshot}>(res);
      if (parsed.data?.quota) onQuotaUpdated(parsed.data.quota);
      if (!parsed.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Telegram botga yuborishda xatolik yuz berdi.');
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md">
      <div className="glass-modal w-full max-w-lg rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/12 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#F5F5FA]">Videoni eksport qilish</h2>
            <p className="mt-0.5 text-xs text-[#A2A2B4] tabular-nums">
              {project.settings.aspectRatio} · {dims.width}×{dims.height} · {formatTimeShort(computedDuration)}
              {quota && (
                <>
                  <span className="mx-1.5 text-white/25">·</span>
                  <span className={quota.unlimited ? 'text-emerald-400' : ''}>
                    {quota.unlimited ? 'Cheksiz (Admin)' : `Limit: ${quota.used}/${quota.limit}`}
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

        <div className="space-y-4 p-5">
          <div>
            <h3 className="text-xs font-semibold text-[#F5F5FA]">Sifat va kadr chastotasi</h3>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              {(
                [
                  {id: '720p', label: '720p HD', fps: 30},
                  {id: '1080p', label: '1080p Full HD', fps: 30},
                ] as ExportQuality[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isExporting || isSendingTg}
                  onClick={() => setQuality(opt)}
                  className={`rounded-xl px-3 py-2.5 text-left transition-all ${
                    quality.id === opt.id
                      ? 'glass-card-active text-[#F5F5FA]'
                      : 'border border-white/12 bg-white/[0.03] text-[#A2A2B4] hover:border-white/25'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="mt-0.5 font-mono text-[11px] opacity-80 tabular-nums">
                    {opt.fps} fps
                  </div>
                </button>
              ))}
            </div>
          </div>

          {(isExporting || isSendingTg || statusMsg) && (
            <div className="space-y-2 rounded-xl border border-white/12 bg-black/35 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[#F5F5FA]">
                  {tgSentOk && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                  <span>{statusMsg}</span>
                </span>
                <span className="font-mono text-[#FF5A6D] tabular-nums">{progress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-[#EF3B4F] to-[#FF7687] transition-all duration-150"
                  style={{width: `${progress}%`}}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="rounded-lg border border-[#EF3B4F]/45 bg-[#EF3B4F]/15 px-3 py-2 text-xs text-[#FFC4CC]">
              {errorMsg}
            </p>
          )}

          {/* Primary Liquid Glass Export Buttons */}
          <div className="space-y-2.5">
            {!isExporting ? (
              <button
                type="button"
                disabled={isSendingTg}
                onClick={handleStartVideoExport}
                className="glass-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-45"
              >
                <Video className="h-4 w-4" />
                <span>Videoni yozish va yuklab olish</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <div className="glass-btn flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-medium">
                  <Loader2 className="h-4 w-4 animate-spin text-[#FF5A6D]" />
                  <span>Yozilmoqda... ({progress}%)</span>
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

            {/* Telegram Bot Video Delivery Button */}
            <button
              type="button"
              disabled={isExporting || isSendingTg}
              onClick={handleSendToTelegram}
              className="glass-btn-telegram flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-45"
            >
              {isSendingTg ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Telegramga yuborilmoqda...</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {isTelegramMiniApp
                      ? 'Telegram bot chatimga yuborish'
                      : 'Telegram botga yuborish'}
                  </span>
                </>
              )}
            </button>
          </div>

          {!isTelegramMiniApp && (
            <p className="text-[11px] leading-relaxed text-[#A2A2B4]">
              {serverStatus?.telegramConfigured
                ? "Video to'g'ridan-to'g'ri chatga borishi uchun ushbu saytni Telegram botingiz ichidagi Mini App orqali oching."
                : "Telegram bot orqali video yuborish uchun serverga TELEGRAM_BOT_TOKEN va TELEGRAM_MINI_APP_URL qo'shing."}
            </p>
          )}

          {completedUrl && !isExporting && (
            <a
              href={completedUrl}
              download={completedName}
              className="glass-btn flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5 text-[#FF5A6D]" />
              <span>Qayta yuklab olish: {completedName}</span>
            </a>
          )}

          <div className="border-t border-white/10 pt-4">
            <h3 className="text-xs font-semibold text-[#A2A2B4]">Alohida yuklab olish</h3>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={project.lines.length === 0}
                onClick={handleDownloadSrt}
                className="glass-btn flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium disabled:opacity-40"
              >
                <FileText className="h-3.5 w-3.5 text-[#A2A2B4]" />
                <span>SRT</span>
              </button>
              <button
                type="button"
                disabled={project.lines.length === 0}
                onClick={handleDownloadVtt}
                className="glass-btn flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium disabled:opacity-40"
              >
                <FileText className="h-3.5 w-3.5 text-[#A2A2B4]" />
                <span>VTT</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="glass-btn flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium"
              >
                <FileCode className="h-3.5 w-3.5 text-[#A2A2B4]" />
                <span>JSON</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
