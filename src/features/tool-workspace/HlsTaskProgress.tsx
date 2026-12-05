import { Button } from '@douyinfe/semi-ui'
import { DisclosureSummary } from '@/components/ui/disclosure-summary'
import { getDateTimeFormatter, type MessageKey } from '@/shared/i18n'
import { useI18n } from '@/shared/i18n/react'
import { formatBytes } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display'
import { ManifestTaskProgress } from './ManifestTaskProgress'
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
  onRetry?: () => void
  onCopyFailed: () => void
}) {
  const { t, locale } = useI18n()
  if (status.state === 'idle') return null
  const running = status.state === 'running'
  const failed = status.state === 'error'
  const failedIds = status.failedFragments || []
  const title = liveLabel || t(failed ? 'capture.downloads.failed' : status.state === 'success'
    ? (busy ? 'media.hls.saving' : 'capture.downloads.completed') : stages[status.stage || 'preparing'])
  const { completedFragments, totalFragments, processedSeconds, durationSeconds } = status
  const showStageProgress = running && status.stage === 'ffmpeg' && durationSeconds != null && durationSeconds > 0 && processedSeconds != null
  const time = getDateTimeFormatter(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return <ManifestTaskProgress statusLabel={title} failed={failed} completed={completedFragments} total={totalFragments}>
    {showStageProgress && <div className="hls-stage-progress">
      <span>{t('media.hls.ffmpeg')}</span>
      <progress className="hls-progress" aria-label={t('capture.downloads.finalizing')}
        max={durationSeconds} value={Math.max(0, Math.min(processedSeconds, durationSeconds))} />
    </div>}
    <div className="hls-meta">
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
      {!isLive && onRetry && <Button disabled={busy} onClick={onRetry}>{t(status.mode === 'local-plan' && failedIds.length ? 'capture.downloads.retry' : 'media.hls.retry')}</Button>}
      {failedIds.length > 0 && <Button onClick={onCopyFailed}>{t('media.hls.copyFailed')}</Button>}
    </div>}
    {(status.logs.length > 0 || status.lastOutputPath || status.mode) && <details>
      <DisclosureSummary>{t('media.hls.log')}</DisclosureSummary>
      <dl className="hls-properties">
        {status.mode && <><dt>{t('media.hls.engine')}</dt><dd>{status.mode === 'local-plan' ? t('media.hls.segmentDownloader') : t('media.hls.ffmpeg')}</dd></>}
        {status.lastOutputPath && <><dt>{t('media.hls.outputFile')}</dt><dd>{status.lastOutputPath}</dd></>}
      </dl>
      <ul className="hls-log">{status.logs.map(entry => <li key={entry.id}><time>{time.format(entry.createdAt)}</time>{entry.text}</li>)}</ul>
    </details>}
  </ManifestTaskProgress>
}
