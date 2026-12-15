import type { ReactNode } from 'react';
import { LocaleProvider } from '@douyinfe/semi-ui';
import enUS from '@douyinfe/semi-ui/lib/es/locale/source/en_US';
import zhCN from '@douyinfe/semi-ui/lib/es/locale/source/zh_CN';
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from './locale';
import { useI18n } from './react';

const semiLocales = { 'zh-CN': zhCN, 'en-US': enUS } satisfies Record<AppLocale, typeof zhCN>;

export function SemiI18nProvider({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  return <LocaleProvider locale={semiLocales[isAppLocale(locale) ? locale : DEFAULT_LOCALE]}>{children}</LocaleProvider>;
}
