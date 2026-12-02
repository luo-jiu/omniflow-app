import { createContext } from 'react';
import { DEFAULT_LOCALE, getTranslator, type AppLocale, type Translate } from './index';

export const I18nContext = createContext<{ locale: AppLocale; t: Translate }>({
  locale: DEFAULT_LOCALE,
  t: getTranslator(DEFAULT_LOCALE),
});
