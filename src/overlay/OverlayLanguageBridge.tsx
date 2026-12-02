import { useLayoutEffect, useState, type ReactNode } from 'react';
import { I18nProvider } from '@/shared/i18n/react';
import type { AppLocale } from '@/shared/i18n/locale';
import { subscribeDesktopLanguage } from '@/service/i18n/desktop-language.api';

export function OverlayLanguageBridge({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>();

  useLayoutEffect(() => subscribeDesktopLanguage(locale => {
    document.documentElement.lang = locale;
    setLocale(locale);
  }), []);

  return locale ? <I18nProvider locale={locale}>{children}</I18nProvider> : null;
}
