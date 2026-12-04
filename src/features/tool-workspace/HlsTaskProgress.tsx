import { Button } from '@douyinfe/semi-ui'
import { getDateTimeFormatter, type MessageKey } from '@/shared/i18n'
import { useI18n } from '@/shared/i18n/react'
import { formatBytes } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display'
import type { HlsTaskStage, HlsTaskStatus } from './hooks/useHlsDownloadTask'

const stages: Record<HlsTaskStage, MessageKey> = {
  preparing: 'capture.downloads.preparing',
  'downloading-fragments': 'capture.downloads.downloading',
  'rewriting-playlist': 'media.hls.assembling',
  ffmpeg: 'capture.downloads.finalizing',
  completed: 'capture.downloads.completed',
  error: 'capture.downloads.failed',
}

export function HlsTaskProgress({ status, liveLabel, isLive, busy, onRetry, onCopyFailed }: {
  status: HlsTaskStatus
  liveLabel?: string
  isLive: boolean
  busy: boolean
  onRetry: () => void
  onCopyFailed: () => void
}) {
  const { t, locale } = useI18n()
  if (status.state === 'idle') return null
  const running = status.state === 'running'
  const failed = status.state === 'error'
  const failedIds = status.failedFragments || []
  const title = liveLabel || t(failed ? 'capture.downloads.failed' : status.state === 'success'
    ? (busy ? 'media.hls.saving' : 'capture.downloads.completed') : stages[status.stage || 'preparing'])
  const progress = status.stage === 'downloading-fragments' && status.totalFragments > 0
    ? status.completedFragments / status.totalFragments : status.stage === 'ffmpeg' && status.durationSeconds && status.processedSeconds != null
      ? status.processedSeconds / status.durationSeconds : undefined
  const time = getDateTimeFormatter(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return <section className="hls-section hls-task">
    <div className="hls-title-row"><h3>{t('media.hls.progress')}</h3><span className={failed ? 'hls-error' : 'hls-status'} role="status">{title}</span></div>
    {running && progress != null && <progress className="hls-progress" aria-label={title} max={1} value={Math.min(1, Math.max(progress, 0))} />}
    <div className="hls-meta">
      {status.totalFragments > 0 && <span>{t('capture.downloads.progress', { done: Math.min(status.completedFragments, status.totalFragments), total: status.totalFragments })}</span>}
      {status.bytesReceived != null && status.bytesReceived > 0 && <span>{formatBytes(status.bytesReceived, locale)}{status.bytesTotal ? ' / ' + formatBytes(status.bytesTotal, locale) : ''}</span>}
      {running && Boolean(status.speedBps) && <span>{t('media.hls.rate', { rate: formatBytes(status.speedBps, locale) })}</span>}
      {running && Boolean(status.etaSeconds) && <span>{t('media.hls.remaining', { seconds: Math.ceil(status.etaSeconds!) })}</span>}
      {running && status.stage === 'ffmpeg' && Boolean(status.processedSeconds) && <span>{t('media.hls.processed', { seconds: Math.round(status.processedSeconds!) })}</span>}
      {running && status.ffmpegSpeedText && <span>{status.ffmpegSpeedText}</span>}
    </div>
    {failed && status.error && <p className="hls-error">{status.error}</p>}
    {failedIds.length > 0 && <p className="hls-note">{t('media.hls.failedList', {
      count: failedIds.length, list: failedIds.slice(0, 12).map(id => '#' + id).join(', ') + (failedIds.length > 12 ? '…' : ''),
    })}</p>}
    {failed && <div className="hls-actions">
      {!isLive && <Button disabled={busy} onClick={onRetry}>{t(status.mode === 'local-plan' && failedIds.length ? 'capture.downloads.retry' : 'media.hls.retry')}</Button>}
      {failedIds.length > 0 && <Button onClick={onCopyFailed}>{t('media.hls.copyFailed')}</Button>}
    </div>}
    {(status.logs.length > 0 || status.lastOutputPath || status.mode) && <details>
      <summary>{t('media.hls.log')}</summary>
      <dl className="hls-properties">
        {status.mode && <><dt>{t('media.hls.engine')}</dt><dd>{status.mode === 'local-plan' ? t('media.hls.segmentDownloader') : t('media.hls.ffmpeg')}</dd></>}
        {status.lastOutputPath && <><dt>{t('media.hls.outputFile')}</dt><dd>{status.lastOutputPath}</dd></>}
      </dl>
      <ul className="hls-log">{status.logs.map(entry => <li key={entry.id}><time>{time.format(entry.createdAt)}</time>{entry.text}</li>)}</ul>
    </details>}
  </section>
}
