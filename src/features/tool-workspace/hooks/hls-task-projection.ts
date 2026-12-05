import type { EmbeddedBrowserHlsTaskEventInput, HlsFragmentListTrack } from '../../../../electron/service/embedded-browser/contracts/hls'

type TrackProgress = { firstIndex: number; states: string }

/** Match task-order digits to the visible playlist, including partial downloads and separate audio. */
export function projectHlsFragmentStates(
  tracks: HlsFragmentListTrack[],
  layout: EmbeddedBrowserHlsTaskEventInput['fragmentLayout'],
  states: string | undefined,
): (TrackProgress & { audio?: TrackProgress }) | undefined {
  if (!states || !layout?.length || layout.reduce((total, track) => total + track.count, 0) !== states.length) return
  let offset = 0
  let primary: TrackProgress | undefined
  let audio: TrackProgress | undefined
  for (const entry of layout) {
    const track = tracks.find(item => item.kind === entry.kind && item.sourceId === entry.sourceId)
    const rows = track?.fragments
    if (rows?.length && entry.count > 0) {
      const start = entry.firstIndex - rows[0].index
      const first = rows[start]
      const last = rows[start + entry.count - 1]
      if (first?.index === entry.firstIndex && first.sequence === entry.firstSequence
          && last?.index === entry.firstIndex + entry.count - 1) {
        const progress = { firstIndex: entry.firstIndex, states: states.slice(offset, offset + entry.count) }
        if (entry.kind === 'primary') primary = progress
        else audio = progress
      }
    }
    offset += entry.count
  }
  if (audio) return { ...(primary ?? { firstIndex: 0, states: '' }), audio }
  return primary
}

export type HlsTaskProjection = {
  fragmentLayout?: EmbeddedBrowserHlsTaskEventInput['fragmentLayout']
  manifestUrl: string
  mode: 'direct-manifest' | 'local-plan'
  requestId?: string
  revision: number
  stage: 'preparing' | 'downloading-fragments' | 'rewriting-playlist' | 'ffmpeg' | 'completed' | 'error'
  status: 'running' | 'success' | 'error'
  tabId: string
}

type HlsTaskProjectionSelection = {
  afterRevision: number
  manifestUrls: Iterable<string>
  manifestSourceIds?: ReadonlySet<string>
  requestId?: string
  tabId: string
}

export function selectNewestMatchingHlsTaskProjection<Projection extends HlsTaskProjection>(
  projections: readonly Projection[],
  selection: HlsTaskProjectionSelection,
) {
  const manifestUrls = new Set(Array.from(selection.manifestUrls, value => String(value || '').trim()).filter(Boolean))
  let newest: Projection | null = null
  for (const projection of projections) {
    if (
      projection.revision <= selection.afterRevision
      || projection.tabId !== selection.tabId
      || !(manifestUrls.has(projection.manifestUrl) || projection.fragmentLayout?.some(track =>
        track.kind === 'primary' && selection.manifestSourceIds?.has(track.sourceId)))
      || (selection.requestId && projection.requestId !== selection.requestId)
    ) {
      continue
    }
    if (!newest || projection.revision > newest.revision) {
      newest = projection
    }
  }
  return newest
}
