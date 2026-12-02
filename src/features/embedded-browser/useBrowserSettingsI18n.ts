import { useCallback, useLayoutEffect, useRef } from 'react'
import type { Translate } from '@/shared/i18n'
import { useI18n } from '@/shared/i18n/react'

export function useBrowserSettingsI18n() {
  const { locale, t } = useI18n()
  const translatorRef = useRef(t)
  useLayoutEffect(() => {
    translatorRef.current = t
  }, [t])
  // Loading effects keep their identity and use the current language when a request settles.
  const feedbackText = useCallback<Translate>((key, values) => translatorRef.current(key, values), [])
  return { locale, t, feedbackText }
}
