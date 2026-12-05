import { Button } from '@douyinfe/semi-ui'
import { DisclosureSummary } from '@/components/ui/disclosure-summary'
import { getDateTimeFormatter } from '@/shared/i18n'
import { useI18n } from '@/shared/i18n/react'
import { formatBytes } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display'
import type { HlsTaskStatus } from './hooks/useHlsDownloadTask'

export function HlsExecutionDetails({ status, onCopyFailed }: {
  status: HlsTaskStatus
  onCopyFailed: () => void
}) {
  const { t, locale } = useI18n()
  if (status.state === 'idle') return null
  const running = status.state === 'running'
  const failedIds = status.failedFragments || []
  const error = status.state === 'error' && status.error
  const hasDetails = Boolean(status.logs.length || status.lastOutputPath || status.mode || status.bytesReceived
    || (running && (status.speedBps || status.etaSeconds || status.processedSeconds || status.ffmpegSpeedText)) || failedIds.length)
  if (!hasDetails && !error) return null
  const time = getDateTimeFormatter(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return <>
    {error && <p className="hls-error" role="status">{error}</p>}
    {hasDetails && <details className="hls-execution-details">
      <DisclosureSummary>{t('media.hls.log')}</DisclosureSummary>
      <div className="hls-meta">
        {status.bytesReceived != null && status.bytesReceived > 0 && <span>{formatBytes(status.bytesReceived, locale)}{status.bytesTotal ? ' / ' + formatBytes(status.bytesTotal, locale) : ''}</span>}
        {running && Boolean(status.speedBps) && <span>{t('media.hls.rate', { rate: formatBytes(status.speedBps!, locale) })}</span>}
        {running && Boolean(status.etaSeconds) && <span>{t('media.hls.remaining', { seconds: Math.ceil(status.etaSeconds!) })}</span>}
        {running && status.stage === 'ffmpeg' && Boolean(status.processedSeconds) && <span>{t('media.hls.processed', { seconds: Math.round(status.processedSeconds!) })}</span>}
        {running && status.ffmpegSpeedText && <span>{status.ffmpegSpeedText}</span>}
      </div>
      {(status.mode || status.lastOutputPath) && <dl className="hls-properties">
        {status.mode && <><dt>{t('media.hls.engine')}</dt><dd>{status.mode === 'local-plan' ? t('media.hls.segmentDownloader') : t('media.hls.ffmpeg')}</dd></>}
        {status.lastOutputPath && <><dt>{t('media.hls.outputFile')}</dt><dd>{status.lastOutputPath}</dd></>}
      </dl>}
      {failedIds.length > 0 && <div className="hls-actions">
        <p className="hls-note">{t('media.hls.failedList', {
          count: failedIds.length, list: failedIds.slice(0, 12).map(id => '#' + id).join(', ') + (failedIds.length > 12 ? '…' : ''),
        })}</p>
        <Button onClick={onCopyFailed}>{t('media.hls.copyFailed')}</Button>
      </div>}
      {status.logs.length > 0 && <ul className="hls-log">{status.logs.map(entry => <li key={entry.id}><time>{time.format(entry.createdAt)}</time>{entry.text}</li>)}</ul>}
    </details>}
  </>
}
