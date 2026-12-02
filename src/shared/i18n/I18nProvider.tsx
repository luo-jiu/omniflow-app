import { useMemo, type ReactNode } from 'react';
import { getTranslator, type AppLocale } from './index';
import { I18nContext } from './react-context';

export function I18nProvider({ locale, children }: { locale: AppLocale; children: ReactNode }) {
  const context = useMemo(() => ({ locale, t: getTranslator(locale) }), [locale]);
  return <I18nContext.Provider value={context}>{children}</I18nContext.Provider>;
}
