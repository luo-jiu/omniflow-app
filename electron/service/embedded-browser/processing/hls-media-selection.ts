import { fetchHlsManifestWithForceCacheFallback, type HlsManifestFetch } from '../cat-catch-port/hls/cache-fallback'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import { createHlsDownloadPlan } from '../cat-catch-port/hls/plan'
import type { EmbeddedBrowserHlsDownloadPlan } from '../contracts/hls'

export type HlsMediaSelection = {
  audioRenditionUrl?: string
  variantUrl?: string
}

export function pickDefaultHlsVariant<T extends { averageBandwidth?: number; bandwidth?: number }>(variants: T[]) {
  const bitrate = (variant: T) => variant.averageBandwidth || variant.bandwidth || 0
  return variants.reduce<T | null>((best, next) => !best || bitrate(next) > bitrate(best) ? next : best, null)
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
  function mediaPlan(manifest: ReturnType<typeof parseHlsManifest>) {
    if (manifest.isMaster || (!manifest.isLive && !manifest.segmentCount)) throw new Error('HLS_INVALID_PLAYLIST')
    return createHlsDownloadPlan({ manifest, manifestUrl: manifest.baseUrl, segmentQuery: input.segmentQuery })
  }
  const master = await load(input.manifestUrl)
  if (!master.isMaster) {
    if (input.variantUrl || input.audioRenditionUrl) throw new Error('HLS_INVALID_SELECTION')
    return { video: mediaPlan(master) }
  }
  const variant = input.variantUrl
    ? master.variants.find(item => item.url === input.variantUrl)
    : pickDefaultHlsVariant(master.variants)
  if (!variant) throw new Error('HLS_INVALID_SELECTION')
  const rendition = selectHlsAudioRendition(variant, master.renditions, input.audioRenditionUrl)
  if (input.audioRenditionUrl && !rendition) throw new Error('HLS_INVALID_SELECTION')
  const [video, audio] = await Promise.all([
    load(variant.url, master.variableList),
    rendition?.url && rendition.url !== variant.url ? load(rendition.url, master.variableList) : undefined,
  ])
  return { video: mediaPlan(video), audio: audio ? mediaPlan(audio) : undefined }
}
