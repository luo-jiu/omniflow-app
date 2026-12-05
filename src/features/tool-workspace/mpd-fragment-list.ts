import type { EmbeddedBrowserMpdDownloadPlan } from '@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest'
import { fragmentDisplayName } from '@/shared/stream-fragment-name'
import type { FragmentListTrack } from './FragmentTable'

export interface MpdFragmentTrack extends FragmentListTrack {
  indexed: boolean
}

export function projectMpdFragmentTracks(
  plan: EmbeddedBrowserMpdDownloadPlan | undefined, videoId: string, audioId: string,
): MpdFragmentTrack[] {
  const tracks: MpdFragmentTrack[] = []
  for (const contentType of ['video', 'audio'] as const) {
    const id = contentType === 'video' ? videoId : audioId
    if (!id) continue
    const representation = plan?.representations.find(track => track.contentType === contentType && track.id === id)
    if (!representation) continue

    const fragments: FragmentListTrack['fragments'] = []
    if (representation.initializationUrl) {
      fragments.push({
        initialization: true, index: 0, name: fragmentDisplayName(representation.initializationUrl),
        byteRange: representation.initializationRange?.raw,
      })
    }
    for (const segment of representation.segments) {
      fragments.push({
        index: fragments.length, sequence: segment.number, duration: segment.duration,
        byteRange: segment.byteRange?.raw, name: fragmentDisplayName(segment.url),
      })
    }

    tracks.push({
      kind: contentType === 'video' ? 'primary' : 'audio', sourceId: id, fragments,
      indexed: Boolean(representation.segmentBase && !representation.segments.length),
    })
  }
  return tracks
}
