import { useId, useMemo, useState } from 'react'
import type { EmbeddedBrowserMpdDownloadPlan } from '@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest'
import { useI18n } from '@/shared/i18n/react'
import { FragmentHeading, FragmentTable, type FragmentListTrack } from './FragmentTable'
import { FragmentSection } from './HlsFragmentList.styles'
import { projectMpdFragmentTracks } from './mpd-fragment-list'

interface Props {
  plan?: EmbeddedBrowserMpdDownloadPlan
  audioId: string
  videoId: string
}

export function MpdFragmentList({ plan, audioId, videoId }: Props) {
  const { t } = useI18n()
  const headingId = useId()
  const tracks = useMemo(() => projectMpdFragmentTracks(plan, videoId, audioId), [plan, videoId, audioId])
  const [kind, setKind] = useState<FragmentListTrack['kind']>('primary')
  const track = tracks.find(item => item.kind === kind) ?? tracks[0]

  return <FragmentSection className="mpd-fragment-list" aria-labelledby={headingId}>
    <FragmentHeading id={headingId} live={plan?.isDynamic} tracks={tracks} activeTrack={track}
      primaryLabel={t('capture.card.videoTrack')} onChoose={setKind} />
    {track?.indexed && <p className="hls-note">{t('media.mpd.indexedFragments')}</p>}
    <FragmentTable key={JSON.stringify([plan?.manifestUrl, track?.kind, track?.sourceId])}
      headingId={headingId} track={track} listState="ready" />
  </FragmentSection>
}
