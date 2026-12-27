import type {TelegramUserInfo} from '../types';

interface TelegramHaptic {
  impactOccurred?: (style: 'light' | 'medium' | 'heavy') => void;
  notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
  selectionChanged?: () => void;
}

interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramUserInfo;
  };
  platform?: string;
  colorScheme?: 'light' | 'dark';
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: TelegramHaptic;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null;
  const wa = window.Telegram?.WebApp;
  if (!wa) return null;
  // Detect genuine Mini App session (has initData or non-unknown platform)
  if (!wa.initData && (!wa.platform || wa.platform === 'unknown')) return null;
  return wa;
}

export function initTelegramMiniApp(): {
  isMiniApp: boolean;
  initData: string;
  user: TelegramUserInfo | null;
} {
  const wa = getTelegramWebApp();
  if (!wa) {
    return {isMiniApp: false, initData: '', user: null};
  }
  try {
    wa.ready?.();
    wa.expand?.();
    wa.setHeaderColor?.('#07070A');
    wa.setBackgroundColor?.('#07070A');
  } catch {
    // ignore unsupported methods on older Telegram clients
  }
  return {
    isMiniApp: true,
    initData: wa.initData || '',
    user: wa.initDataUnsafe?.user || null,
  };
}

export function triggerHaptic(type: 'light' | 'medium' | 'success' | 'error' = 'light'): void {
  const wa = getTelegramWebApp();
  if (!wa?.HapticFeedback) return;
  try {
    if (type === 'success' || type === 'error') {
      wa.HapticFeedback.notificationOccurred?.(type);
    } else {
      wa.HapticFeedback.impactOccurred?.(type);
    }
  } catch {
    // ignore
  }
}
