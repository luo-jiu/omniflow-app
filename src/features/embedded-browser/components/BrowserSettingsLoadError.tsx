import { Button } from '@douyinfe/semi-ui'
import { useI18n } from '@/shared/i18n/react'

export function BrowserSettingsLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n()
  return <div role="alert">
    <span>{message}</span>{' '}
    <Button onClick={onRetry} theme="borderless" size="small">{t('common.retry')}</Button>
  </div>
}
