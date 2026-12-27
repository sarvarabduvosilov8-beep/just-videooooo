import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Database,
  Download,
  Infinity as InfinityIcon,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type {AdminEventRow, AdminStatsPayload} from '../types';
import {readJsonSafe} from '../utils/safeFetch';

interface AdminPanelModalProps {
  open: boolean;
  adminToken: string | null;
  telegramInitData: string;
  onAuthenticated: (token: string) => void;
  onLogout: () => void;
  onSettingsChanged: () => void;
  onClose: () => void;
}

const EVENT_LABELS: Record<AdminEventRow['type'], string> = {
  transcribe: 'Whisper transkripsiya',
  export: 'Video eksport',
  telegram_send: 'Telegramga yuborildi',
  limit_hit: 'Limitga urildi',
  bot_start: 'Bot /start',
};

const EVENT_DOT_COLORS: Record<AdminEventRow['type'], string> = {
  transcribe: 'bg-[#3A95F5]',
  export: 'bg-[#FF5A6D]',
  telegram_send: 'bg-emerald-400',
  limit_hit: 'bg-amber-400',
  bot_start: 'bg-sky-300',
};

const LIMIT_PRESETS = [3, 5, 10, 25, 100];

export function AdminPanelModal({
  open,
  adminToken,
  telegramInitData,
  onAuthenticated,
  onLogout,
  onSettingsChanged,
  onClose,
}: AdminPanelModalProps) {
  const [requiresSetup, setRequiresSetup] = useState<boolean | null>(null);
  const [tgAdminAvailable, setTgAdminAvailable] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<'stats' | 'users' | 'bot' | 'events'>('stats');
  const [stats, setStats] = useState<AdminStatsPayload | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'telegram' | 'web' | 'unlimited' | 'limited'>('all');
  const [eventFilter, setEventFilter] = useState<'all' | AdminEventRow['type']>('all');

  const [limitInput, setLimitInput] = useState('5');
  const [tplFontInput, setTplFontInput] = useState('44');
  const [tplGrainInput, setTplGrainInput] = useState('0.2');
  const [tplGlitchInput, setTplGlitchInput] = useState('0.55');
  const [tplBgInput, setTplBgInput] = useState('0.6');
  const [webhookBaseUrl, setWebhookBaseUrl] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadStats = useCallback(
    async (token: string) => {
      setStatsLoading(true);
      setStatsError(null);
      try {
        const res = await fetch('/api/admin/stats', {
          headers: {Authorization: `Bearer ${token}`},
        });
        const parsed = await readJsonSafe<AdminStatsPayload & {error?: string}>(res);
        if (res.status === 401) {
          onLogout();
          return;
        }
        if (!parsed.ok || !parsed.data) {
          throw new Error(parsed.error || 'Statistika yuklanmadi.');
        }
        const data = parsed.data;
        setStats(data);
        setLimitInput(String(data.settings.dailyLimit));
        if (typeof data.settings.templateFontSize === 'number') {
          setTplFontInput(String(data.settings.templateFontSize));
        }
        if (typeof data.settings.templateGrain === 'number') {
          setTplGrainInput(String(data.settings.templateGrain));
        }
        if (typeof data.settings.templateGlitch === 'number') {
          setTplGlitchInput(String(data.settings.templateGlitch));
        }
        if (typeof data.settings.templateBgDarkness === 'number') {
          setTplBgInput(String(data.settings.templateBgDarkness));
        }
        if (!webhookBaseUrl) {
          setWebhookBaseUrl(data.miniAppUrl || window.location.origin);
        }
      } catch (err: unknown) {
        setStatsError(err instanceof Error ? err.message : 'Xatolik yuz berdi.');
      } finally {
        setStatsLoading(false);
      }
    },
    [onLogout, webhookBaseUrl]
  );

  useEffect(() => {
    if (!open) return;
    setAuthError(null);
    setActionMsg(null);
    if (adminToken) {
      loadStats(adminToken);
      return;
    }

    fetch('/api/admin/state')
      .then((r) => readJsonSafe<{requiresSetup?: boolean; telegramAdminConfigured?: boolean}>(r))
      .then((parsed) => {
        if (!parsed.ok || !parsed.data) {
          setRequiresSetup(false);
          if (parsed.error) setAuthError(parsed.error);
          return;
        }
        setRequiresSetup(Boolean(parsed.data.requiresSetup));
        setTgAdminAvailable(Boolean(parsed.data.telegramAdminConfigured));
      })
      .catch(() => setRequiresSetup(false));
  }, [open, adminToken, loadStats]);

  const filteredUsers = useMemo(() => {
    if (!stats) return [];
    const q = userSearch.trim().toLowerCase();
    const limit = stats.settings.dailyLimit;
    return stats.users.filter((u) => {
      if (userFilter === 'telegram' && u.kind !== 'telegram') return false;
      if (userFilter === 'web' && u.kind !== 'web') return false;
      if (userFilter === 'unlimited' && !u.unlimited) return false;
      if (userFilter === 'limited' && (u.unlimited || u.usedToday < limit)) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q)
      );
    });
  }, [stats, userSearch, userFilter]);

  const filteredEvents = useMemo(() => {
    if (!stats) return [];
    if (eventFilter === 'all') return stats.events;
    return stats.events.filter((ev) => ev.type === eventFilter);
  }, [stats, eventFilter]);

  if (!open) return null;

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (password.length < 6) {
      setAuthError("Parol kamida 6 ta belgidan iborat bo'lsin.");
      return;
    }
    if (password !== confirmPw) {
      setAuthError('Parollar bir xil emas.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({password}),
      });
      const parsed = await readJsonSafe<{token?: string; error?: string}>(res);
      if (!parsed.ok || !parsed.data?.token) {
        throw new Error(parsed.error || 'Sozlashda xatolik.');
      }
      setPassword('');
      setConfirmPw('');
      onAuthenticated(parsed.data.token);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Xatolik.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({password}),
      });
      const parsed = await readJsonSafe<{token?: string; error?: string}>(res);
      if (!parsed.ok || !parsed.data?.token) {
        throw new Error(parsed.error || "Noto'g'ri parol.");
      }
      setPassword('');
      onAuthenticated(parsed.data.token);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Kirish xatoligi.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleTelegramAdminLogin = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({initData: telegramInitData}),
      });
      const parsed = await readJsonSafe<{token?: string; error?: string}>(res);
      if (!parsed.ok || !parsed.data?.token) {
        throw new Error(parsed.error || "Telegram ID admin ro'yxatida emas.");
      }
      onAuthenticated(parsed.data.token);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Kirish xatoligi.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveLimit = async (overrideVal?: number) => {
    if (!adminToken) return;
    setActionLoading(true);
    setActionMsg(null);
    try {
      const raw = overrideVal ?? Number(limitInput);
      const val = Math.max(1, Math.min(500, Math.floor(raw || 5)));
      setLimitInput(String(val));
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({dailyLimit: val}),
      });
      const parsed = await readJsonSafe<{error?: string}>(res);
      if (!parsed.ok) throw new Error(parsed.error || 'Saqlashda xatolik.');
      setActionMsg(`Kunlik limit ${val} taga o'zgartirildi.`);
      onSettingsChanged();
      loadStats(adminToken);
    } catch (err: unknown) {
      setActionMsg(err instanceof Error ? err.message : 'Xatolik.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveTemplateSettings = async () => {
    if (!adminToken) return;
    setActionLoading(true);
    setActionMsg(null);
    try {
      const fontSize = Math.max(20, Math.min(120, Math.round(Number(tplFontInput) || 44)));
      const grain = Math.max(0, Math.min(1, Number(tplGrainInput) || 0));
      const glitch = Math.max(0, Math.min(1, Number(tplGlitchInput) || 0));
      const bgDarkness = Math.max(0.3, Math.min(0.88, Number(tplBgInput) || 0.6));
      setTplFontInput(String(fontSize));
      setTplGrainInput(String(grain));
      setTplGlitchInput(String(glitch));
      setTplBgInput(String(bgDarkness));
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          templateFontSize: fontSize,
          templateGrain: grain,
          templateGlitch: glitch,
          templateBgDarkness: bgDarkness,
        }),
      });
      const parsed = await readJsonSafe<{error?: string}>(res);
      if (!parsed.ok) throw new Error(parsed.error || 'Saqlashda xatolik.');
      setActionMsg('Shablon sozlamalari saqlandi.');
      onSettingsChanged();
      loadStats(adminToken);
    } catch (err: unknown) {
      setActionMsg(err instanceof Error ? err.message : 'Xatolik.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleUnlimited = async (userId: string, nextVal: boolean) => {
    if (!adminToken) return;
    try {
      await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({unlimited: nextVal}),
      });
      loadStats(adminToken);
      onSettingsChanged();
    } catch {
      // ignore
    }
  };

  const handleResetDaily = async (userId: string) => {
    if (!adminToken) return;
    try {
      await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({resetDaily: true}),
      });
      loadStats(adminToken);
      onSettingsChanged();
    } catch {
      // ignore
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!adminToken) return;
    try {
      await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      loadStats(adminToken);
    } catch {
      // ignore
    }
  };

  const handleExportCsv = () => {
    if (!stats) return;
    const header = 'ID,Ism,Username,Turi,Bugun,Limit,Cheksiz,Whisper,Eksport,Telegram';
    const rows = stats.users.map((u) =>
      [
        u.id,
        `"${u.name.replace(/"/g, '""')}"`,
        u.username || '',
        u.kind,
        u.usedToday,
        stats.settings.dailyLimit,
        u.unlimited ? 'ha' : "yo'q",
        u.totalTranscriptions,
        u.totalExports,
        u.totalTelegramSends,
      ].join(',')
    );
    const csv = [header, ...rows].join('\n');
    const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = `kodlyric_users_${stats.today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleExportBackupJson = async () => {
    if (!adminToken || !stats) return;
    setActionLoading(true);
    setActionMsg(null);
    try {
      const res = await fetch('/api/admin/export', {
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      if (!res.ok) throw new Error('Zaxira nusxa yuklab olinmadi.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kodlyric_backup_${stats.today}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setActionMsg('JSON zaxira nusxa yuklab olindi.');
    } catch (err: unknown) {
      setActionMsg(err instanceof Error ? err.message : 'Xatolik.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSetupWebhook = async () => {
    if (!adminToken) return;
    setActionLoading(true);
    setActionMsg(null);
    try {
      const res = await fetch('/api/admin/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({baseUrl: webhookBaseUrl.trim()}),
      });
      const parsed = await readJsonSafe<{ok?: boolean; webhookUrl?: string; error?: string}>(res);
      if (!parsed.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Webhook ulanmadi.');
      }
      setActionMsg(`Webhook muvaffaqiyatli ulandi: ${parsed.data.webhookUrl}`);
      loadStats(adminToken);
    } catch (err: unknown) {
      setActionMsg(err instanceof Error ? err.message : 'Webhook xatoligi.');
    } finally {
      setActionLoading(false);
    }
  };

  const maxSeriesVal = Math.max(
    1,
    ...(stats?.chart || []).map((d) =>
      Math.max(d.transcriptions, d.exports, d.telegramSends, 1)
    )
  );

  const totalThemes = Math.max(
    1,
    Object.values(stats?.totals.themes || {}).reduce((a, b) => a + b, 0)
  );
  const totalRatios = Math.max(
    1,
    Object.values(stats?.totals.aspectRatios || {}).reduce((a, b) => a + b, 0)
  );

  const avgBotMs = stats?.metrics?.avgBotMs ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-2.5 backdrop-blur-md sm:p-5">
      <div className="glass-modal flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/12 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#FF5A6D]/35 bg-[#EF3B4F]/15">
              <ShieldCheck className="h-5 w-5 text-[#FF5A6D]" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-white">
                KodLyric Admin Console
              </h2>
              {stats && (
                <p className="text-[11px] text-[#A2A2B4] tabular-nums">
                  {stats.storageBackend === 'vercel-blob'
                    ? 'Vercel Blob ulangan'
                    : 'Mahalliy xotira'}
                  <span className="mx-1.5 text-white/25">·</span>
                  <span>Sana: {stats.today}</span>
                  <span className="mx-1.5 text-white/25">·</span>
                  <span>Kunlik limit: {stats.settings.dailyLimit}</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {adminToken && (
              <>
                <button
                  type="button"
                  onClick={() => loadStats(adminToken)}
                  title="Yangilash"
                  className="glass-btn flex h-8 w-8 items-center justify-center rounded-lg"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  title="Chiqish"
                  className="glass-btn flex h-8 w-8 items-center justify-center rounded-lg"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Yopish"
              className="glass-btn flex h-8 w-8 items-center justify-center rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Auth Gate */}
        {!adminToken ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6">
            <div className="w-full max-w-sm space-y-4">
              <div className="text-center">
                <Lock className="mx-auto h-8 w-8 text-[#FF5A6D]" />
                <h3 className="mt-2.5 text-sm font-semibold text-white">
                  {requiresSetup ? 'Birinchi marta admin parolini yarating' : 'Admin kirish'}
                </h3>
                <p className="mt-1 text-xs text-[#A2A2B4]">
                  {requiresSetup
                    ? "Statistika, cheksiz limit va bot boshqaruvi uchun parol o'rnating."
                    : 'Boshqaruv paneliga kirish uchun parolni kiriting.'}
                </p>
              </div>

              {telegramInitData && tgAdminAvailable && (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={handleTelegramAdminLogin}
                  className="glass-btn-telegram flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Telegram Admin orqali kirish</span>
                </button>
              )}

              <form onSubmit={requiresSetup ? handleSetup : handleLogin} className="space-y-3">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={requiresSetup ? 'Yangi parol (kamida 6 belgi)' : 'Admin paroli'}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-xs"
                />
                {requiresSetup && (
                  <input
                    type="password"
                    required
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                    placeholder="Parolni tasdiqlang"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-xs"
                  />
                )}
                {authError && (
                  <p className="rounded-lg border border-[#EF3B4F]/45 bg-[#EF3B4F]/15 px-3 py-2 text-xs text-[#FFC4CC]">
                    {authError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={authLoading}
                  className="glass-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-45"
                >
                  {authLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{requiresSetup ? 'Saqlash va kirish' : 'Kirish'}</span>
                </button>
              </form>
            </div>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="shrink-0 border-b border-white/10 px-5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {id: 'stats', label: 'Statistika', icon: BarChart3},
                    {
                      id: 'users',
                      label: `Foydalanuvchilar (${stats?.totals.users ?? 0})`,
                      icon: Users,
                    },
                    {id: 'bot', label: 'Bot va Limit', icon: Send},
                    {id: 'events', label: `Tarix (${stats?.events.length ?? 0})`, icon: Activity},
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all ${
                        tab === item.id ? 'glass-btn text-white' : 'text-[#A2A2B4] hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {statsError && (
                <p className="mb-4 rounded-lg border border-[#EF3B4F]/45 bg-[#EF3B4F]/15 px-3 py-2 text-xs text-[#FFC4CC]">
                  {statsError}
                </p>
              )}

              {!stats && statsLoading ? (
                <div className="flex h-56 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-[#FF5A6D]" />
                </div>
              ) : (
                stats && (
                  <>
                    {/* OVERVIEW TAB */}
                    {tab === 'stats' && (
                      <div className="space-y-5">
                        {/* 6 KPI Cards */}
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                          <div className="rounded-xl border border-white/12 bg-white/[0.04] p-3.5">
                            <div className="text-[11px] text-[#A2A2B4]">Foydalanuvchilar</div>
                            <div className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                              {stats.totals.users}
                            </div>
                          </div>
                          <div className="rounded-xl border border-white/12 bg-white/[0.04] p-3.5">
                            <div className="text-[11px] text-[#A2A2B4]">Bugun faol</div>
                            <div className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                              {stats.totals.activeToday}
                            </div>
                          </div>
                          <div className="rounded-xl border border-white/12 bg-white/[0.04] p-3.5">
                            <div className="text-[11px] text-[#A2A2B4]">Whisper</div>
                            <div className="mt-1 font-mono text-2xl font-semibold text-[#60A5FA] tabular-nums">
                              {stats.totals.transcriptions}
                            </div>
                          </div>
                          <div className="rounded-xl border border-white/12 bg-white/[0.04] p-3.5">
                            <div className="text-[11px] text-[#A2A2B4]">Video eksport</div>
                            <div className="mt-1 font-mono text-2xl font-semibold text-[#FF5A6D] tabular-nums">
                              {stats.totals.exports}
                            </div>
                          </div>
                          <div className="rounded-xl border border-white/12 bg-white/[0.04] p-3.5">
                            <div className="text-[11px] text-[#A2A2B4]">Telegramga</div>
                            <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                              {stats.totals.telegramSends}
                            </div>
                          </div>
                          <div className="rounded-xl border border-white/12 bg-white/[0.04] p-3.5">
                            <div className="flex items-center gap-1 text-[11px] text-[#A2A2B4]">
                              <Zap className="h-3 w-3 text-emerald-400" />
                              <span>Bot tezligi</span>
                            </div>
                            <div
                              className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                                avgBotMs !== null && avgBotMs < 500
                                  ? 'text-emerald-400'
                                  : avgBotMs !== null
                                    ? 'text-amber-300'
                                    : 'text-[#A2A2B4]'
                              }`}
                            >
                              {avgBotMs !== null ? `${avgBotMs}ms` : '—'}
                            </div>
                          </div>
                        </div>

                        {/* System Services Strip */}
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          {[
                            {
                              label: 'Groq Whisper',
                              ok: Boolean(stats.system?.groqConfigured),
                              detail: stats.system?.groqConfigured ? 'Ulangan' : 'Kalit yo\'q',
                            },
                            {
                              label: 'Telegram Bot',
                              ok: Boolean(stats.system?.telegramConfigured),
                              detail: stats.system?.telegramConfigured ? 'Faol' : 'Token yo\'q',
                            },
                            {
                              label: 'Webhook',
                              ok: Boolean(stats.webhookInfo?.url),
                              detail: stats.webhookInfo?.url ? 'Ulangan' : 'Ulanmagan',
                            },
                            {
                              label: 'Vercel Blob',
                              ok: stats.storageBackend === 'vercel-blob',
                              detail:
                                stats.storageBackend === 'vercel-blob' ? 'Doimiy' : 'Mahalliy',
                            },
                          ].map((svc) => (
                            <div
                              key={svc.label}
                              className="flex items-center justify-between rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs"
                            >
                              <span className="text-[#A2A2B4]">{svc.label}</span>
                              <span className="flex items-center gap-1.5 font-medium text-white">
                                <span
                                  className={`h-2 w-2 rounded-full ${svc.ok ? 'bg-emerald-400' : 'bg-amber-400'}`}
                                />
                                <span className="text-[11px]">{svc.detail}</span>
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* 7-day Grouped Multi-Series Chart */}
                        <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold text-white">
                              Oxirgi 7 kunlik faollik
                            </h3>
                            <div className="flex items-center gap-4 text-[11px] text-[#A2A2B4]">
                              <span className="flex items-center gap-1.5">
                                <span className="h-2 w-2 rounded-sm bg-[#3A95F5]" />
                                Whisper
                              </span>
                              <span className="flex items-center gap-1.5">
                                <span className="h-2 w-2 rounded-sm bg-[#FF5A6D]" />
                                Eksport
                              </span>
                              <span className="flex items-center gap-1.5">
                                <span className="h-2 w-2 rounded-sm bg-emerald-400" />
                                Telegram
                              </span>
                            </div>
                          </div>

                          <div className="mt-5 grid h-40 grid-cols-7 items-end gap-3">
                            {stats.chart.map((d) => {
                              const total = d.transcriptions + d.exports + d.telegramSends;
                              const hW = Math.max(d.transcriptions > 0 ? 10 : 3, Math.round((d.transcriptions / maxSeriesVal) * 100));
                              const hE = Math.max(d.exports > 0 ? 10 : 3, Math.round((d.exports / maxSeriesVal) * 100));
                              const hT = Math.max(d.telegramSends > 0 ? 10 : 3, Math.round((d.telegramSends / maxSeriesVal) * 100));
                              return (
                                <div
                                  key={d.fullDate}
                                  title={`${d.fullDate} · Whisper: ${d.transcriptions}, Eksport: ${d.exports}, Telegram: ${d.telegramSends}`}
                                  className="flex h-full flex-col items-center justify-end gap-1.5"
                                >
                                  <span className="font-mono text-[10px] text-[#A2A2B4] tabular-nums">
                                    {total}
                                  </span>
                                  <div className="flex w-full max-w-[46px] flex-1 items-end justify-center gap-1">
                                    <div
                                      className="w-2.5 rounded-t bg-[#3A95F5]/90 transition-all"
                                      style={{height: `${hW}%`}}
                                    />
                                    <div
                                      className="w-2.5 rounded-t bg-[#FF5A6D]/90 transition-all"
                                      style={{height: `${hE}%`}}
                                    />
                                    <div
                                      className="w-2.5 rounded-t bg-emerald-400/90 transition-all"
                                      style={{height: `${hT}%`}}
                                    />
                                  </div>
                                  <span className="font-mono text-[10px] text-[#A2A2B4] tabular-nums">
                                    {d.day}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Breakdown Progress Bars */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <h3 className="text-xs font-semibold text-white">Uslublar ulushi</h3>
                            <div className="mt-3 space-y-3 text-xs">
                              {Object.entries(stats.totals.themes).map(([key, count]) => {
                                const pct = Math.round((count / totalThemes) * 100);
                                const label =
                                  key === 'js-code'
                                    ? 'JS kod'
                                    : key === 'visual-code'
                                      ? 'Visual Code'
                                      : 'Terminal';
                                return (
                                  <div key={key} className="space-y-1">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[#D8D8E4]">{label}</span>
                                      <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                                        {count} ({pct}%)
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                      <div
                                        className="h-full bg-gradient-to-r from-[#EF3B4F] to-[#FF7687]"
                                        style={{width: `${pct}%`}}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <h3 className="text-xs font-semibold text-white">O&apos;lchamlar ulushi</h3>
                            <div className="mt-3 space-y-3 text-xs">
                              {Object.entries(stats.totals.aspectRatios).map(([key, count]) => {
                                const pct = Math.round((count / totalRatios) * 100);
                                return (
                                  <div key={key} className="space-y-1">
                                    <div className="flex items-center justify-between">
                                      <span className="font-mono text-[#D8D8E4]">{key}</span>
                                      <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                                        {count} ({pct}%)
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                      <div
                                        className="h-full bg-gradient-to-r from-[#3A95F5] to-emerald-400"
                                        style={{width: `${pct}%`}}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* USERS TAB */}
                    {tab === 'users' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="relative min-w-[200px] flex-1">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A2A2B4]" />
                            <input
                              type="text"
                              value={userSearch}
                              onChange={(e) => setUserSearch(e.target.value)}
                              placeholder="Ism, @username yoki ID qidirish..."
                              className="glass-input w-full rounded-lg py-2 pl-9 pr-3 text-xs"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                {id: 'all', label: 'Hammasi'},
                                {id: 'telegram', label: 'Telegram'},
                                {id: 'web', label: 'Web'},
                                {id: 'unlimited', label: 'Cheksiz'},
                                {id: 'limited', label: 'Limitda'},
                              ] as const
                            ).map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => setUserFilter(f.id)}
                                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-all ${
                                  userFilter === f.id
                                    ? 'glass-card-active text-white'
                                    : 'border border-white/10 text-[#A2A2B4] hover:text-white'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}

                            <button
                              type="button"
                              onClick={handleExportCsv}
                              className="glass-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
                            >
                              <Download className="h-3 w-3" />
                              <span>CSV</span>
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-white/12 bg-white/[0.02]">
                          <table className="w-full min-w-[680px] text-left text-xs">
                            <thead className="border-b border-white/10 text-[11px] text-[#A2A2B4]">
                              <tr>
                                <th className="px-3 py-2.5 font-medium">Foydalanuvchi</th>
                                <th className="px-3 py-2.5 font-medium">Turi</th>
                                <th className="px-3 py-2.5 font-medium">Bugungi limit</th>
                                <th className="px-3 py-2.5 font-medium text-right">Whisper / Eksport</th>
                                <th className="px-3 py-2.5 font-medium text-right">Amallar</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.06]">
                              {filteredUsers.length === 0 ? (
                                <tr>
                                  <td colSpan={5} className="px-3 py-10 text-center text-[#A2A2B4]">
                                    Mos foydalanuvchi topilmadi.
                                  </td>
                                </tr>
                              ) : (
                                filteredUsers.map((u) => {
                                  const ratio = Math.min(
                                    100,
                                    Math.round((u.usedToday / Math.max(1, stats.settings.dailyLimit)) * 100)
                                  );
                                  return (
                                    <tr key={u.id} className="hover:bg-white/[0.03]">
                                      <td className="px-3 py-2.5">
                                        <div className="font-medium text-white">{u.name}</div>
                                        <div className="font-mono text-[10px] text-[#A2A2B4]">
                                          {u.username ? `@${u.username}` : u.id}
                                        </div>
                                      </td>
                                      <td className="px-3 py-2.5 text-[#A2A2B4]">
                                        {u.kind === 'telegram' ? 'Telegram' : 'Web'}
                                        {u.unlimited && (
                                          <span className="ml-1.5 text-emerald-400">· Admin/∞</span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2.5">
                                        {u.unlimited ? (
                                          <span className="font-mono text-emerald-400 tabular-nums">
                                            {u.usedToday} / ∞
                                          </span>
                                        ) : (
                                          <div className="w-28 space-y-1">
                                            <div className="font-mono text-[11px] text-white tabular-nums">
                                              {u.usedToday} / {stats.settings.dailyLimit}
                                            </div>
                                            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                                              <div
                                                className={`h-full ${ratio >= 100 ? 'bg-[#EF3B4F]' : 'bg-emerald-400'}`}
                                                style={{width: `${ratio}%`}}
                                              />
                                            </div>
                                          </div>
                                        )}
                                      </td>
                                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A2A2B4]">
                                        {u.totalTranscriptions} /{' '}
                                        {u.totalExports + u.totalTelegramSends}
                                      </td>
                                      <td className="px-3 py-2.5 text-right">
                                        <div className="inline-flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => handleToggleUnlimited(u.id, !u.unlimited)}
                                            className="glass-btn inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium"
                                          >
                                            <InfinityIcon className="h-3 w-3" />
                                            <span>{u.unlimited ? 'Cheklash' : 'Cheksiz'}</span>
                                          </button>
                                          <button
                                            type="button"
                                            title="Bugungi limitni nollash"
                                            onClick={() => handleResetDaily(u.id)}
                                            className="glass-btn inline-flex items-center rounded-md px-2 py-1 text-[10px]"
                                          >
                                            <RotateCcw className="h-3 w-3" />
                                          </button>
                                          <button
                                            type="button"
                                            title="Foydalanuvchini o'chirish"
                                            onClick={() => handleDeleteUser(u.id)}
                                            className="glass-btn inline-flex items-center rounded-md px-2 py-1 text-[10px] text-[#FF8C9A] hover:text-[#FF5A6D]"
                                          >
                                            <Trash2 className="h-3 w-3" />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* BOT & LIMITS TAB */}
                    {tab === 'bot' && (
                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                        <div className="space-y-4 lg:col-span-3">
                          {/* Daily Limit */}
                          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <h3 className="text-xs font-semibold text-white">
                              Kunlik limit (oddiy foydalanuvchilar)
                            </h3>
                            <p className="mt-1 text-[11px] text-[#A2A2B4]">
                              Admin va &quot;Cheksiz&quot; belgilangan foydalanuvchilarga limit ta&apos;sir qilmaydi.
                            </p>
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                max={500}
                                value={limitInput}
                                onChange={(e) => setLimitInput(e.target.value)}
                                className="glass-input w-24 rounded-lg px-3 py-2 font-mono text-xs tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => handleSaveLimit()}
                                className="glass-btn-primary rounded-lg px-4 py-2 text-xs font-semibold"
                              >
                                Saqlash
                              </button>
                              <div className="flex items-center gap-1">
                                {LIMIT_PRESETS.map((n) => (
                                  <button
                                    key={n}
                                    type="button"
                                    disabled={actionLoading}
                                    onClick={() => handleSaveLimit(n)}
                                    className="glass-btn rounded-md px-2 py-1.5 font-mono text-[11px] tabular-nums"
                                  >
                                    {n}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>

                          {/* Template defaults: font size, grain, glitch */}
                          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <h3 className="text-xs font-semibold text-white">
                              Kod shablonlari (Kod-She&apos;r · Editor · Neon Terminal)
                            </h3>
                            <p className="mt-1 text-[11px] text-[#A2A2B4]">
                              Yangi loyihalar uchun standart shrift o&apos;lchami, grain va glitch kuchi.
                            </p>
                            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                              <label className="block text-[10px] text-[#A2A2B4]">
                                Shrift ({'\u0020'}
                                <input
                                  type="number"
                                  min={20}
                                  max={120}
                                  value={tplFontInput}
                                  onChange={(e) => setTplFontInput(e.target.value)}
                                  className="glass-input mt-1 w-full rounded-lg px-2 py-2 font-mono text-xs tabular-nums"
                                />
                                )
                              </label>
                              <label className="block text-[10px] text-[#A2A2B4]">
                                Grain 0–1
                                <input
                                  type="number"
                                  min={0}
                                  max={1}
                                  step={0.05}
                                  value={tplGrainInput}
                                  onChange={(e) => setTplGrainInput(e.target.value)}
                                  className="glass-input mt-1 w-full rounded-lg px-2 py-2 font-mono text-xs tabular-nums"
                                />
                              </label>
                              <label className="block text-[10px] text-[#A2A2B4]">
                                Glitch 0–1
                                <input
                                  type="number"
                                  min={0}
                                  max={1}
                                  step={0.05}
                                  value={tplGlitchInput}
                                  onChange={(e) => setTplGlitchInput(e.target.value)}
                                  className="glass-input mt-1 w-full rounded-lg px-2 py-2 font-mono text-xs tabular-nums"
                                />
                              </label>
                              <label className="block text-[10px] text-[#A2A2B4]">
                                Fon qorong&apos;iligi
                                <input
                                  type="number"
                                  min={0.3}
                                  max={0.88}
                                  step={0.02}
                                  value={tplBgInput}
                                  onChange={(e) => setTplBgInput(e.target.value)}
                                  className="glass-input mt-1 w-full rounded-lg px-2 py-2 font-mono text-xs tabular-nums"
                                />
                              </label>
                            </div>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleSaveTemplateSettings()}
                              className="glass-btn-primary mt-3 rounded-lg px-4 py-2 text-xs font-semibold"
                            >
                              Saqlash
                            </button>
                          </div>

                          {/* Webhook */}
                          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <h3 className="text-xs font-semibold text-white">
                              Telegram Bot Webhook (1 bosishda ulash)
                            </h3>
                            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                              <input
                                type="url"
                                value={webhookBaseUrl}
                                onChange={(e) => setWebhookBaseUrl(e.target.value)}
                                placeholder="https://just-videooooo.vercel.app"
                                className="glass-input flex-1 rounded-lg px-3 py-2 font-mono text-xs"
                              />
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={handleSetupWebhook}
                                className="glass-btn-telegram flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>Webhookni ulash</span>
                              </button>
                            </div>

                            {stats.webhookInfo && (
                              <div className="mt-3 space-y-1 text-[11px] text-[#A2A2B4]">
                                <div className="flex items-center gap-1.5">
                                  <CheckCircle2
                                    className={`h-3.5 w-3.5 ${
                                      stats.webhookInfo.url ? 'text-emerald-400' : 'text-amber-300'
                                    }`}
                                  />
                                  <span className="truncate font-mono">
                                    {stats.webhookInfo.url || 'Hozircha ulanmagan'}
                                  </span>
                                </div>
                                <div className="tabular-nums">
                                  Kutayotgan xabarlar: {stats.webhookInfo.pendingUpdateCount}
                                  {stats.metrics?.lastBotMs !== null &&
                                    stats.metrics?.lastBotMs !== undefined && (
                                      <>
                                        <span className="mx-1.5 text-white/25">·</span>
                                        <span>Oxirgi javob: {stats.metrics.lastBotMs} ms</span>
                                      </>
                                    )}
                                </div>
                                {stats.webhookInfo.lastErrorMessage && (
                                  <div className="text-[#FFC4CC]">
                                    Xato: {stats.webhookInfo.lastErrorMessage}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Storage & Backup */}
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <div className="flex items-start gap-2.5 text-xs">
                              <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#3A95F5]" />
                              <div>
                                <div className="font-semibold text-white">
                                  Vercel Blob:{' '}
                                  {stats.storageBackend === 'vercel-blob'
                                    ? 'Ulangan'
                                    : 'Ulanmagan'}
                                </div>
                                <div className="text-[11px] text-[#A2A2B4]">
                                  Barcha statistika va limitlar zaxira nusxasi.
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={handleExportBackupJson}
                              className="glass-btn inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium"
                            >
                              <Download className="h-3.5 w-3.5 text-[#3A95F5]" />
                              <span>JSON zaxira</span>
                            </button>
                          </div>

                          {actionMsg && (
                            <p className="rounded-lg border border-white/18 bg-white/[0.06] px-3 py-2 text-xs text-white">
                              {actionMsg}
                            </p>
                          )}
                        </div>

                        {/* Live Preview of Colored Telegram Reply Keyboard */}
                        <div className="rounded-xl border border-white/12 bg-black/35 p-4 lg:col-span-2">
                          <h3 className="text-xs font-semibold text-white">
                            Bot tugmalari ko&apos;rinishi
                          </h3>
                          <p className="mt-1 text-[11px] text-[#A2A2B4]">
                            Telegram chatda ko&apos;k va yashil panel avtomatik chiqadi.
                          </p>
                          <div className="mt-3 space-y-1.5 text-[11px] font-semibold text-white">
                            <div className="rounded-lg bg-[#2D88FF] px-3 py-2 text-center shadow-sm">
                              🎬 Studiyani ochish
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div className="rounded-lg bg-[#27AE60] px-2 py-2 text-center">
                                🎥 Mening videolarim
                              </div>
                              <div className="rounded-lg bg-[#2D88FF] px-2 py-2 text-center">
                                📊 Kunlik limit
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div className="rounded-lg bg-[#2D88FF] px-2 py-2 text-center">
                                👤 Profil
                              </div>
                              <div className="rounded-lg bg-[#27AE60] px-2 py-2 text-center">
                                🎨 Uslublar
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div className="rounded-lg bg-[#2D88FF] px-2 py-2 text-center">
                                ⚙️ Sozlamalar
                              </div>
                              <div className="rounded-lg bg-[#2D88FF] px-2 py-2 text-center">
                                ℹ️ Bot haqida
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 pt-1.5">
                              <div className="rounded-lg bg-[#27AE60] px-2 py-2 text-center">
                                📈 Statistika
                              </div>
                              <div className="rounded-lg bg-[#2D88FF] px-2 py-2 text-center">
                                🛠 Admin panel
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* EVENTS TAB */}
                    {tab === 'events' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              {id: 'all', label: 'Hammasi'},
                              {id: 'transcribe', label: 'Whisper'},
                              {id: 'export', label: 'Eksport'},
                              {id: 'telegram_send', label: 'Telegram'},
                              {id: 'limit_hit', label: 'Limit'},
                              {id: 'bot_start', label: 'Bot /start'},
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setEventFilter(f.id)}
                              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-all ${
                                eventFilter === f.id
                                  ? 'glass-card-active text-white'
                                  : 'border border-white/10 text-[#A2A2B4] hover:text-white'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>

                        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/12 bg-white/[0.02]">
                          {filteredEvents.length === 0 ? (
                            <p className="px-4 py-10 text-center text-xs text-[#A2A2B4]">
                              Hozircha voqealar qayd etilmagan.
                            </p>
                          ) : (
                            filteredEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className={`h-2 w-2 shrink-0 rounded-full ${EVENT_DOT_COLORS[ev.type]}`}
                                  />
                                  <div className="min-w-0 truncate">
                                    <span className="font-medium text-white">
                                      {EVENT_LABELS[ev.type] || ev.type}
                                    </span>
                                    <span className="mx-1.5 text-white/25">·</span>
                                    <span className="text-[#D8D8E4]">{ev.userName}</span>
                                    {ev.detail && (
                                      <span className="ml-1.5 font-mono text-[11px] text-[#8E8E9B]">
                                        {ev.detail}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <span className="shrink-0 font-mono text-[10px] text-[#8E8E9B] tabular-nums">
                                  {new Date(ev.at).toLocaleString('uz-UZ', {
                                    month: '2-digit',
                                    day: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
