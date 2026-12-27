import type {LyricLine, VisualSettings} from '../types';

const PRESET_KEY = 'kodlyric_style_preset_v1';

export type StylePreset = Pick<
  VisualSettings,
  | 'theme'
  | 'templateMode'
  | 'accentColor'
  | 'argColor'
  | 'brandName'
  | 'tagline'
  | 'handle'
  | 'songLine'
  | 'codeLang'
  | 'useAiImages'
  | 'bgDarkness'
> & {
  logoName?: string;
  hasLogo?: boolean;
  savedAt: number;
};

export function saveStylePreset(settings: VisualSettings, logoName?: string, hasLogo = false): void {
  try {
    const preset: StylePreset = {
      theme: settings.theme,
      templateMode: settings.templateMode,
      accentColor: settings.accentColor,
      argColor: settings.argColor,
      brandName: settings.brandName,
      tagline: settings.tagline,
      handle: settings.handle,
      songLine: settings.songLine,
      codeLang: settings.codeLang,
      useAiImages: settings.useAiImages,
      bgDarkness: settings.bgDarkness,
      logoName,
      hasLogo,
      savedAt: Date.now(),
    };
    localStorage.setItem(PRESET_KEY, JSON.stringify(preset));
  } catch {
    // ignore
  }
}

export function loadStylePreset(): StylePreset | null {
  try {
    const raw = localStorage.getItem(PRESET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StylePreset;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearStylePreset(): void {
  try {
    localStorage.removeItem(PRESET_KEY);
  } catch {
    // ignore
  }
}
