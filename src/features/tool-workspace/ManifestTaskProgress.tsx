import { useId, type ReactNode } from 'react'
import { useI18n } from '@/shared/i18n/react'
import { WorkspaceLabel } from './styles'

/** Shared presentation for download progress reported by a manifest's executor. */
export function ManifestTaskProgress({ statusLabel, failed, completed, total, children }: {
  statusLabel: string
  failed: boolean
  completed?: number
  total?: number
  children: ReactNode
}) {
  const { t } = useI18n()
  const headingId = useId()
  const count = completed != null && total != null && total > 0
    ? Math.min(total, Math.max(0, completed)) : undefined
  const fragmentCount = count !== undefined && total !== undefined
    ? t('capture.downloads.progress', { done: count, total }) : undefined
  return <section className="hls-section hls-task" aria-labelledby={headingId}>
    <div className="hls-title-row">
      <WorkspaceLabel as="h3" id={headingId}>{t('media.hls.progress')}</WorkspaceLabel>
      <span className={failed ? 'hls-error' : 'hls-status'} role="status">{statusLabel}</span>
    </div>
    <div className="hls-task-body">
      {fragmentCount && <div className="hls-fragment-progress">
        <span>{fragmentCount}</span>
        <progress className="hls-progress" aria-label={t('media.hls.segmentDownloader')} aria-valuetext={fragmentCount}
          max={total} value={count} />
      </div>}
      {children}
    </div>
  </section>
}
