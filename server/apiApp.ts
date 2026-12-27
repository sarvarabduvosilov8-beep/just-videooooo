import {del, get} from '@vercel/blob';
import {handleUpload, type HandleUploadBody} from '@vercel/blob/client';
import express from 'express';
import multer from 'multer';
import path from 'path';
import {
  ensureDailyBucket,
  getBotLatencySummary,
  getEnvAdminPassword,
  getLast7DayKeys,
  getOrCreateUser,
  getQuotaSnapshot,
  getStorageBackend,
  getTodayKey,
  hashPassword,
  isTelegramAdminId,
  issueAdminToken,
  loadStore,
  pushEvent,
  resolveBlobAccess,
  saveStore,
  verifyAdminToken,
  verifyPasswordScrypt,
  verifyTelegramInitData,
} from './store.ts';
import {
  configureTelegramWebhook,
  fetchTelegramWebhookInfo,
  getMiniAppUrl,
  handleTelegramWebhookUpdate,
  normalizeHttpsUrl,
} from './telegramBot.ts';

const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_TELEGRAM_BYTES = 48 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.m4a',
  '.mp4',
  '.mpeg',
  '.mpga',
  '.ogg',
  '.oga',
  '.flac',
  '.webm',
  '.mov',
]);

const ALLOWED_LANGUAGES = new Set(['uz', 'en', 'ru', 'tr', 'kk', 'es', 'de', 'fr']);

interface GroqWord {
  word: string;
  start: number;
  end: number;
}

interface GroqSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

interface GroqResponse {
  text?: string;
  language?: string;
  duration?: number;
  words?: GroqWord[];
  segments?: GroqSegment[];
  error?: {message?: string};
}

function sanitizeFilename(name: string, fallback = 'audio.mp3'): string {
  const base = path.basename(name || fallback).replace(/[^\w.-]/g, '_');
  const collapsed = base.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return (collapsed || fallback).slice(0, 120);
}

function sanitizeClientId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return clean || 'anonymous';
}

function isAllowedTempBlobUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname.endsWith('.blob.vercel-storage.com')) return false;
    if (!parsed.pathname.includes('/kodlyric-tmp/')) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchTempBlobBuffer(blobUrl: string, maxBytes: number): Promise<Buffer> {
  if (!isAllowedTempBlobUrl(blobUrl)) {
    throw new Error("Noto'g'ri yoki ruxsat etilmagan fayl havolasi.");
  }
  if (blobUrl.includes('.private.blob.vercel-storage.com')) {
    // Private Blob store: URL is not publicly readable, use the SDK with server credentials
    const result = await get(blobUrl, {access: 'private', useCache: false});
    if (!result || result.statusCode !== 200 || !result.stream) {
      throw new Error("Yuklangan faylni o'qib bo'lmadi.");
    }
    if (result.blob.size > maxBytes) {
      throw new Error(`Fayl hajmi ruxsat etilgan limitdan (${Math.round(maxBytes / (1024 * 1024))} MB) oshdi.`);
    }
    const ab = await new Response(result.stream).arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error(`Fayl hajmi ruxsat etilgan limitdan (${Math.round(maxBytes / (1024 * 1024))} MB) oshdi.`);
    }
    return Buffer.from(ab);
  }
  const resp = await fetch(blobUrl, {cache: 'no-store'});
  if (!resp.ok) {
    throw new Error(`Yuklangan faylni o'qib bo'lmadi (HTTP ${resp.status}).`);
  }
  const lenHeader = Number(resp.headers.get('content-length') || 0);
  if (lenHeader > maxBytes) {
    throw new Error(`Fayl hajmi ruxsat etilgan limitdan (${Math.round(maxBytes / (1024 * 1024))} MB) oshdi.`);
  }
  const ab = await resp.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    throw new Error(`Fayl hajmi ruxsat etilgan limitdan (${Math.round(maxBytes / (1024 * 1024))} MB) oshdi.`);
  }
  return Buffer.from(ab);
}

const ALLOWED_DIRECT_UPLOAD_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/flac',
  'audio/webm',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/octet-stream',
];

function buildFallbackWords(segments: GroqSegment[]): GroqWord[] {
  const fallback: GroqWord[] = [];
  for (const seg of segments) {
    const parts = String(seg.text || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) continue;
    const totalDur = Math.max(0.1, Number(seg.end) - Number(seg.start));
    const totalChars = parts.reduce((acc, p) => acc + Math.max(1, p.length), 0);
    let cursor = Number(seg.start);
    for (const part of parts) {
      const weight = Math.max(1, part.length) / totalChars;
      const dur = totalDur * weight;
      fallback.push({
        word: part,
        start: Number(cursor.toFixed(3)),
        end: Number((cursor + dur).toFixed(3)),
      });
      cursor += dur;
    }
  }
  return fallback;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {fileSize: MAX_UPLOAD_BYTES},
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    const validMime = mime.startsWith('audio/') || mime.startsWith('video/') || mime === 'application/octet-stream';
    const validExt = ALLOWED_EXTENSIONS.has(ext);
    if (validMime && (validExt || mime.startsWith('audio/') || mime.startsWith('video/'))) {
      cb(null, true);
    } else {
      cb(new Error("Qo'llab-quvvatlanmaydigan fayl formati. MP3, WAV, M4A, OGG, FLAC, WebM yoki MP4 yuklang."));
    }
  },
});

const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: {fileSize: MAX_VIDEO_TELEGRAM_BYTES},
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    if (mime.startsWith('video/') || mime === 'application/octet-stream') {
      cb(null, true);
    } else {
      cb(new Error('Faqat video fayl (.mp4 yoki .webm) yuborilishi mumkin.'));
    }
  },
});

function resolveActor(req: express.Request, bodyInitData?: string): {
  id: string;
  kind: 'telegram' | 'web';
  telegramId?: number;
  name: string;
  username?: string;
  isAdminBypass: boolean;
} {
  const adminTokenCheck = verifyAdminToken(req.header('authorization'));
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const initData = (bodyInitData || req.header('x-telegram-init-data') || '').trim();

  if (initData && botToken) {
    const verified = verifyTelegramInitData(initData, botToken);
    if (verified.valid && verified.user) {
      return {
        id: `tg_${verified.user.id}`,
        kind: 'telegram',
        telegramId: verified.user.id,
        name: verified.user.first_name,
        username: verified.user.username,
        isAdminBypass: adminTokenCheck.valid || isTelegramAdminId(verified.user.id),
      };
    }
  }

  const clientId = sanitizeClientId(req.header('x-client-id') || 'web_guest');
  return {
    id: `web_${clientId}`,
    kind: 'web',
    name: `Web #${clientId.slice(0, 6)}`,
    isAdminBypass: adminTokenCheck.valid,
  };
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const check = verifyAdminToken(req.header('authorization'));
  if (!check.valid) {
    res.status(401).json({error: 'Admin avtorizatsiyasi talab qilinadi.'});
    return;
  }
  next();
}

export function attachApiRoutes(app: express.Express): void {
  app.use(express.json({limit: '2mb'}));

  const rawAudioParser = express.raw({type: 'application/octet-stream', limit: MAX_UPLOAD_BYTES});
  const rawVideoParser = express.raw({type: 'application/octet-stream', limit: MAX_VIDEO_TELEGRAM_BYTES});

  app.get('/api/status', async (_req, res) => {
    const store = await loadStore();
    const hasEnvAdmin = getEnvAdminPassword().length > 0;
    res.json({
      groqConfigured: Boolean((process.env.GROQ_API_KEY || '').trim()),
      telegramConfigured: Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim()),
      blobConfigured: getStorageBackend() === 'vercel-blob',
      blobAccess: getStorageBackend() === 'vercel-blob' ? await resolveBlobAccess() : null,
      storageBackend: getStorageBackend(),
      dailyLimit: store.settings.dailyLimit,
      adminConfigured: hasEnvAdmin || Boolean(store.adminCredential),
      adminRequiresSetup: !hasEnvAdmin && !store.adminCredential,
      miniAppUrl: getMiniAppUrl(),
      maxUploadBytes: MAX_UPLOAD_BYTES,
      model: 'whisper-large-v3-turbo',
      templateDefaults: {
        fontSize: store.settings.templateFontSize,
        grain: store.settings.templateGrain,
        glitch: store.settings.templateGlitch,
        bgDarkness: store.settings.templateBgDarkness,
      },
    });
  });

  // Vercel Blob direct client upload token endpoint (bypasses Vercel 4.5 MB serverless body limit!)
  app.post('/api/blob/upload-token', async (req, res) => {
    if (getStorageBackend() !== 'vercel-blob') {
      res.status(503).json({
        error: "BLOB_READ_WRITE_TOKEN sozlanmagan. Vercel Storage → Blob ni ulang.",
      });
      return;
    }

    try {
      const body = req.body as HandleUploadBody;
      const jsonResponse = await handleUpload({
        body,
        request: req,
        onBeforeGenerateToken: async (pathname) => {
          if (!pathname.startsWith('kodlyric-tmp/')) {
            throw new Error("Faqat vaqtinchalik 'kodlyric-tmp/' papkasiga yuklash mumkin.");
          }
          return {
            allowedContentTypes: ALLOWED_DIRECT_UPLOAD_TYPES,
            maximumSizeInBytes: MAX_VIDEO_TELEGRAM_BYTES,
            addRandomSuffix: true,
            allowOverwrite: false,
            validUntil: Date.now() + 10 * 60 * 1000,
          };
        },
        onUploadCompleted: async () => {
          // Temporary files are immediately fetched & deleted inside /api/transcribe or /api/telegram/send-video
        },
      });
      res.json(jsonResponse);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Blob upload token xatoligi.';
      res.status(400).json({error: msg});
    }
  });

  // Pollinations AI image proxy (used by Kod-She'r for background images)
  app.get('/api/image', async (req, res) => {
    try {
      const prompt = String(req.query.prompt || '').trim().slice(0, 420);
      if (!prompt) {
        res.status(400).json({error: 'prompt kerak.'});
        return;
      }
      const seed = String(req.query.seed || '').replace(/[^0-9]/g, '').slice(0, 9) || '1';
      const w = Math.min(1024, Math.max(256, Number(req.query.w) || 768));
      const h = Math.min(1792, Math.max(256, Number(req.query.h) || 1344));
      const target = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${w}&height=${h}&seed=${seed}&nologo=true&enhance=false&model=flux`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 55000);
      const apiKey = (process.env.POLLINATIONS_API_KEY || process.env.POLLINATIONS_TOKEN || '').trim();
      const headers: Record<string, string> = {Accept: 'image/*'};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      let upstream: Response;
      try {
        upstream = await fetch(target, {signal: controller.signal, headers});
      } finally {
        clearTimeout(timer);
      }
      if (!upstream.ok) {
        res.status(502).json({error: `Rasm xizmati xatosi (HTTP ${upstream.status}).`});
        return;
      }
      const arr = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(arr);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Rasm yaratishda xatolik.';
      res.status(502).json({error: `Pollinations: ${msg}`});
    }
  });

  // Current user's daily quota snapshot
  app.get('/api/usage', async (req, res) => {
    const store = await loadStore();
    const actor = resolveActor(req);
    const user = getOrCreateUser(store, actor);
    await saveStore(store);
    const quota = getQuotaSnapshot(store, user, actor.isAdminBypass);
    res.json({...quota, userId: user.id, kind: user.kind});
  });

  // Check & increment daily quota when exporting a video in the browser
  app.post('/api/usage/track', async (req, res) => {
    const store = await loadStore();
    const bodyInitData = typeof req.body?.initData === 'string' ? req.body.initData : '';
    const actor = resolveActor(req, bodyInitData);
    const user = getOrCreateUser(store, actor);
    const quota = getQuotaSnapshot(store, user, actor.isAdminBypass);
    const today = getTodayKey();
    const bucket = ensureDailyBucket(store, today);
    if (!bucket.activeUsers.includes(user.id)) bucket.activeUsers.push(user.id);

    const theme = typeof req.body?.theme === 'string' ? req.body.theme.slice(0, 24) : 'js-code';
    const aspectRatio = typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio.slice(0, 12) : '9:16';

    if (!quota.unlimited && quota.used >= quota.limit) {
      store.totals.limitHits += 1;
      bucket.limitHits += 1;
      pushEvent(store, {
        type: 'limit_hit',
        userId: user.id,
        userName: user.name,
        detail: `Eksport limiti (${quota.limit}/kun)`,
        theme,
        aspectRatio,
      });
      await saveStore(store);
      res.status(429).json({
        code: 'DAILY_LIMIT_REACHED',
        error: `Bugungi limitingiz tugadi (${quota.limit}/${quota.limit}). Ertaga yana davom etishingiz mumkin.`,
        quota,
      });
      return;
    }

    user.dailyCounts[today] = (user.dailyCounts[today] || 0) + 1;
    user.totalExports += 1;
    store.totals.exports += 1;
    bucket.exports += 1;
    store.totals.themes[theme] = (store.totals.themes[theme] || 0) + 1;
    store.totals.aspectRatios[aspectRatio] = (store.totals.aspectRatios[aspectRatio] || 0) + 1;

    pushEvent(store, {
      type: 'export',
      userId: user.id,
      userName: user.name,
      detail: `${theme} · ${aspectRatio}`,
      theme,
      aspectRatio,
    });
    await saveStore(store);

    res.json({
      ok: true,
      quota: getQuotaSnapshot(store, user, actor.isAdminBypass),
    });
  });

  // Telegram Bot Webhook (handles colored Reply Keyboard panel & /start)
  app.post('/api/telegram/webhook', async (req, res) => {
    const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (webhookSecret) {
      const provided = req.header('x-telegram-bot-api-secret-token') || '';
      if (provided !== webhookSecret) {
        res.status(401).json({ok: false});
        return;
      }
    }
    try {
      await handleTelegramWebhookUpdate(req.body);
    } catch (err) {
      console.warn('Webhook error:', err instanceof Error ? err.message : err);
    }
    res.json({ok: true});
  });

  // Telegram Mini App -> Bot sendVideo route (supports raw binary OR multipart + HMAC verification)
  app.post('/api/telegram/send-video', (req, res) => {
    const handleSendVideo = async (
      fileBuf: Buffer | null,
      origName: string,
      origMime: string,
      initDataRaw: string,
      countQuotaRaw: string,
      captionRaw: string
    ) => {
      const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      if (!botToken) {
        res.status(503).json({
          code: 'TELEGRAM_TOKEN_MISSING',
          error: "Serverda TELEGRAM_BOT_TOKEN sozlanmagan. Uni Settings → Secrets bo'limiga qo'shing.",
        });
        return;
      }

      if (!fileBuf || fileBuf.length === 0) {
        res.status(400).json({error: 'Video fayl topilmadi (0 bayt). Qayta urinib ko\'ring.'});
        return;
      }

      const initData = initDataRaw.trim();
      const verified = verifyTelegramInitData(initData, botToken);
      if (!verified.valid || !verified.user) {
        res.status(401).json({
          error: 'Telegram sessiyasi tasdiqlanmadi. Ilovani Telegram bot ichidagi Mini App orqali ochib yuboring.',
        });
        return;
      }

      const store = await loadStore();
      const user = getOrCreateUser(store, {
        id: `tg_${verified.user.id}`,
        kind: 'telegram',
        telegramId: verified.user.id,
        name: verified.user.first_name,
        username: verified.user.username,
      });

      const adminCheck = verifyAdminToken(req.header('authorization'));
      const quota = getQuotaSnapshot(store, user, adminCheck.valid || isTelegramAdminId(verified.user.id));
      const today = getTodayKey();
      const bucket = ensureDailyBucket(store, today);
      if (!bucket.activeUsers.includes(user.id)) bucket.activeUsers.push(user.id);

      const skipCount = countQuotaRaw === 'false';
      if (!skipCount && !quota.unlimited && quota.used >= quota.limit) {
        store.totals.limitHits += 1;
        bucket.limitHits += 1;
        pushEvent(store, {
          type: 'limit_hit',
          userId: user.id,
          userName: user.name,
          detail: `Telegram eksport limiti (${quota.limit}/kun)`,
        });
        await saveStore(store);
        res.status(429).json({
          code: 'DAILY_LIMIT_REACHED',
          error: `Bugungi limitingiz tugadi (${quota.limit}/${quota.limit}). Ertaga qayta urinib ko'ring.`,
          quota,
        });
        return;
      }

      const caption = captionRaw.trim().slice(0, 900) || '🎬 KodLyric Studio orqali tayyorlandi';

      try {
        const tgForm = new FormData();
        const safeName = sanitizeFilename(origName, 'kodlyric_video.mp4');
        const mimeType = origMime && origMime.startsWith('video/') ? origMime : 'video/mp4';
        const uint8 = new Uint8Array(fileBuf);
        const blob = new Blob([uint8], {type: mimeType});

        tgForm.append('chat_id', String(verified.user.id));
        tgForm.append('caption', caption);
        tgForm.append('supports_streaming', 'true');
        tgForm.append('video', blob, safeName);

        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendVideo`, {
          method: 'POST',
          body: tgForm,
        });

        const tgText = await tgRes.text();
        let tgJson: {ok?: boolean; description?: string} = {};
        try {
          tgJson = JSON.parse(tgText) as {ok?: boolean; description?: string};
        } catch {
          tgJson = {};
        }

        if (!tgRes.ok || !tgJson.ok) {
          res.status(502).json({
            error: `Telegram yuborish xatoligi: ${tgJson.description || tgRes.status}`,
          });
          return;
        }

        if (!skipCount) {
          user.dailyCounts[today] = (user.dailyCounts[today] || 0) + 1;
        }
        user.totalTelegramSends += 1;
        store.totals.telegramSends += 1;
        bucket.telegramSends += 1;
        pushEvent(store, {
          type: 'telegram_send',
          userId: user.id,
          userName: user.name,
          detail: safeName,
        });
        await saveStore(store);

        res.json({
          ok: true,
          chatId: verified.user.id,
          quota: getQuotaSnapshot(store, user, adminCheck.valid || isTelegramAdminId(verified.user.id)),
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Telegram bilan ulanishda xatolik.';
        res.status(500).json({error: msg});
      }
    };

    const ct = (req.header('content-type') || '').toLowerCase();
    if (ct.includes('application/json') && typeof req.body?.blobUrl === 'string') {
      const blobUrl = req.body.blobUrl.trim();
      void (async () => {
        try {
          const buf = await fetchTempBlobBuffer(blobUrl, MAX_VIDEO_TELEGRAM_BYTES);
          await handleSendVideo(
            buf,
            typeof req.body?.fileName === 'string' ? req.body.fileName : 'kodlyric_video.mp4',
            typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'video/mp4',
            typeof req.body?.initData === 'string' ? req.body.initData : req.header('x-telegram-init-data') || '',
            req.body?.countQuota === false || req.body?.countQuota === 'false' ? 'false' : 'true',
            typeof req.body?.caption === 'string' ? req.body.caption : ''
          );
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Blob videoni olishda xatolik.';
          if (!res.headersSent) res.status(400).json({error: msg});
        } finally {
          if (isAllowedTempBlobUrl(blobUrl)) {
            await del(blobUrl).catch(() => {});
          }
        }
      })();
      return;
    }

    if (ct.includes('application/octet-stream')) {
      rawVideoParser(req, res, (rawErr: unknown) => {
        if (rawErr) {
          res.status(413).json({error: 'Video hajmi ruxsat etilgan limitdan oshdi.'});
          return;
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        const captionHeader = req.header('x-video-caption') || '';
        let decodedCaption = '🎬 KodLyric Studio';
        try {
          if (captionHeader) decodedCaption = decodeURIComponent(captionHeader);
        } catch {
          decodedCaption = '🎬 KodLyric Studio';
        }
        handleSendVideo(
          buf,
          req.header('x-file-name') || 'kodlyric_video.mp4',
          req.header('x-file-mime') || 'video/mp4',
          req.header('x-telegram-init-data') || '',
          req.header('x-count-quota') || 'true',
          decodedCaption
        );
      });
      return;
    }

    videoUpload.single('video')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Video hajmi Telegram limiti (48 MB) dan oshib ketdi. 720p sifatni tanlang.',
          });
          return;
        }
        const message = uploadErr instanceof Error ? uploadErr.message : 'Video yuklashda xatolik.';
        res.status(400).json({error: message});
        return;
      }

      const file = req.file;
      handleSendVideo(
        file?.buffer || null,
        file?.originalname || 'kodlyric_video.mp4',
        file?.mimetype || 'video/mp4',
        typeof req.body?.initData === 'string' ? req.body.initData : '',
        typeof req.body?.countQuota === 'string' ? req.body.countQuota : 'true',
        typeof req.body?.caption === 'string' ? req.body.caption : ''
      );
    });
  });

  // Groq Whisper transcription route (supports BOTH raw binary octet-stream AND multipart/form-data)
  app.post('/api/transcribe', (req, res) => {
    const processAudioBuffer = async (
      fileBuf: Buffer | null,
      origName: string,
      origMime: string,
      requestedLangRaw: string,
      promptRaw: string,
      bodyInitData: string
    ) => {
      const apiKey = (process.env.GROQ_API_KEY || '').trim();
      if (!apiKey) {
        res.status(503).json({
          code: 'GROQ_KEY_MISSING',
          error:
            "Serverda GROQ_API_KEY sozlanmagan. Uni Settings → Secrets bo'limiga qo'shing yoki demo/qo'lda tahrirlash rejimidan foydalaning.",
        });
        return;
      }

      if (!fileBuf || fileBuf.length === 0) {
        res.status(400).json({
          error:
            "Audio yoki video fayl bo'sh keldi (0 bayt). Faylni qaytadan tanlab ko'ring yoki kichikroq MP3/M4A yuklang.",
        });
        return;
      }

      const store = await loadStore();
      const actor = resolveActor(req, bodyInitData);
      const user = getOrCreateUser(store, actor);
      const quota = getQuotaSnapshot(store, user, actor.isAdminBypass);
      const today = getTodayKey();
      const bucket = ensureDailyBucket(store, today);
      if (!bucket.activeUsers.includes(user.id)) bucket.activeUsers.push(user.id);

      if (!quota.unlimited && quota.used >= quota.limit) {
        store.totals.limitHits += 1;
        bucket.limitHits += 1;
        pushEvent(store, {
          type: 'limit_hit',
          userId: user.id,
          userName: user.name,
          detail: `Whisper limiti (${quota.limit}/kun)`,
        });
        await saveStore(store);
        res.status(429).json({
          code: 'DAILY_LIMIT_REACHED',
          error: `Bugungi limitingiz tugadi (${quota.limit}/${quota.limit}). Admin uchun cheklov yo'q.`,
          quota,
        });
        return;
      }

      try {
        const formData = new FormData();
        const safeName = sanitizeFilename(origName, 'audio.mp3');
        const mimeType =
          origMime && origMime !== 'application/octet-stream' && (origMime.startsWith('audio/') || origMime.startsWith('video/'))
            ? origMime
            : 'audio/mpeg';
        const uint8 = new Uint8Array(fileBuf);
        const blob = new Blob([uint8], {type: mimeType});

        formData.append('file', blob, safeName);
        formData.append('model', 'whisper-large-v3-turbo');
        formData.append('response_format', 'verbose_json');
        formData.append('timestamp_granularities[]', 'word');
        formData.append('timestamp_granularities[]', 'segment');

        const requestedLang = requestedLangRaw.trim().toLowerCase();
        if (requestedLang && requestedLang !== 'auto' && ALLOWED_LANGUAGES.has(requestedLang)) {
          formData.append('language', requestedLang);
        }

        const promptHint = promptRaw.trim().slice(0, 220);
        if (promptHint) {
          formData.append('prompt', promptHint);
        }

        const groqRes = await fetch(GROQ_TRANSCRIBE_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
          body: formData,
        });

        const rawText = await groqRes.text();
        let data: GroqResponse = {};
        try {
          data = JSON.parse(rawText) as GroqResponse;
        } catch {
          data = {};
        }

        if (!groqRes.ok) {
          const upstreamMsg = data.error?.message || `Groq API xatoligi (${groqRes.status})`;
          if (groqRes.status === 401) {
            res.status(502).json({
              error: 'GROQ_API_KEY yaroqsiz yoki muddati tugagan. Secrets panelidagi kalitni tekshiring.',
            });
            return;
          }
          if (groqRes.status === 429) {
            res.status(429).json({
              error: "Groq so'rovlar limiti vaqtincha tugadi. Bir necha soniyadan so'ng qayta urinib ko'ring.",
            });
            return;
          }
          res.status(502).json({error: `Transkripsiya xatoligi: ${upstreamMsg}`});
          return;
        }

        const segments: GroqSegment[] = Array.isArray(data.segments)
          ? data.segments
              .map((seg, idx) => ({
                id: typeof seg.id === 'number' ? seg.id : idx,
                start: Math.max(0, Number(seg.start) || 0),
                end: Math.max(Number(seg.start) || 0, Number(seg.end) || 0),
                text: String(seg.text || '').trim(),
              }))
              .filter((s) => s.text.length > 0)
          : [];

        const rawWords: GroqWord[] = Array.isArray(data.words)
          ? data.words
              .map((w) => ({
                word: String(w.word || '').trim(),
                start: Math.max(0, Number(w.start) || 0),
                end: Math.max(Number(w.start) || 0, Number(w.end) || 0),
              }))
              .filter((w) => w.word.length > 0)
          : [];

        const words = rawWords.length > 0 ? rawWords : buildFallbackWords(segments);
        const duration =
          Number(data.duration) ||
          (words.length > 0 ? words[words.length - 1].end : segments.length > 0 ? segments[segments.length - 1].end : 0);

        user.totalTranscriptions += 1;
        store.totals.transcriptions += 1;
        bucket.transcriptions += 1;
        pushEvent(store, {
          type: 'transcribe',
          userId: user.id,
          userName: user.name,
          detail: `${safeName} (${words.length} so'z)`,
        });
        await saveStore(store);

        res.json({
          text: String(data.text || '').trim(),
          language: String(data.language || requestedLang || 'auto'),
          duration: Number(duration.toFixed(3)),
          words,
          segments,
          quota: getQuotaSnapshot(store, user, actor.isAdminBypass),
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Noma'lum server xatoligi.";
        res.status(500).json({error: `Transkripsiya jarayonida xatolik: ${message}`});
      }
    };

    // Fast & bulletproof direct Blob URL mode (bypasses Vercel 4.5 MB limit -> up to 25 MB!)
    const ct = (req.header('content-type') || '').toLowerCase();
    if (ct.includes('application/json') && typeof req.body?.blobUrl === 'string') {
      const blobUrl = req.body.blobUrl.trim();
      void (async () => {
        try {
          const buf = await fetchTempBlobBuffer(blobUrl, MAX_UPLOAD_BYTES);
          await processAudioBuffer(
            buf,
            typeof req.body?.fileName === 'string' ? req.body.fileName : 'audio.mp3',
            typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/mpeg',
            typeof req.body?.language === 'string' ? req.body.language : 'auto',
            typeof req.body?.prompt === 'string' ? req.body.prompt : '',
            typeof req.body?.initData === 'string' ? req.body.initData : req.header('x-telegram-init-data') || ''
          );
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Blob audioni olishda xatolik.';
          if (!res.headersSent) res.status(400).json({error: msg});
        } finally {
          if (isAllowedTempBlobUrl(blobUrl)) {
            await del(blobUrl).catch(() => {});
          }
        }
      })();
      return;
    }

    // Fast & bulletproof raw binary upload path (bypasses iOS FormData/IndexedDB & Unicode filename bugs!)
    if (ct.includes('application/octet-stream')) {
      rawAudioParser(req, res, (rawErr: unknown) => {
        if (rawErr) {
          res.status(413).json({
            error: 'Fayl hajmi 25 MB dan oshmasligi kerak. Kichikroq audio yoki qisqaroq parcha yuklang.',
          });
          return;
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        processAudioBuffer(
          buf,
          req.header('x-file-name') || 'audio.mp3',
          req.header('x-file-mime') || 'audio/mpeg',
          req.header('x-audio-language') || 'auto',
          req.header('x-audio-prompt') || '',
          req.header('x-telegram-init-data') || ''
        );
      });
      return;
    }

    upload.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Fayl hajmi 25 MB dan oshmasligi kerak. Kichikroq audio yoki qisqaroq parcha yuklang.',
          });
          return;
        }
        const message = uploadErr instanceof Error ? uploadErr.message : 'Faylni yuklashda xatolik yuz berdi.';
        res.status(400).json({error: message});
        return;
      }

      const file = req.file;
      processAudioBuffer(
        file?.buffer || null,
        file?.originalname || 'audio.mp3',
        file?.mimetype || 'audio/mpeg',
        typeof req.body?.language === 'string' ? req.body.language : 'auto',
        typeof req.body?.prompt === 'string' ? req.body.prompt : '',
        typeof req.body?.initData === 'string' ? req.body.initData : ''
      );
    });
  });

  // ===== ADMIN AUTH & PANEL ROUTES =====
  app.get('/api/admin/state', async (_req, res) => {
    const store = await loadStore();
    const envPw = getEnvAdminPassword();
    res.json({
      requiresSetup: envPw.length === 0 && !store.adminCredential,
      envPasswordActive: envPw.length > 0,
      telegramAdminConfigured: Boolean((process.env.TELEGRAM_ADMIN_ID || '').trim()),
    });
  });

  app.post('/api/admin/setup', async (req, res) => {
    const store = await loadStore(true);
    if (getEnvAdminPassword().length > 0 || store.adminCredential) {
      res.status(409).json({error: 'Admin paroli allaqachon o\'rnatilgan.'});
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 6) {
      res.status(400).json({error: 'Parol kamida 6 ta belgidan iborat bo\'lishi kerak.'});
      return;
    }
    const {salt, hash} = hashPassword(password);
    store.adminCredential = {salt, hash, claimedAt: Date.now()};
    await saveStore(store);
    res.json({ok: true, token: issueAdminToken('owner')});
  });

  app.post('/api/admin/login', async (req, res) => {
    const store = await loadStore(true);
    const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const initData = typeof req.body?.initData === 'string' ? req.body.initData.trim() : '';

    // Verified Telegram Admin instant login
    if (initData && botToken) {
      const verified = verifyTelegramInitData(initData, botToken);
      if (verified.valid && verified.user && isTelegramAdminId(verified.user.id)) {
        res.json({ok: true, token: issueAdminToken(`tg_${verified.user.id}`), via: 'telegram'});
        return;
      }
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const envPw = getEnvAdminPassword();

    if (envPw.length > 0) {
      const envHash = hashPassword(envPw, 'kodlyric_env_salt_v1');
      const inputHash = hashPassword(password, 'kodlyric_env_salt_v1');
      if (envHash.hash === inputHash.hash) {
        res.json({ok: true, token: issueAdminToken('env_admin'), via: 'password'});
        return;
      }
      res.status(401).json({error: 'Noto\'g\'ri admin paroli.'});
      return;
    }

    if (!store.adminCredential) {
      res.status(400).json({error: 'Avval admin parolini yarating.'});
      return;
    }

    if (verifyPasswordScrypt(password, store.adminCredential.salt, store.adminCredential.hash)) {
      res.json({ok: true, token: issueAdminToken('owner'), via: 'password'});
      return;
    }

    res.status(401).json({error: 'Noto\'g\'ri admin paroli.'});
  });

  app.get('/api/admin/stats', requireAdmin, async (_req, res) => {
    const store = await loadStore(true);
    const today = getTodayKey();
    const last7 = getLast7DayKeys();

    const usersList = Object.values(store.users)
      .map((u) => ({
        ...u,
        usedToday: Number(u.dailyCounts[today] || 0),
      }))
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt);

    const chart = last7.map((day) => {
      const b = store.daily[day];
      return {
        day: day.slice(5),
        fullDate: day,
        transcriptions: b?.transcriptions || 0,
        exports: b?.exports || 0,
        telegramSends: b?.telegramSends || 0,
        activeUsers: b?.activeUsers?.length || 0,
      };
    });

    const webhookInfo = await fetchTelegramWebhookInfo();

    res.json({
      storageBackend: getStorageBackend(),
      today,
      settings: store.settings,
      totals: {
        users: usersList.length,
        activeToday: store.daily[today]?.activeUsers?.length || 0,
        transcriptions: store.totals.transcriptions,
        exports: store.totals.exports,
        telegramSends: store.totals.telegramSends,
        limitHits: store.totals.limitHits,
        themes: store.totals.themes,
        aspectRatios: store.totals.aspectRatios,
      },
      chart,
      users: usersList,
      events: [...store.events].reverse().slice(0, 40),
      webhookInfo,
      miniAppUrl: getMiniAppUrl(),
      system: {
        groqConfigured: Boolean((process.env.GROQ_API_KEY || '').trim()),
        telegramConfigured: Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim()),
        blobConfigured: getStorageBackend() === 'vercel-blob',
        telegramAdminConfigured: Boolean((process.env.TELEGRAM_ADMIN_ID || '').trim()),
        envPasswordActive: getEnvAdminPassword().length > 0,
      },
      metrics: getBotLatencySummary(store),
    });
  });

  app.patch('/api/admin/settings', requireAdmin, async (req, res) => {
    const store = await loadStore(true);
    const limit = Number(req.body?.dailyLimit);
    if (Number.isFinite(limit) && limit >= 1 && limit <= 500) {
      store.settings.dailyLimit = Math.floor(limit);
    }
    const tplFont = Number(req.body?.templateFontSize);
    if (Number.isFinite(tplFont) && tplFont >= 20 && tplFont <= 120) {
      store.settings.templateFontSize = Math.round(tplFont);
    }
    const tplGrain = Number(req.body?.templateGrain);
    if (Number.isFinite(tplGrain) && tplGrain >= 0 && tplGrain <= 1) {
      store.settings.templateGrain = Number(tplGrain.toFixed(2));
    }
    const tplGlitch = Number(req.body?.templateGlitch);
    if (Number.isFinite(tplGlitch) && tplGlitch >= 0 && tplGlitch <= 1) {
      store.settings.templateGlitch = Number(tplGlitch.toFixed(2));
    }
    const tplBg = Number(req.body?.templateBgDarkness);
    if (Number.isFinite(tplBg) && tplBg >= 0.3 && tplBg <= 0.9) {
      store.settings.templateBgDarkness = Number(tplBg.toFixed(2));
    }
    await saveStore(store);
    res.json({ok: true, settings: store.settings});
  });

  app.patch('/api/admin/users/:userId', requireAdmin, async (req, res) => {
    const store = await loadStore(true);
    const user = store.users[req.params.userId];
    if (!user) {
      res.status(404).json({error: 'Foydalanuvchi topilmadi.'});
      return;
    }
    if (typeof req.body?.unlimited === 'boolean') {
      user.unlimited = req.body.unlimited;
    }
    if (req.body?.resetDaily === true) {
      user.dailyCounts[getTodayKey()] = 0;
    }
    await saveStore(store);
    res.json({ok: true, user});
  });

  app.delete('/api/admin/users/:userId', requireAdmin, async (req, res) => {
    const store = await loadStore(true);
    if (!store.users[req.params.userId]) {
      res.status(404).json({error: 'Foydalanuvchi topilmadi.'});
      return;
    }
    delete store.users[req.params.userId];
    await saveStore(store);
    res.json({ok: true});
  });

  app.get('/api/admin/export', requireAdmin, async (_req, res) => {
    const store = await loadStore(true);
    const {adminCredential: _omit, ...safeSnapshot} = store;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="kodlyric_backup_${getTodayKey()}.json"`
    );
    res.send(JSON.stringify(safeSnapshot, null, 2));
  });

  app.post('/api/admin/webhook', requireAdmin, async (req, res) => {
    const requestedBase =
      typeof req.body?.baseUrl === 'string' ? normalizeHttpsUrl(req.body.baseUrl) : '';
    const baseUrl = requestedBase || getMiniAppUrl();

    if (!baseUrl) {
      res.status(400).json({
        error: 'HTTPS sayt manzilini kiriting (masalan: https://sizning-saytingiz.vercel.app).',
      });
      return;
    }

    const webhookUrl = `${baseUrl}/api/telegram/webhook`;
    const result = await configureTelegramWebhook(webhookUrl);
    if (!result.ok) {
      res.status(502).json({error: result.description || "Webhook o'rnatib bo'lmadi."});
      return;
    }
    res.json({ok: true, webhookUrl, description: result.description});
  });

  // Ensure unknown /api/* paths return clean JSON 404 rather than HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({error: 'API marshruti topilmadi.'});
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const message = err instanceof Error ? err.message : 'Server xatoligi.';
      if (!res.headersSent) {
        res.status(500).json({error: message});
      }
    }
  );
}
