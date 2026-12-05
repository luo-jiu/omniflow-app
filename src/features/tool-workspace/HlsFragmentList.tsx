import { useId, useState } from 'react'
import { ThemeButton } from '@/components/ui/theme-foundation'
import { useI18n } from '@/shared/i18n/react'
import { FragmentHeading, FragmentTable, type TrackProgress } from './FragmentTable'
import { FragmentSection } from './HlsFragmentList.styles'
import type { HlsFragmentList as FragmentList } from './hooks/useHlsDownloadTask'

type TrackKind = FragmentList['tracks'][number]['kind']

interface Props {
  list: FragmentList
  progress?: TrackProgress & { audio?: TrackProgress }
  failed: boolean
  live: boolean
  onRetry: () => void
  canRetryFailedFragments?: boolean
  onRetryAllFailed?: () => void
  onRetryFragment?: (kind: TrackKind, index: number) => void
}

export function HlsFragmentList({ list, progress, failed, live, onRetry, canRetryFailedFragments, onRetryAllFailed, onRetryFragment }: Props) {
  const { t } = useI18n()
  const headingId = useId()
  const [kind, setKind] = useState<TrackKind>('primary')
  const ready = list.state === 'ready'
  const track = ready ? list.tracks.find(item => item.kind === kind) ?? list.tracks[0] : undefined
  const rows = track?.fragments ?? []
  const trackProgress = track?.kind === 'audio' ? progress?.audio : progress

  return <FragmentSection className="hls-fragment-list" aria-labelledby={headingId}>
    <FragmentHeading id={headingId} live={ready && live} tracks={ready ? list.tracks : []} activeTrack={track}
      primaryLabel={t('media.hls.primaryTrack')} onChoose={setKind} />
    {list.state === 'loading' && <p className="hls-note" role="status">{t('media.hls.checking')}</p>}
    {list.state === 'unavailable' && <p className="hls-note">{t('media.hls.fragmentsUnavailable')}</p>}
    {list.state === 'error' && <div className="fragment-feedback">
      <p className="hls-error" role="alert">{t('media.hls.fragmentsFailed')}</p>
      <ThemeButton onClick={onRetry}>{t('common.retry')}</ThemeButton>
    </div>}
    {ready && rows.length === 0 && <p className="hls-note">{t('media.hls.fragmentsEmpty')}</p>}
    <FragmentTable key={JSON.stringify([track?.kind, track?.sourceId])} headingId={headingId}
      withTaskColumns track={track} progress={trackProgress} failed={failed} listState={list.state}
      canRetry={Boolean(ready && failed && canRetryFailedFragments && list.tracks.some(item => item.fragments.length))}
      onRetryAllFailed={onRetryAllFailed} onRetryFragment={onRetryFragment} />
  </FragmentSection>
}
