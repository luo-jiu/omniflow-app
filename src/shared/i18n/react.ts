import { useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { I18nContext } from './react-context';
import type { Translate } from './index';

export { I18nProvider } from './I18nProvider';

export function useI18n() {
  return useContext(I18nContext);
}

export function useLiveI18n() {
  const { locale, t } = useI18n();
  const translatorRef = useRef(t);
  useLayoutEffect(() => {
    translatorRef.current = t;
  }, [t]);
  // Keep effect dependencies stable while using the current language for async feedback.
  const translate = useCallback<Translate>((key, values) => translatorRef.current(key, values), []);
  return { locale, t, translate };
}
