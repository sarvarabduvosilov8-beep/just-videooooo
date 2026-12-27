import {
  getOrCreateUser,
  getQuotaSnapshot,
  getTodayKey,
  isTelegramAdminId,
  loadStore,
  pushEvent,
  recordBotLatency,
  saveStore,
} from './store.ts';

export interface StyledKeyboardButton {
  text: string;
  style?: 'primary' | 'success' | 'danger';
  web_app?: {url: string};
}

export function normalizeHttpsUrl(raw?: string): string {
  const clean = (raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (clean.startsWith('https://')) {
    try {
      const parsed = new URL(clean);
      return parsed.protocol === 'https:' ? clean : '';
    } catch {
      return '';
    }
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(clean)) {
    const withProto = `https://${clean}`;
    try {
      const parsed = new URL(withProto);
      return parsed.protocol === 'https:' ? withProto : '';
    } catch {
      return '';
    }
  }
  return '';
}

export function getMiniAppUrl(): string {
  const candidates = [
    process.env.TELEGRAM_MINI_APP_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
  ];
  for (const c of candidates) {
    const normalized = normalizeHttpsUrl(c);
    if (normalized) return normalized;
  }
  return '';
}

/**
 * Builds the exact blue/green colored Telegram reply keyboard inspired by the user's screenshot:
 * - "primary" => vibrant Telegram blue
 * - "success" => vibrant emerald green
 */
export function buildColoredMainKeyboard(miniAppUrl: string, isAdmin: boolean) {
  const openStudioBtn: StyledKeyboardButton = miniAppUrl
    ? {text: '🎬 Studiyani ochish', style: 'primary', web_app: {url: miniAppUrl}}
    : {text: '🎬 Studiyani ochish', style: 'primary'};

  const rows: StyledKeyboardButton[][] = [
    [openStudioBtn],
    [
      {text: '🎥 Mening videolarim', style: 'success'},
      {text: '📊 Kunlik limit', style: 'primary'},
    ],
    [
      {text: '👤 Profil', style: 'primary'},
      {text: '🎨 Uslublar', style: 'success'},
    ],
    [
      {text: '⚙️ Sozlamalar', style: 'primary'},
      {text: 'ℹ️ Bot haqida', style: 'primary'},
    ],
  ];

  if (isAdmin) {
    rows.push([
      {text: '📈 Statistika', style: 'success'},
      {text: '🛠 Admin panel', style: 'primary'},
    ]);
  }

  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true,
  };
}

export function buildMiniAppInlineKeyboard(miniAppUrl: string) {
  if (!miniAppUrl) return undefined;
  return {
    inline_keyboard: [
      [
        {
          text: '🎬 Studiyani ochish (Mini App)',
          web_app: {url: miniAppUrl},
          style: 'primary',
        },
      ],
    ],
  };
}

async function sendTelegramMessage(
  botToken: string,
  chatId: number,
  text: string,
  replyMarkup?: Record<string, unknown>
): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      }),
    });
  } catch (err) {
    console.warn('Telegram sendMessage failed:', err instanceof Error ? err.message : err);
  }
}

export async function handleTelegramWebhookUpdate(update: {
  message?: {
    chat?: {id?: number};
    text?: string;
    from?: {id?: number; first_name?: string; username?: string};
  };
}): Promise<void> {
  const startedAt = performance.now();
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) return;

  const msg = update?.message;
  const chatId = msg?.chat?.id;
  if (!chatId) return;

  const text = (msg?.text || '').trim();
  const from = msg?.from;
  const telegramId = from?.id || chatId;
  const firstName = from?.first_name || "Do'stim";
  const miniAppUrl = getMiniAppUrl();
  const isAdmin = isTelegramAdminId(telegramId);

  // Instant RAM-cached read (sub-millisecond when warm)
  const store = await loadStore(false);
  const user = getOrCreateUser(store, {
    id: `tg_${telegramId}`,
    kind: 'telegram',
    telegramId,
    name: firstName,
    username: from?.username,
  });

  const quota = getQuotaSnapshot(store, user, isAdmin);
  const keyboard = buildColoredMainKeyboard(miniAppUrl, isAdmin || user.unlimited);

  let replyText = `Video yasashni boshlash uchun <b>🎬 Studiyani ochish</b> tugmasini bosing.`;
  let replyMarkup: Record<string, unknown> = keyboard;
  let shouldPersist = false;

  if (text.startsWith('/start')) {
    pushEvent(store, {
      type: 'bot_start',
      userId: user.id,
      userName: user.name,
      detail: 'Botga /start bosdi',
    });
    shouldPersist = true;

    const limitLine = quota.unlimited
      ? '♾ Sizda <b>cheksiz (Admin)</b> tarif faol.'
      : `🎯 Kunlik limitingiz: <b>${quota.remaining} / ${quota.limit}</b> ta video qoldi.`;

    replyText =
      `👋 Assalomu alaykum, <b>${escapeHtml(firstName)}</b>!\n\n` +
      `<b>KodLyric Studio</b> orqali audiodan avtomatik <b>JS kod</b>, <b>Visual Code</b> va <b>Terminal</b> uslublarida kinetik subtitrli videolar yasang.\n\n` +
      `${limitLine}\n\n` +
      `Quyidagi paneldan foydalaning 👇`;
  } else if (text === '🎬 Studiyani ochish' && !miniAppUrl) {
    replyText =
      '⚠️ <b>TELEGRAM_MINI_APP_URL</b> hali sozlanmagan. Server sozlamalariga HTTPS sayt manzilini kiriting.';
  } else if (text === '📊 Kunlik limit') {
    replyText = quota.unlimited
      ? `♾ <b>Cheksiz kirish (Admin)</b>\nBugun ishlatilgan: <b>${quota.used}</b> ta`
      : `📊 <b>Kunlik limit holati</b>\n\n` +
        `Bugun ishlatilgan: <b>${quota.used} / ${quota.limit}</b>\n` +
        `Qolgan imkoniyat: <b>${quota.remaining}</b> ta\n` +
        `Sana (Toshkent): <code>${getTodayKey()}</code>\n\n` +
        `Limit har kuni yarim tunda yangilanadi.`;
  } else if (text === '🎥 Mening videolarim') {
    replyText =
      `🎥 <b>Sizning faoliyatingiz</b>\n\n` +
      `• Transkripsiyalar: <b>${user.totalTranscriptions}</b>\n` +
      `• Tayyor eksportlar: <b>${user.totalExports}</b>\n` +
      `• Telegramga yuborilgan: <b>${user.totalTelegramSends}</b>`;
    replyMarkup = miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) || keyboard : keyboard;
  } else if (text === '👤 Profil') {
    const roleLabel = quota.unlimited ? 'Admin (Cheksiz)' : `Oddiy foydalanuvchi (${quota.limit}/kun)`;
    replyText =
      `👤 <b>Profil</b>\n\n` +
      `Ism: <b>${escapeHtml(user.name)}</b>\n` +
      `ID: <code>${telegramId}</code>\n` +
      `Holat: <b>${roleLabel}</b>`;
  } else if (text === '🎨 Uslublar') {
    replyText =
      `🎨 <b>Mavjud video uslublari:</b>\n\n` +
      `• <b>JS kod</b> — dot-chained camelCase, <code>// izohlar</code> va <code>me</code> kursor nuri\n` +
      `• <b>Visual Code</b> — shaffof IDE oynasi va tablar\n` +
      `• <b>Terminal</b> — konsol uslubi va blok kursor\n\n` +
      `720p / 1080p / 2K va 30 / 60 / 120 fps eksport mavjud!`;
    replyMarkup = miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) || keyboard : keyboard;
  } else if (text === '⚙️ Sozlamalar') {
    replyText =
      `⚙️ <b>Sozlamalar</b>\n\n` +
      `Mavzu, shrift, kursor yorlig'i, fon rasmi (blur/qoraytirish), Outro kartasi, video nisbati (<b>9:16</b>, <b>16:9</b>, <b>1:1</b>) va sifat (<b>720p/1080p/2K · 30/60/120fps</b>) Mini App ichida sozlanadi.`;
    replyMarkup = miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) || keyboard : keyboard;
  } else if (text === 'ℹ️ Bot haqida') {
    replyText =
      `ℹ️ <b>KodLyric Studio</b>\n\n` +
      `Groq Whisper yordamida audioni so'zma-so'z matnga o'girib, kinetik kod-subtitrli videolar yaratuvchi studiya.\n` +
      `Oddiy foydalanuvchilar uchun kunlik limit: <b>${store.settings.dailyLimit} ta</b>.`;
  } else if ((text === '📈 Statistika' || text === '/stats') && (isAdmin || user.unlimited)) {
    const totalUsers = Object.keys(store.users).length;
    const todayKey = getTodayKey();
    const todayActive = store.daily[todayKey]?.activeUsers?.length || 0;
    replyText =
      `📈 <b>KodLyric Statistika</b>\n\n` +
      `• Jami foydalanuvchilar: <b>${totalUsers}</b>\n` +
      `• Bugun faol: <b>${todayActive}</b>\n` +
      `• Jami Whisper transkripsiya: <b>${store.totals.transcriptions}</b>\n` +
      `• Jami video eksport: <b>${store.totals.exports}</b>\n` +
      `• Telegramga yuborilgan: <b>${store.totals.telegramSends}</b>\n` +
      `• Limitga urilgan: <b>${store.totals.limitHits}</b>`;
  } else if ((text === '🛠 Admin panel' || text === '/admin') && (isAdmin || user.unlimited)) {
    replyText =
      `🛠 <b>Admin Panel</b>\n\n` +
      `To'liq statistika, foydalanuvchilar ro'yxati, kunlik limit sozlamasi va webhook boshqaruvi uchun studiyani ochib, yuqoridagi <b>Admin</b> bo'limiga kiring.`;
    replyMarkup = miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) || keyboard : keyboard;
  }

  // Send Telegram reply FIRST before any blocking Blob write so the user sees it in <0.5s!
  await sendTelegramMessage(botToken, chatId, replyText, replyMarkup);

  const elapsedMs = performance.now() - startedAt;
  recordBotLatency(store, elapsedMs);

  // Persist to Blob only when state changed (new /start or first user visit)
  if (shouldPersist) {
    await saveStore(store);
  }
}

export async function configureTelegramWebhook(
  webhookUrl: string
): Promise<{ok: boolean; description?: string}> {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return {ok: false, description: 'TELEGRAM_BOT_TOKEN sozlanmagan.'};
  }
  const cleanUrl = (webhookUrl || '').trim();
  if (!cleanUrl.startsWith('https://')) {
    return {
      ok: false,
      description: 'Webhook manzili https:// bilan boshlanishi shart.',
    };
  }
  const secretToken = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const payload: Record<string, unknown> = {
    url: cleanUrl,
    allowed_updates: ['message'],
  };
  if (secretToken) {
    payload.secret_token = secretToken;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    });
    const raw = await res.text();
    let data: {ok?: boolean; description?: string} = {};
    try {
      data = JSON.parse(raw) as {ok?: boolean; description?: string};
    } catch {
      return {ok: false, description: `Telegram noto'g'ri javob qaytardi (HTTP ${res.status}).`};
    }
    return {ok: Boolean(data.ok), description: data.description};
  } catch (err: unknown) {
    return {
      ok: false,
      description: err instanceof Error ? err.message : 'Telegram bilan ulanishda xatolik.',
    };
  }
}

export async function fetchTelegramWebhookInfo(): Promise<{
  url: string;
  pendingUpdateCount: number;
  lastErrorMessage?: string;
} | null> {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`);
    const raw = await res.text();
    const data = JSON.parse(raw) as {
      ok?: boolean;
      result?: {url?: string; pending_update_count?: number; last_error_message?: string};
    };
    if (!data.ok || !data.result) return null;
    return {
      url: data.result.url || '',
      pendingUpdateCount: data.result.pending_update_count || 0,
      lastErrorMessage: data.result.last_error_message,
    };
  } catch {
    return null;
  }
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
