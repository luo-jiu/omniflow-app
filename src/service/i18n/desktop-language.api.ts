import { DEFAULT_LOCALE, type AppLocale } from '@/shared/i18n/locale';

export interface DesktopLanguageSnapshot {
  readonly locale: AppLocale;
  readonly revision: number;
}

/** Project the renderer's effective language to its workspace host. */
export function publishDesktopLanguage(locale: AppLocale): void {
  void window.electronLanguage?.publish(locale).catch(() => undefined);
}

export function subscribeDesktopLanguage(listener: (locale: AppLocale) => void): () => void {
  const bridge = window.electronLanguage;
  if (bridge) return bridge.observe(snapshot => listener(snapshot?.locale ?? DEFAULT_LOCALE));
  listener(DEFAULT_LOCALE);
  return () => undefined;
}
