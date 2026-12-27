import {
  getOrCreateUser,
  getQuotaSnapshot,
  getTodayKey,
  isTelegramAdminId,
  loadStore,
  pushEvent,
  saveStore,
} from './store.js';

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
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) return;

  const msg = update?.message;
  const chatId = msg?.chat?.id;
  if (!chatId) return;

  const text = (msg?.text || '').trim();
  const from = msg?.from;
  const telegramId = from?.id || chatId;
  const firstName = from?.first_name || 'Do\'stim';
  const miniAppUrl = getMiniAppUrl();
  const isAdmin = isTelegramAdminId(telegramId);

  const store = await loadStore();
  const user = getOrCreateUser(store, {
    id: `tg_${telegramId}`,
    kind: 'telegram',
    telegramId,
    name: firstName,
    username: from?.username,
  });

  const quota = getQuotaSnapshot(store, user, isAdmin);
  const keyboard = buildColoredMainKeyboard(miniAppUrl, isAdmin || user.unlimited);

  if (text.startsWith('/start')) {
    pushEvent(store, {
      type: 'bot_start',
      userId: user.id,
      userName: user.name,
      detail: 'Botga /start bosdi',
    });
    await saveStore(store);

    const limitLine = quota.unlimited
      ? '♾ Sizda <b>cheksiz (Admin)</b> tarif faol.'
      : `🎯 Kunlik limitingiz: <b>${quota.remaining} / ${quota.limit}</b> ta video qoldi.`;

    await sendTelegramMessage(
      botToken,
      chatId,
      `👋 Assalomu alaykum, <b>${escapeHtml(firstName)}</b>!\n\n` +
        `<b>KodLyric Studio</b> orqali audiodan avtomatik <b>JS kod</b>, <b>Visual Code</b> va <b>Terminal</b> uslublarida kinetik subtitrli videolar yasang.\n\n` +
        `${limitLine}\n\n` +
        `Quyidagi paneldan foydalaning 👇`,
      keyboard
    );
    return;
  }

  if (text === '🎬 Studiyani ochish' && !miniAppUrl) {
    await sendTelegramMessage(
      botToken,
      chatId,
      "⚠️ <b>TELEGRAM_MINI_APP_URL</b> hali sozlanmagan. Server sozlamalariga HTTPS sayt manzilini kiriting.",
      keyboard
    );
    return;
  }

  if (text === '📊 Kunlik limit') {
    await saveStore(store);
    const body = quota.unlimited
      ? `♾ <b>Cheksiz kirish (Admin)</b>\nBugun ishlatilgan: <b>${quota.used}</b> ta`
      : `📊 <b>Kunlik limit holati</b>\n\n` +
        `Bugun ishlatilgan: <b>${quota.used} / ${quota.limit}</b>\n` +
        `Qolgan imkoniyat: <b>${quota.remaining}</b> ta\n` +
        `Sana (Toshkent): <code>${getTodayKey()}</code>\n\n` +
        `Limit har kuni yarim tunda yangilanadi.`;
    await sendTelegramMessage(botToken, chatId, body, keyboard);
    return;
  }

  if (text === '🎥 Mening videolarim') {
    await saveStore(store);
    await sendTelegramMessage(
      botToken,
      chatId,
      `🎥 <b>Sizning faoliyatingiz</b>\n\n` +
        `• Transkripsiyalar: <b>${user.totalTranscriptions}</b>\n` +
        `• Tayyor eksportlar: <b>${user.totalExports}</b>\n` +
        `• Telegramga yuborilgan: <b>${user.totalTelegramSends}</b>`,
      miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) : keyboard
    );
    return;
  }

  if (text === '👤 Profil') {
    await saveStore(store);
    const roleLabel = quota.unlimited ? 'Admin (Cheksiz)' : `Oddiy foydalanuvchi (${quota.limit}/kun)`;
    await sendTelegramMessage(
      botToken,
      chatId,
      `👤 <b>Profil</b>\n\n` +
        `Ism: <b>${escapeHtml(user.name)}</b>\n` +
        `ID: <code>${telegramId}</code>\n` +
        `Holat: <b>${roleLabel}</b>`,
      keyboard
    );
    return;
  }

  if (text === '🎨 Uslublar') {
    await sendTelegramMessage(
      botToken,
      chatId,
      `🎨 <b>Mavjud video uslublari:</b>\n\n` +
        `• <b>JS kod</b> — dot-chained camelCase, <code>// izohlar</code> va <code>me</code> kursor nuri\n` +
        `• <b>Visual Code</b> — shaffof IDE oynasi va tablar\n` +
        `• <b>Terminal</b> — konsol uslubi va blok kursor\n\n` +
        `Video orqasiga rasm ham qo'shishingiz mumkin!`,
      miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) : keyboard
    );
    return;
  }

  if (text === '⚙️ Sozlamalar') {
    await sendTelegramMessage(
      botToken,
      chatId,
      `⚙️ <b>Sozlamalar</b>\n\n` +
        `Barcha mavzu, shrift, kursor yorlig'i, fon rasmi (blur/qoraytirish), Outro kartasi va video nisbati (<b>9:16</b>, <b>16:9</b>, <b>1:1</b>) Mini App ichida sozlanadi.`,
      miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) : keyboard
    );
    return;
  }

  if (text === 'ℹ️ Bot haqida') {
    await sendTelegramMessage(
      botToken,
      chatId,
      `ℹ️ <b>KodLyric Studio</b>\n\n` +
        `Groq Whisper yordamida audioni so'zma-so'z matnga o'girib, kinetik kod-subtitrli videolar yaratuvchi studiya.\n` +
        `Oddiy foydalanuvchilar uchun kunlik limit: <b>${store.settings.dailyLimit} ta</b>.`,
      keyboard
    );
    return;
  }

  if ((text === '📈 Statistika' || text === '/stats') && (isAdmin || user.unlimited)) {
    const totalUsers = Object.keys(store.users).length;
    const todayKey = getTodayKey();
    const todayActive = store.daily[todayKey]?.activeUsers?.length || 0;
    await sendTelegramMessage(
      botToken,
      chatId,
      `📈 <b>KodLyric Statistika</b>\n\n` +
        `• Jami foydalanuvchilar: <b>${totalUsers}</b>\n` +
        `• Bugun faol: <b>${todayActive}</b>\n` +
        `• Jami Whisper transkripsiya: <b>${store.totals.transcriptions}</b>\n` +
        `• Jami video eksport: <b>${store.totals.exports}</b>\n` +
        `• Telegramga yuborilgan: <b>${store.totals.telegramSends}</b>\n` +
        `• Limitga urilgan: <b>${store.totals.limitHits}</b>`,
      keyboard
    );
    return;
  }

  if ((text === '🛠 Admin panel' || text === '/admin') && (isAdmin || user.unlimited)) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `🛠 <b>Admin Panel</b>\n\n` +
        `To'liq statistika, foydalanuvchilar ro'yxati, kunlik limit sozlamasi va webhook boshqaruvi uchun studiyani ochib, yuqoridagi <b>Admin</b> bo'limiga kiring.`,
      miniAppUrl ? buildMiniAppInlineKeyboard(miniAppUrl) : keyboard
    );
    return;
  }

  // Fallback echo prompt with colored panel
  await sendTelegramMessage(
    botToken,
    chatId,
    `Video yasashni boshlash uchun <b>🎬 Studiyani ochish</b> tugmasini bosing.`,
    keyboard
  );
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
