import { fragmentDisplayName } from '../../../../src/shared/stream-fragment-name'
import { fetchHlsManifestWithForceCacheFallback, type HlsManifestFetch } from '../cat-catch-port/hls/cache-fallback'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import { createHlsDownloadPlan } from '../cat-catch-port/hls/plan'
import type { EmbeddedBrowserHlsDownloadPlan, HlsFragmentListTrack } from '../contracts/hls'

export type HlsMediaSelection = {
  audioRenditionUrl?: string
  variantUrl?: string
}

/** FNV-1a identifies the selected URL in display metadata without forwarding its query. */
export function hlsFragmentSourceId(manifestUrl: string) {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(manifestUrl)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  }
  return hash.toString(16).padStart(16, '0')
}

export function projectHlsFragmentListTrack(
  kind: HlsFragmentListTrack['kind'],
  plan: EmbeddedBrowserHlsDownloadPlan,
): HlsFragmentListTrack {
  return {
    kind,
    sourceId: plan.fragmentSourceId ?? hlsFragmentSourceId(plan.manifestUrl),
    fragments: plan.fragments.map(({ index, sequence, duration, url }) => ({
      index, sequence, duration, name: fragmentDisplayName(url),
    })),
  }
}

export function pickDefaultHlsVariant<T extends { resolution?: string; averageBandwidth?: number; bandwidth?: number }>(variants: T[]) {
  const bitrate = (variant: T) => variant.averageBandwidth || variant.bandwidth || 0
  const pixels = (variant: T) => {
    const dimensions = /^(\d+)x(\d+)$/i.exec(variant.resolution || '')
    return dimensions ? Number(dimensions[1]) * Number(dimensions[2]) : 0
  }
  return variants.reduce<T | null>((best, next) => {
    if (!best) return next
    const difference = pixels(next) - pixels(best)
    return difference > 0 || (difference === 0 && bitrate(next) > bitrate(best)) ? next : best
  }, null)
}

export function selectHlsAudioRendition(
  variant: Pick<EmbeddedBrowserHlsDownloadPlan['variants'][number], 'audioGroupId' | 'audioGroupIds'>,
  renditions: EmbeddedBrowserHlsDownloadPlan['renditions'],
  audioRenditionUrl?: string,
) {
  const groups = variant.audioGroupIds?.length ? variant.audioGroupIds : variant.audioGroupId ? [variant.audioGroupId] : []
  const audioGroup = renditions.filter(item => item.type === 'AUDIO' && item.groupId && groups.includes(item.groupId))
  return audioRenditionUrl
    ? audioGroup.find(item => item.url === audioRenditionUrl)
    : audioGroup.find(item => item.default) || audioGroup.find(item => item.autoselect) || audioGroup[0]
}

export async function resolveHlsMediaSelection(input: HlsMediaSelection & {
  fetch: HlsManifestFetch
  manifestUrl: string
  segmentQuery?: string
  signal?: AbortSignal
}): Promise<{ video: EmbeddedBrowserHlsDownloadPlan; audio?: EmbeddedBrowserHlsDownloadPlan }> {
  async function load(url: string, parentVariableList?: Record<string, string>) {
    if (!/^https?:\/\//i.test(url)) throw new Error('HLS_INVALID_SELECTION')
    const response = await fetchHlsManifestWithForceCacheFallback({ fetch: input.fetch, signal: input.signal, url })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const text = await response.text()
    if (!text.trimStart().startsWith('#EXTM3U')) throw new Error('HLS_INVALID_PLAYLIST')
    const manifestUrl = response.url || url
    return parseHlsManifest({ baseUrl: manifestUrl, parentVariableList, text })
  }
  function mediaPlan(manifest: ReturnType<typeof parseHlsManifest>, selectedUrl: string) {
    if (manifest.isMaster || (!manifest.isLive && !manifest.segmentCount)) throw new Error('HLS_INVALID_PLAYLIST')
    const plan = createHlsDownloadPlan({ manifest, manifestUrl: manifest.baseUrl, segmentQuery: input.segmentQuery })
    plan.fragmentSourceId = hlsFragmentSourceId(selectedUrl)
    return plan
  }
  const master = await load(input.manifestUrl)
  if (!master.isMaster) {
    if (input.variantUrl || input.audioRenditionUrl) throw new Error('HLS_INVALID_SELECTION')
    return { video: mediaPlan(master, input.manifestUrl) }
  }
  const variant = input.variantUrl
    ? master.variants.find(item => item.url === input.variantUrl)
    : pickDefaultHlsVariant(master.variants)
  if (!variant) throw new Error('HLS_INVALID_SELECTION')
  const rendition = selectHlsAudioRendition(variant, master.renditions, input.audioRenditionUrl)
  // A declared group must resolve. A matching rendition without URI is valid in-band audio.
  if (!rendition && (input.audioRenditionUrl || variant.audioGroupId || variant.audioGroupIds?.length)) {
    throw new Error('HLS_INVALID_SELECTION')
  }
  const [video, audio] = await Promise.all([
    load(variant.url, master.variableList),
    rendition?.url && rendition.url !== variant.url ? load(rendition.url, master.variableList) : undefined,
  ])
  return { video: mediaPlan(video, variant.url), audio: audio && rendition?.url ? mediaPlan(audio, rendition.url) : undefined }
}
