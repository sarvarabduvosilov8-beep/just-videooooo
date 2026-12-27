import {get, list, put} from '@vercel/blob';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const BLOB_STATE_PATH = 'kodlyric-state/store.json';
const LOCAL_STORE_PATH = path.resolve(process.cwd(), 'data', 'kodlyric_store.json');
const TMP_STORE_PATH = '/tmp/kodlyric_store.json';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export interface StoredUser {
  id: string; // e.g. "tg_123456" or "web_abc..."
  kind: 'telegram' | 'web';
  telegramId?: number;
  name: string;
  username?: string;
  unlimited: boolean;
  totalTranscriptions: number;
  totalExports: number;
  totalTelegramSends: number;
  dailyCounts: Record<string, number>; // "YYYY-MM-DD" -> count
  firstSeenAt: number;
  lastSeenAt: number;
}

export interface StoredEvent {
  id: string;
  type: 'transcribe' | 'export' | 'telegram_send' | 'limit_hit' | 'bot_start';
  userId: string;
  userName: string;
  detail?: string;
  theme?: string;
  aspectRatio?: string;
  at: number;
}

export interface AdminCredential {
  salt: string;
  hash: string;
  claimedAt: number;
}

export interface AppSettings {
  dailyLimit: number;
  templateFontSize: number;
  templateGrain: number;
  templateGlitch: number;
  templateBgDarkness: number;
}

export interface AppStore {
  version: number;
  settings: AppSettings;
  adminCredential: AdminCredential | null;
  users: Record<string, StoredUser>;
  events: StoredEvent[];
  totals: {
    transcriptions: number;
    exports: number;
    telegramSends: number;
    limitHits: number;
    themes: Record<string, number>;
    aspectRatios: Record<string, number>;
  };
  daily: Record<
    string,
    {
      transcriptions: number;
      exports: number;
      telegramSends: number;
      limitHits: number;
      activeUsers: string[];
    }
  >;
  metrics?: {
    botLatenciesMs: number[];
    botReplies: number;
  };
}

function createDefaultStore(): AppStore {
  return {
    version: 1,
    settings: {
      dailyLimit: 5,
      templateFontSize: 44,
      templateGrain: 0.2,
      templateGlitch: 0.55,
      templateBgDarkness: 0.6,
    },
    adminCredential: null,
    users: {},
    events: [],
    totals: {
      transcriptions: 0,
      exports: 0,
      telegramSends: 0,
      limitHits: 0,
      themes: {'js-code': 0, 'visual-code': 0, terminal: 0},
      aspectRatios: {'9:16': 0, '16:9': 0, '1:1': 0},
    },
    daily: {},
    metrics: {
      botLatenciesMs: [],
      botReplies: 0,
    },
  };
}

export function getTodayKey(now = new Date()): string {
  // Tashkent UTC+5 so daily limits reset cleanly at midnight Uzbekistan time
  const shifted = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function getLast7DayKeys(): string[] {
  const keys: string[] = [];
  const now = Date.now();
  for (let i = 6; i >= 0; i -= 1) {
    keys.push(getTodayKey(new Date(now - i * 86400 * 1000)));
  }
  return keys;
}

export function isBlobEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN && process.env.BLOB_READ_WRITE_TOKEN.trim().length > 0);
}

export type BlobAccess = 'public' | 'private';

let blobAccessCache: BlobAccess | null = null;

export function getBlobAccessFromUrl(url: string): BlobAccess | null {
  try {
    const host = new URL(url).hostname;
    if (host.endsWith('.public.blob.vercel-storage.com')) return 'public';
    if (host.endsWith('.private.blob.vercel-storage.com')) return 'private';
  } catch {
    // ignore invalid urls
  }
  return null;
}

/**
 * Detects whether the connected Blob store is public or private.
 * Vercel Blob rejects uploads whose access does not match the store configuration.
 */
export async function resolveBlobAccess(): Promise<BlobAccess> {
  if (blobAccessCache) return blobAccessCache;
  if (!isBlobEnabled()) return 'private';
  try {
    const {blobs} = await list({limit: 1});
    const inferred = blobs[0]?.url ? getBlobAccessFromUrl(blobs[0].url) : null;
    if (inferred) {
      blobAccessCache = inferred;
      return inferred;
    }
    // Store is empty: probe with a tiny write to see which access mode it accepts
    for (const access of ['private', 'public'] as BlobAccess[]) {
      try {
        await put('kodlyric-state/access-probe.txt', `access=${access}\n`, {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
        });
        blobAccessCache = access;
        return access;
      } catch {
        // try the other access mode
      }
    }
  } catch {
    // ignore detection errors and fall back to the modern default
  }
  return 'private';
}

async function readBlobText(url: string): Promise<string> {
  const access = getBlobAccessFromUrl(url);
  if (access === 'private') {
    const result = await get(url, {access: 'private', useCache: false});
    if (!result || result.statusCode !== 200 || !result.stream) {
      throw new Error('Blob topilmadi.');
    }
    return await new Response(result.stream).text();
  }
  const res = await fetch(`${url}?t=${Date.now()}`, {cache: 'no-store'});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

export function getStorageBackend(): 'vercel-blob' | 'local-file' {
  return isBlobEnabled() ? 'vercel-blob' : 'local-file';
}

let memoryCache: {store: AppStore; loadedAt: number} | null = null;
// 30s RAM cache keeps Telegram bot replies under 500ms by skipping repeat Blob reads
const CACHE_TTL_MS = 30_000;

function readLocalFile(): AppStore {
  for (const filePath of [LOCAL_STORE_PATH, TMP_STORE_PATH]) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<AppStore>;
        return {...createDefaultStore(), ...parsed};
      }
    } catch {
      // try next path
    }
  }
  return createDefaultStore();
}

function writeLocalFile(store: AppStore): void {
  const payload = JSON.stringify(store, null, 2);
  try {
    const dir = path.dirname(LOCAL_STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(LOCAL_STORE_PATH, payload, 'utf8');
    return;
  } catch {
    // Vercel / read-only FS fallback
  }
  try {
    fs.writeFileSync(TMP_STORE_PATH, payload, 'utf8');
  } catch {
    // ignore
  }
}

export async function loadStore(forceRefresh = false): Promise<AppStore> {
  if (!forceRefresh && memoryCache && Date.now() - memoryCache.loadedAt < CACHE_TTL_MS) {
    return memoryCache.store;
  }

  let loaded: AppStore | null = null;

  if (isBlobEnabled()) {
    try {
      const {blobs} = await list({prefix: BLOB_STATE_PATH, limit: 5});
      const match = blobs.find((b) => b.pathname === BLOB_STATE_PATH) || blobs[0];
      if (match?.url) {
        const access = getBlobAccessFromUrl(match.url);
        if (access) blobAccessCache = access;
        const parsed = JSON.parse(await readBlobText(match.url)) as Partial<AppStore>;
        loaded = {...createDefaultStore(), ...parsed};
      }
    } catch (err) {
      console.warn('Vercel Blob read warning:', err instanceof Error ? err.message : err);
    }
  }

  if (!loaded) {
    loaded = readLocalFile();
  }

  // Ensure nested objects always exist
  const base = createDefaultStore();
  loaded.settings = {...base.settings, ...(loaded.settings || {})};
  loaded.totals = {
    ...base.totals,
    ...(loaded.totals || {}),
    themes: {...base.totals.themes, ...(loaded.totals?.themes || {})},
    aspectRatios: {...base.totals.aspectRatios, ...(loaded.totals?.aspectRatios || {})},
  };
  loaded.users = loaded.users || {};
  loaded.events = Array.isArray(loaded.events) ? loaded.events : [];
  loaded.daily = loaded.daily || {};
  loaded.metrics = {
    botLatenciesMs: Array.isArray(loaded.metrics?.botLatenciesMs)
      ? loaded.metrics.botLatenciesMs.slice(-20)
      : [],
    botReplies: Number(loaded.metrics?.botReplies || 0),
  };

  memoryCache = {store: loaded, loadedAt: Date.now()};
  return loaded;
}

export async function saveStore(store: AppStore): Promise<void> {
  // Keep event log bounded
  if (store.events.length > 200) {
    store.events = store.events.slice(-200);
  }
  // Keep last 45 daily buckets
  const dayKeys = Object.keys(store.daily).sort();
  if (dayKeys.length > 45) {
    for (const oldKey of dayKeys.slice(0, dayKeys.length - 45)) {
      delete store.daily[oldKey];
    }
  }

  memoryCache = {store, loadedAt: Date.now()};
  writeLocalFile(store);

  if (isBlobEnabled()) {
    try {
      const access = await resolveBlobAccess();
      await put(BLOB_STATE_PATH, JSON.stringify(store), {
        access,
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: true,
      });
    } catch (err) {
      console.warn('Vercel Blob write warning:', err instanceof Error ? err.message : err);
    }
  }
}

export function isTelegramAdminId(telegramId?: number): boolean {
  if (!telegramId) return false;
  const raw = (process.env.TELEGRAM_ADMIN_ID || '').trim();
  if (!raw) return false;
  const allowed = raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return allowed.includes(telegramId);
}

export function getOrCreateUser(
  store: AppStore,
  info: {
    id: string;
    kind: 'telegram' | 'web';
    telegramId?: number;
    name: string;
    username?: string;
  }
): StoredUser {
  const now = Date.now();
  const existing = store.users[info.id];
  if (existing) {
    existing.name = info.name || existing.name;
    if (info.username) existing.username = info.username;
    if (info.telegramId && isTelegramAdminId(info.telegramId)) {
      existing.unlimited = true;
    }
    existing.lastSeenAt = now;
    return existing;
  }

  const created: StoredUser = {
    id: info.id,
    kind: info.kind,
    telegramId: info.telegramId,
    name: info.name || (info.kind === 'telegram' ? 'Telegram foydalanuvchi' : 'Brauzer foydalanuvchi'),
    username: info.username,
    unlimited: Boolean(info.telegramId && isTelegramAdminId(info.telegramId)),
    totalTranscriptions: 0,
    totalExports: 0,
    totalTelegramSends: 0,
    dailyCounts: {},
    firstSeenAt: now,
    lastSeenAt: now,
  };
  store.users[info.id] = created;
  return created;
}

export function ensureDailyBucket(store: AppStore, dayKey = getTodayKey()) {
  if (!store.daily[dayKey]) {
    store.daily[dayKey] = {
      transcriptions: 0,
      exports: 0,
      telegramSends: 0,
      limitHits: 0,
      activeUsers: [],
    };
  }
  return store.daily[dayKey];
}

export function pushEvent(
  store: AppStore,
  evt: Omit<StoredEvent, 'id' | 'at'>
): void {
  store.events.push({
    ...evt,
    id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
  });
}

export function recordBotLatency(store: AppStore, elapsedMs: number): void {
  if (!store.metrics) {
    store.metrics = {botLatenciesMs: [], botReplies: 0};
  }
  const safeMs = Math.max(1, Math.round(elapsedMs));
  store.metrics.botLatenciesMs.push(safeMs);
  if (store.metrics.botLatenciesMs.length > 20) {
    store.metrics.botLatenciesMs = store.metrics.botLatenciesMs.slice(-20);
  }
  store.metrics.botReplies += 1;
}

export function getBotLatencySummary(store: AppStore): {
  avgBotMs: number | null;
  lastBotMs: number | null;
  botReplies: number;
} {
  const arr = store.metrics?.botLatenciesMs || [];
  if (arr.length === 0) {
    return {avgBotMs: null, lastBotMs: null, botReplies: store.metrics?.botReplies || 0};
  }
  const sum = arr.reduce((acc, v) => acc + v, 0);
  return {
    avgBotMs: Math.round(sum / arr.length),
    lastBotMs: arr[arr.length - 1],
    botReplies: store.metrics?.botReplies || arr.length,
  };
}

export function getQuotaSnapshot(store: AppStore, user: StoredUser, isAdminBypass = false) {
  const today = getTodayKey();
  const used = Number(user.dailyCounts[today] || 0);
  const limit = Math.max(1, Number(store.settings.dailyLimit || 5));
  const unlimited = Boolean(isAdminBypass || user.unlimited || isTelegramAdminId(user.telegramId));
  return {
    today,
    used,
    limit,
    remaining: unlimited ? null : Math.max(0, limit - used),
    unlimited,
  };
}

export function hashPassword(password: string, existingSalt?: string): {salt: string; hash: string} {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return {salt, hash};
}

export function verifyPasswordScrypt(password: string, salt: string, expectedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

function getSigningSecret(): string {
  const env = (process.env.SESSION_SECRET || '').trim();
  if (env) return env;
  const adminPw = getEnvAdminPassword();
  if (adminPw) {
    return crypto.createHash('sha256').update(`kodlyric_session_${adminPw}`).digest('hex');
  }
  const tg = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (tg) {
    return crypto.createHash('sha256').update(`kodlyric_session_${tg}`).digest('hex');
  }
  return EPHEMERAL_SESSION_SECRET;
}

export function issueAdminToken(subject: string): string {
  const payload = Buffer.from(
    JSON.stringify({sub: subject, role: 'admin', exp: Date.now() + 24 * 60 * 60 * 1000})
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminToken(authHeader: string | undefined): {valid: boolean; sub?: string} {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return {valid: false};
  const token = authHeader.slice(7).trim();
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return {valid: false};

  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return {valid: false};

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      role?: string;
      exp?: number;
    };
    if (data.role !== 'admin' || !data.exp || Date.now() > data.exp) return {valid: false};
    return {valid: true, sub: data.sub};
  } catch {
    return {valid: false};
  }
}

export function verifyTelegramInitData(
  initData: string,
  botToken: string
): {valid: boolean; user?: {id: number; first_name: string; username?: string}} {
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
    const userObj = JSON.parse(userRaw) as {id?: number; first_name?: string; username?: string};
    if (typeof userObj.id !== 'number') return {valid: false};
    return {
      valid: true,
      user: {
        id: userObj.id,
        first_name: userObj.first_name || 'Telegram',
        username: userObj.username,
      },
    };
  } catch {
    return {valid: false};
  }
}
