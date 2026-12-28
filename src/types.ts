export type ThemeMode =
  | 'js-code'
  | 'visual-code'
  | 'terminal'
  | 'kod-sher'
  | 'editor'
  | 'neon-terminal'
  | 'real-code'
  | 'cosmic-3d'
  | 'cinema-3d';

export type TemplateMode = 'slow' | 'fast';

export type AspectRatio = '9:16' | '16:9' | '1:1';

export type LineKind = 'comment' | 'code' | 'plain';

export type TokenRole = 'normal' | 'accent' | 'argument' | 'muted' | 'keyword';

export type TranscriptionLang = 'auto' | 'uz' | 'en' | 'ru' | 'tr' | 'kk';

export interface WordToken {
  id: string;
  text: string;
  start: number;
  end: number;
  role: TokenRole;
}

export interface LyricLine {
  id: string;
  kind: LineKind;
  start: number;
  end: number;
  tokens: WordToken[];
  /** Optional raw human text before JS code formatting */
  rawText?: string;
}

export interface VisualSettings {
  theme: ThemeMode;
  aspectRatio: AspectRatio;
  fontSize: number;
  accentColor: string;
  argColor: string;
  cursorLabel: string;
  showCursorLabel: boolean;
  showHeaderBar: boolean;
  showLineNumbers: boolean;
  glowIntensity: number; // 0 to 1
  grainIntensity: number; // 0 to 1
  cameraZoom: number; // 0.8 to 1.8
  cameraFollow: boolean;
  typingMode: 'char' | 'word';
  outroEnabled: boolean;
  outroDuration: number; // seconds after last line
  outroTitle: string;
  outroSubtitle: string;
  /** Custom video background image settings */
  bgImageBlur: number; // 0 to 24 px
  bgImageDim: number; // 0 to 0.92 darkness scrim
  bgImageScale: number; // 1.0 to 1.35 zoom
  bgImageKenBurns: boolean;
  bgFrameOpacity: number; // 0.35 to 1.0 translucency for VSCode/Terminal windows over photo
  /** «Kod-She'r» pacing: 45s poetic ("slow") or 33s kinetic ("fast") */
  templateMode: TemplateMode;
  /** 0 to 1 glitch frequency/intensity for code templates */
  glitchIntensity: number;
  brandName: string;
  tagline: string;
  handle: string;
  songLine: string;
  /** Darkness of background photo/video behind code templates (0.35 - 0.85) */
  bgDarkness: number;
  /** Generate 3-4 AI background images with Pollinations for Kod-She'r */
  useAiImages: boolean;
  /** Language for the Real Code template */
  codeLang: 'js' | 'py';
  /** Export quality chosen in the studio (720p or 1080p) */
  exportQuality: '720p' | '1080p';
  /** «3D Cinema» controls (Three.js template) */
  cinemaTheme: 'energy' | 'neon' | 'violet' | 'gold';
  cinemaFont: 'montserrat' | 'russo' | 'play';
  cinemaCameraIntensity: number; // 0 to 1
  cinemaParticleAmount: number; // 0 to 1
  cinemaGlow: number; // 0 to 1
  cinemaKeyWords: string[];
}

export interface ProjectData {
  id: string;
  name: string;
  fileName: string;
  audioName: string;
  audioSourceType: 'demo' | 'indexeddb' | 'none';
  audioMimeType?: string;
  bgImageSourceType?: 'indexeddb' | 'none';
  bgImageName?: string;
  logoSourceType?: 'indexeddb' | 'none';
  logoName?: string;
  duration: number;
  language: TranscriptionLang;
  lines: LyricLine[];
  settings: VisualSettings;
  createdAt: number;
  updatedAt: number;
}

export interface RawGroqWord {
  word: string;
  start: number;
  end: number;
}

export interface RawGroqSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface TranscriptionResult {
  text: string;
  language: string;
  duration: number;
  words: RawGroqWord[];
  segments: RawGroqSegment[];
}

export type ExportResolution = '720p' | '1080p' | '2k';
export type ExportFps = 30 | 60 | 120;

export interface ExportQuality {
  id: ExportResolution;
  label: string;
  fps: ExportFps;
}

export interface ServerStatus {
  groqConfigured: boolean;
  telegramConfigured: boolean;
  blobConfigured?: boolean;
  blobAccess?: 'public' | 'private' | null;
  storageBackend?: 'vercel-blob' | 'local-file';
  dailyLimit?: number;
  adminConfigured?: boolean;
  adminRequiresSetup?: boolean;
  miniAppUrl?: string;
  maxUploadBytes: number;
  model: string;
  templateDefaults?: {
    fontSize: number;
    grain: number;
    glitch: number;
    bgDarkness?: number;
  };
}

export interface QuotaSnapshot {
  today: string;
  used: number;
  limit: number;
  remaining: number | null;
  unlimited: boolean;
}

export interface TelegramUserInfo {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

export interface AdminUserRow {
  id: string;
  kind: 'telegram' | 'web';
  telegramId?: number;
  name: string;
  username?: string;
  unlimited: boolean;
  usedToday: number;
  totalTranscriptions: number;
  totalExports: number;
  totalTelegramSends: number;
  firstSeenAt?: number;
  lastSeenAt: number;
}

export interface AdminEventRow {
  id: string;
  type: 'transcribe' | 'export' | 'telegram_send' | 'limit_hit' | 'bot_start';
  userId: string;
  userName: string;
  detail?: string;
  theme?: string;
  aspectRatio?: string;
  at: number;
}

export interface AdminStatsPayload {
  storageBackend: 'vercel-blob' | 'local-file';
  today: string;
  settings: {
    dailyLimit: number;
    templateFontSize?: number;
    templateGrain?: number;
    templateGlitch?: number;
    templateBgDarkness?: number;
  };
  totals: {
    users: number;
    activeToday: number;
    transcriptions: number;
    exports: number;
    telegramSends: number;
    limitHits: number;
    themes: Record<string, number>;
    aspectRatios: Record<string, number>;
  };
  chart: Array<{
    day: string;
    fullDate: string;
    transcriptions: number;
    exports: number;
    telegramSends: number;
    activeUsers: number;
  }>;
  users: AdminUserRow[];
  events: AdminEventRow[];
  webhookInfo: {
    url: string;
    pendingUpdateCount: number;
    lastErrorMessage?: string;
  } | null;
  miniAppUrl: string;
  system?: {
    groqConfigured: boolean;
    telegramConfigured: boolean;
    blobConfigured: boolean;
    telegramAdminConfigured: boolean;
    envPasswordActive: boolean;
  };
  metrics?: {
    avgBotMs: number | null;
    lastBotMs: number | null;
    botReplies: number;
  };
}
