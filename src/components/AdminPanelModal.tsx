import {useCallback, useEffect, useState} from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Database,
  Infinity as InfinityIcon,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type {AdminStatsPayload} from '../types';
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

const EVENT_LABELS: Record<string, string> = {
  transcribe: 'Whisper transkripsiya',
  export: 'Video eksport',
  telegram_send: 'Telegramga yuborildi',
  limit_hit: 'Limitga urildi',
  bot_start: 'Bot /start',
};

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

  const [limitInput, setLimitInput] = useState('5');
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

  if (!open) return null;

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (password.length < 6) {
      setAuthError('Parol kamida 6 ta belgidan iborat bo\'lsin.');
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

  const handleSaveLimit = async () => {
    if (!adminToken) return;
    setActionLoading(true);
    setActionMsg(null);
    try {
      const val = Math.max(1, Math.min(500, Math.floor(Number(limitInput) || 5)));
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

  const maxChartVal = Math.max(
    1,
    ...(stats?.chart || []).map((d) => Math.max(d.exports + d.transcriptions + d.telegramSends, d.activeUsers))
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-md sm:p-5">
      <div className="glass-modal flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/12 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#FF5A6D]" />
            <div>
              <h2 className="text-base font-semibold text-white">Admin Panel</h2>
              {stats && (
                <p className="text-[11px] text-[#A2A2B4]">
                  {stats.storageBackend === 'vercel-blob' ? 'Vercel Blob ulangan' : 'Mahalliy xotira (BLOB_READ_WRITE_TOKEN qo\'shing)'}
                  <span className="mx-1.5 text-white/25">·</span>
                  <span className="tabular-nums">Bugun: {stats.today}</span>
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
                  className="glass-btn rounded-lg p-1.5"
                >
                  <RefreshCw className={`h-4 w-4 ${statsLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  title="Chiqish"
                  className="glass-btn rounded-lg p-1.5"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Yopish"
              className="glass-btn rounded-lg p-1.5"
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
                <h3 className="mt-2 text-sm font-semibold text-white">
                  {requiresSetup ? 'Birinchi marta admin parolini yarating' : 'Admin kirish'}
                </h3>
                <p className="mt-1 text-xs text-[#A2A2B4]">
                  {requiresSetup
                    ? 'Statistika, cheksiz limit va bot boshqaruvi uchun parol o\'rnating.'
                    : 'Admin panelga kirish uchun parolni kiriting.'}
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
                  className="glass-input w-full rounded-xl px-3 py-2.5 text-xs"
                />
                {requiresSetup && (
                  <input
                    type="password"
                    required
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                    placeholder="Parolni tasdiqlang"
                    className="glass-input w-full rounded-xl px-3 py-2.5 text-xs"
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
                    {id: 'users', label: `Foydalanuvchilar (${stats?.totals.users ?? 0})`, icon: Users},
                    {id: 'bot', label: 'Bot va Limit', icon: Send},
                    {id: 'events', label: 'Tarix', icon: Activity},
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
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

            {/* Panel Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {statsError && (
                <p className="mb-4 rounded-lg border border-[#EF3B4F]/45 bg-[#EF3B4F]/15 px-3 py-2 text-xs text-[#FFC4CC]">
                  {statsError}
                </p>
              )}

              {!stats && statsLoading ? (
                <div className="flex h-48 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-[#FF5A6D]" />
                </div>
              ) : (
                stats && (
                  <>
                    {tab === 'stats' && (
                      <div className="space-y-5">
                        {/* KPI Grid */}
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                          {[
                            {label: 'Foydalanuvchilar', value: stats.totals.users},
                            {label: 'Bugun faol', value: stats.totals.activeToday},
                            {label: 'Whisper', value: stats.totals.transcriptions},
                            {label: 'Video eksport', value: stats.totals.exports},
                            {label: 'Telegramga', value: stats.totals.telegramSends},
                            {label: 'Limitga urilgan', value: stats.totals.limitHits},
                          ].map((kpi) => (
                            <div
                              key={kpi.label}
                              className="rounded-xl border border-white/12 bg-white/[0.04] p-3"
                            >
                              <div className="text-[11px] text-[#A2A2B4]">{kpi.label}</div>
                              <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                                {kpi.value}
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* 7-day chart */}
                        <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold text-white">
                              Oxirgi 7 kunlik faollik
                            </h3>
                            <span className="text-[11px] text-[#A2A2B4]">
                              Eksport · Whisper · Telegram
                            </span>
                          </div>
                          <div className="mt-4 grid h-36 grid-cols-7 items-end gap-2">
                            {stats.chart.map((d) => {
                              const total = d.exports + d.transcriptions + d.telegramSends;
                              const pct = Math.max(4, Math.round((total / maxChartVal) * 100));
                              return (
                                <div key={d.fullDate} className="flex h-full flex-col items-center justify-end gap-1.5">
                                  <span className="font-mono text-[10px] text-[#A2A2B4] tabular-nums">
                                    {total}
                                  </span>
                                  <div className="flex w-full max-w-[36px] flex-1 items-end overflow-hidden rounded-t-md bg-white/[0.05]">
                                    <div
                                      className="w-full rounded-t-md bg-gradient-to-t from-[#EF3B4F] to-[#3A95F5] transition-all"
                                      style={{height: `${pct}%`}}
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

                        {/* Theme & Aspect Breakdown */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <h3 className="text-xs font-semibold text-white">Uslublar bo&apos;yicha</h3>
                            <div className="mt-3 space-y-2 text-xs">
                              {Object.entries(stats.totals.themes).map(([key, count]) => (
                                <div key={key} className="flex items-center justify-between">
                                  <span className="text-[#A2A2B4]">
                                    {key === 'js-code' ? 'JS kod' : key === 'visual-code' ? 'Visual Code' : 'Terminal'}
                                  </span>
                                  <span className="font-mono font-semibold text-white tabular-nums">{count}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                            <h3 className="text-xs font-semibold text-white">O&apos;lchamlar bo&apos;yicha</h3>
                            <div className="mt-3 space-y-2 text-xs">
                              {Object.entries(stats.totals.aspectRatios).map(([key, count]) => (
                                <div key={key} className="flex items-center justify-between">
                                  <span className="font-mono text-[#A2A2B4]">{key}</span>
                                  <span className="font-mono font-semibold text-white tabular-nums">{count}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {tab === 'users' && (
                      <div className="overflow-x-auto rounded-xl border border-white/12 bg-white/[0.02]">
                        <table className="w-full min-w-[600px] text-left text-xs">
                          <thead className="border-b border-white/10 text-[11px] text-[#A2A2B4]">
                            <tr>
                              <th className="px-3 py-2.5 font-medium">Foydalanuvchi</th>
                              <th className="px-3 py-2.5 font-medium">Turi</th>
                              <th className="px-3 py-2.5 font-medium text-right">Bugun</th>
                              <th className="px-3 py-2.5 font-medium text-right">Jami eksport</th>
                              <th className="px-3 py-2.5 font-medium text-right">Amallar</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06]">
                            {stats.users.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-3 py-8 text-center text-[#A2A2B4]">
                                  Hozircha foydalanuvchilar yo&apos;q.
                                </td>
                              </tr>
                            ) : (
                              stats.users.map((u) => (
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
                                      <span className="ml-1.5 text-emerald-400">· Cheksiz</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-white">
                                    {u.unlimited ? `${u.usedToday} / ∞` : `${u.usedToday} / ${stats.settings.dailyLimit}`}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A2A2B4]">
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
                                        className="glass-btn inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {tab === 'bot' && (
                      <div className="space-y-5">
                        {/* Daily Limit Setting */}
                        <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                          <h3 className="text-xs font-semibold text-white">Oddiy foydalanuvchilar uchun kunlik limit</h3>
                          <p className="mt-1 text-[11px] text-[#A2A2B4]">
                            Admin va &quot;Cheksiz&quot; belgilangan foydalanuvchilarga cheklov ta&apos;sir qilmaydi.
                          </p>
                          <div className="mt-3 flex items-center gap-2">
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
                              onClick={handleSaveLimit}
                              className="glass-btn-primary rounded-lg px-4 py-2 text-xs font-semibold"
                            >
                              Saqlash
                            </button>
                          </div>
                        </div>

                        {/* Telegram Webhook Setup */}
                        <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
                          <h3 className="text-xs font-semibold text-white">Telegram Bot Webhook ulash (1 bosish)</h3>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#A2A2B4]">
                            Vercel saytingiz manzilini kiriting va tugmani bosing — bot shu zahoti ko&apos;k/yashil tugmali panel bilan ishga tushadi!
                          </p>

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
                                  className={`h-3.5 w-3.5 ${stats.webhookInfo.url ? 'text-emerald-400' : 'text-[#E9C46A]'}`}
                                />
                                <span className="truncate font-mono">
                                  {stats.webhookInfo.url || 'Hozircha webhook ulanmagan'}
                                </span>
                              </div>
                              <div className="tabular-nums">
                                Kutayotgan xabarlar: {stats.webhookInfo.pendingUpdateCount}
                              </div>
                              {stats.webhookInfo.lastErrorMessage && (
                                <div className="text-[#FFC4CC]">
                                  Oxirgi xato: {stats.webhookInfo.lastErrorMessage}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Vercel Blob Info */}
                        <div className="flex items-start gap-3 rounded-xl border border-white/12 bg-white/[0.03] p-4 text-xs">
                          <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#3A95F5]" />
                          <div className="space-y-1 text-[11px] leading-relaxed text-[#D8D8E4]">
                            <div className="font-semibold text-white">
                              Vercel Blob holati:{' '}
                              {stats.storageBackend === 'vercel-blob' ? 'Ulangan' : 'Ulanmagan'}
                            </div>
                            <p className="text-[#A2A2B4]">
                              Vercel Dashboard → Storage → Create Database → Blob ni ulang. Vercel avtomatik{' '}
                              <code className="rounded bg-black/40 px-1 py-0.5 font-mono">BLOB_READ_WRITE_TOKEN</code>{' '}
                              qo&apos;shadi va barcha statistika hamda limitlar doimiy saqlanadi.
                            </p>
                          </div>
                        </div>

                        {actionMsg && (
                          <p className="rounded-lg border border-white/18 bg-white/[0.06] px-3 py-2 text-xs text-white">
                            {actionMsg}
                          </p>
                        )}
                      </div>
                    )}

                    {tab === 'events' && (
                      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/12 bg-white/[0.02]">
                        {stats.events.length === 0 ? (
                          <p className="px-4 py-8 text-center text-xs text-[#A2A2B4]">
                            Hozircha voqealar qayd etilmagan.
                          </p>
                        ) : (
                          stats.events.map((ev) => (
                            <div
                              key={ev.id}
                              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-white">
                                  {EVENT_LABELS[ev.type] || ev.type}
                                </span>
                                <span className="mx-1.5 text-white/25">·</span>
                                <span className="text-[#A2A2B4]">{ev.userName}</span>
                                {ev.detail && (
                                  <span className="ml-1.5 font-mono text-[11px] text-[#8E8E9B]">
                                    {ev.detail}
                                  </span>
                                )}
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
