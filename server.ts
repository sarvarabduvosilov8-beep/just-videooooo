import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB Groq Whisper limit
const MAX_VIDEO_TELEGRAM_BYTES = 48 * 1024 * 1024; // Safe under Telegram 50 MB Bot API limit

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
      cb(new Error('Qo\'llab-quvvatlanmaydigan fayl formati. MP3, WAV, M4A, OGG, FLAC, WebM yoki MP4 yuklang.'));
    }
  },
});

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

function sanitizeFilename(name: string): string {
  const base = path.basename(name || 'audio.mp3').replace(/[^\w.-]/g, '_');
  return base.slice(0, 120) || 'audio.mp3';
}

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

function verifyTelegramInitData(initData: string, botToken: string): {valid: boolean; userId?: number} {
  if (!initData || !botToken) return {valid: false};
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return {valid: false};
    params.delete('hash');

    const sortedPairs: string[] = [];
    Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([k, v]) => sortedPairs.push(`${k}=${v}`));
    const dataCheckString = sortedPairs.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const a = Buffer.from(expectedHash, 'hex');
    const b = Buffer.from(hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return {valid: false};
    }

    const authDate = Number(params.get('auth_date') || 0);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!authDate || nowSec - authDate > 86400 * 7) {
      return {valid: false};
    }

    const userRaw = params.get('user');
    if (!userRaw) return {valid: false};
    const userObj = JSON.parse(userRaw) as {id?: number};
    if (typeof userObj.id !== 'number') return {valid: false};
    return {valid: true, userId: userObj.id};
  } catch {
    return {valid: false};
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({limit: '2mb'}));

  app.get('/api/status', (_req, res) => {
    const hasGroqKey = Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 0);
    const hasTelegramToken = Boolean(
      process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN.trim().length > 0
    );
    res.json({
      groqConfigured: hasGroqKey,
      telegramConfigured: hasTelegramToken,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      model: 'whisper-large-v3-turbo',
    });
  });

  app.post('/api/telegram/send-video', (req, res) => {
    videoUpload.single('video')(req, res, async (uploadErr: unknown) => {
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

      const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      if (!botToken) {
        res.status(503).json({
          code: 'TELEGRAM_TOKEN_MISSING',
          error:
            "Serverda TELEGRAM_BOT_TOKEN sozlanmagan. Uni Settings → Secrets bo'limiga qo'shing.",
        });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({error: 'Video fayl topilmadi.'});
        return;
      }

      const initData = typeof req.body?.initData === 'string' ? req.body.initData.trim() : '';
      const verified = verifyTelegramInitData(initData, botToken);
      if (!verified.valid || !verified.userId) {
        res.status(401).json({
          error:
            "Telegram sessiyasi tasdiqlanmadi. Ilovani Telegram bot ichidagi Mini App orqali ochib yuboring.",
        });
        return;
      }

      const caption =
        typeof req.body?.caption === 'string'
          ? req.body.caption.trim().slice(0, 900)
          : '🎬 KodLyric Studio orqali tayyorlandi';

      try {
        const tgForm = new FormData();
        const safeName = sanitizeFilename(file.originalname || 'kodlyric_video.mp4');
        const mimeType = file.mimetype && file.mimetype.startsWith('video/') ? file.mimetype : 'video/mp4';
        const uint8 = new Uint8Array(file.buffer);
        const blob = new Blob([uint8], {type: mimeType});

        tgForm.append('chat_id', String(verified.userId));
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

        res.json({ok: true, chatId: verified.userId});
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Telegram bilan ulanishda xatolik.';
        res.status(500).json({error: msg});
      }
    });
  });

  app.post('/api/telegram/webhook', async (req, res) => {
    const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (webhookSecret) {
      const provided = req.header('x-telegram-bot-api-secret-token') || '';
      if (provided !== webhookSecret) {
        res.status(401).json({ok: false});
        return;
      }
    }

    if (!botToken) {
      res.json({ok: true});
      return;
    }

    const update = req.body as {
      message?: {chat?: {id?: number}; text?: string; from?: {first_name?: string}};
    };
    const chatId = update?.message?.chat?.id;
    const text = (update?.message?.text || '').trim();
    const miniAppUrl = (process.env.TELEGRAM_MINI_APP_URL || process.env.APP_URL || '').trim();

    if (chatId && text.startsWith('/start') && miniAppUrl.startsWith('https://')) {
      try {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            chat_id: chatId,
            text:
              "👋 Xush kelibsiz! KodLyric Studio Mini App orqali audiodan avtomatik JS kod, Visual Code va Terminal uslubida subtitrli videolar yasang. Tayyor video to'g'ridan-to'g'ri shu chatga yuboriladi!",
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: '🎬 Studiyani ochish',
                    web_app: {url: miniAppUrl},
                  },
                ],
              ],
            },
          }),
        });
      } catch {
        // ignore webhook send errors gracefully
      }
    }

    res.json({ok: true});
  });

  app.post('/api/transcribe', (req, res) => {
    upload.single('file')(req, res, async (uploadErr: unknown) => {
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

      const apiKey = (process.env.GROQ_API_KEY || '').trim();
      if (!apiKey) {
        res.status(503).json({
          code: 'GROQ_KEY_MISSING',
          error:
            'Serverda GROQ_API_KEY sozlanmagan. Uni Settings → Secrets bo\'limiga qo\'shing yoki demo/qo\'lda tahrirlash rejimidan foydalaning.',
        });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({error: 'Audio yoki video fayl tanlanmadi.'});
        return;
      }

      try {
        const formData = new FormData();
        const safeName = sanitizeFilename(file.originalname);
        const mimeType = file.mimetype && file.mimetype !== 'application/octet-stream' ? file.mimetype : 'audio/mpeg';
        const uint8 = new Uint8Array(file.buffer);
        const blob = new Blob([uint8], {type: mimeType});

        formData.append('file', blob, safeName);
        formData.append('model', 'whisper-large-v3-turbo');
        formData.append('response_format', 'verbose_json');
        formData.append('timestamp_granularities[]', 'word');
        formData.append('timestamp_granularities[]', 'segment');

        const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim().toLowerCase() : '';
        if (requestedLang && requestedLang !== 'auto' && ALLOWED_LANGUAGES.has(requestedLang)) {
          formData.append('language', requestedLang);
        }

        const promptHint = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 220) : '';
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
              error: 'Groq so\'rovlar limiti vaqtincha tugadi. Bir necha soniyadan so\'ng qayta urinib ko\'ring.',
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

        res.json({
          text: String(data.text || '').trim(),
          language: String(data.language || requestedLang || 'auto'),
          duration: Number(duration.toFixed(3)),
          words,
          segments,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Noma\'lum server xatoligi.';
        res.status(500).json({error: `Transkripsiya jarayonida xatolik: ${message}`});
      }
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KodLyric Studio server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
