import { getCapturedTrackRole } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import type { EmbeddedBrowserHlsManifest } from '../../../../../electron/service/embedded-browser/contracts/hls'
import type { EmbeddedBrowserMpdManifest } from './embedded-browser-mpd-manifest'
import { resolveNodeFileIdentity } from '@/features/file-identity';
import type { MessageKey } from '@/shared/i18n'
import type { EmbeddedBrowserCapturedResource } from '../types'

export type EmbeddedBrowserResourceSection = {
  items: EmbeddedBrowserCapturedResource[]
  key: string
  player?: number
  groupLabel?: string
  title: MessageKey
}

export type EmbeddedBrowserMergeableResourcePair = {
  audio: EmbeddedBrowserCapturedResource
  video: EmbeddedBrowserCapturedResource
}

export function isPageContextManagedResource(resource: Pick<EmbeddedBrowserCapturedResource, 'source'>) {
  return resource.source === 'probe'
}

export function isMseCapturedResource(resource: EmbeddedBrowserCapturedResource) {
  return resource.resourceType === 'mse-stream' && resource.source === 'probe'
}

export function isTransportStreamResource(resource: EmbeddedBrowserCapturedResource) {
  if (resource.kind !== 'media') return false
  return resource.ext?.toLowerCase() === 'ts'
    || /^video\/mp2t(?:\s*;|$)/i.test(resource.mimeType || '')
    || /\.ts$/i.test(resource.url.split(/[?#]/, 1)[0])
}

export function getCapturedPreviewKind(resource: EmbeddedBrowserCapturedResource): 'audio' | 'video' | 'image' | 'subtitle' | undefined {
  if (resource.kind === 'manifest' || resource.kind === 'key') return undefined
  if (resource.kind === 'subtitle') return 'subtitle'
  const role = getCapturedTrackRole(resource)
  if (role) return role
  if (resource.kind === 'image') return 'image'
  const type = resolveNodeFileIdentity({ name: resource.name, ext: resource.ext, mimeType: resource.mimeType }).previewKind
  if (resource.kind === 'media') return type === 'audio' ? 'audio' : 'video'
  if (type === 'audio' || type === 'video' || type === 'image') return type
  return undefined
}

function isManifestResource(resource: EmbeddedBrowserCapturedResource) {
  return resource.kind === 'manifest'
}

// A quality label in the filename helps order candidates before a playlist is opened.
// Query strings can contain signed IDs and unrelated numbers.
function namedVideoHeight(resource: EmbeddedBrowserCapturedResource) {
  const path = resource.url.split(/[?#]/, 1)[0].replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '')
  const label = (resource.name || '') + '/' + path
  const match = label.match(/(?:^|[/._ -])(?:(\d{2,5})x(\d{2,5})|(\d{3,4})p(?:\d{2})?)(?=$|[/._ -])/i)
  if (!match) return 0
  return match[3] ? Number(match[3]) : Math.min(Number(match[1]), Number(match[2]))
}

export type CapturedManifestInspection =
  | { type: 'hls'; manifest: EmbeddedBrowserHlsManifest }
  | { type: 'mpd'; manifest: EmbeddedBrowserMpdManifest }
  | { type: 'failed' }

export function capturedVideoQuality(resource: EmbeddedBrowserCapturedResource, inspection?: CapturedManifestInspection, previewHeight?: number) {
  const levels = new Set<number>()
  if (inspection?.type === 'hls') {
    for (const variant of inspection.manifest.variants) {
      const size = /^(\d+)x(\d+)$/i.exec(variant.resolution || '')
      if (size) {
        const shortSide = Math.min(Number(size[1]), Number(size[2]))
        if (shortSide > 0) levels.add(shortSide)
      }
    }
  } else if (inspection?.type === 'mpd') {
    for (const { contentType, width, height } of inspection.manifest.representations) {
      if (contentType === 'video' && height && height > 0) levels.add(width && width > 0 ? Math.min(width, height) : height)
    }
  }
  const highest = levels.size ? Math.max(...levels) : previewHeight || namedVideoHeight(resource)
  return highest ? highest + 'p' + (levels.size > 1 ? '…' : '') : undefined
}

function isKeyResource(resource: EmbeddedBrowserCapturedResource) {
  return resource.kind === 'key'
}

function isInitSegmentCandidate(resource: EmbeddedBrowserCapturedResource) {
  if (resource.kind !== 'media') {
    return false
  }
  const url = resource.url.toLowerCase()
  const mimeType = String(resource.mimeType || '').toLowerCase()
  return (
    /(^|[/_.-])(init|initseg|initialization|bootstrap|header)($|[/_.?-])/.test(url)
    || mimeType.includes('iso.segment')
    || (resource.ext === 'mp4' && url.includes('init'))
  )
}

function isMediaSegmentCandidate(resource: EmbeddedBrowserCapturedResource) {
  if (resource.kind !== 'media') {
    return false
  }
  const url = resource.url.toLowerCase()
  return (
    resource.ext === 'm4s'
    || isTransportStreamResource(resource)
    || /(^|[/_.-])(seg|segment|chunk|frag|fragment|part)($|[/_.?-])/.test(url)
  )
}

export function findMergeableResourcePair(resources: EmbeddedBrowserCapturedResource[]): EmbeddedBrowserMergeableResourcePair | null {
  const tracks = resources.filter(isMseCapturedResource)
  if (tracks.length !== 2 || tracks.some(track => track.mseWriteFailure || (track.ump && !track.mseComplete))) return null
  const [first, second] = tracks
  if (!first.mseGroupId || first.mseGroupId !== second.mseGroupId || first.tabId !== second.tabId || first.id === second.id) return null
  const firstRole = getCapturedTrackRole(first)
  const secondRole = getCapturedTrackRole(second)
  if (firstRole === 'audio' && secondRole === 'video') return { audio: first, video: second }
  if (firstRole === 'video' && secondRole === 'audio') return { audio: second, video: first }
  return null
}

export function createEmbeddedBrowserResourceSections(
  resources: EmbeddedBrowserCapturedResource[],
): EmbeddedBrowserResourceSection[] {
  const sections: EmbeddedBrowserResourceSection[] = [
    { items: [], key: 'manifests', title: 'capture.section.manifests.title' },
    { items: [], key: 'playable-media', title: 'capture.section.playable.title' },
    { items: [], key: 'media-files', title: 'capture.section.files.title' },
    { items: [], key: 'media-segments', title: 'capture.section.segments.title' },
    { items: [], key: 'keys', title: 'capture.section.keys.title' },
    { items: [], key: 'init-segments', title: 'capture.section.init.title' },
    { items: [], key: 'other-media', title: 'capture.section.other.title' },
    { items: [], key: 'images', title: 'capture.section.images.title' },
  ]
  const [manifests, buffered, files, segments, keys, init, other, images] = sections
  for (const resource of resources) {
    if (isManifestResource(resource)) manifests.items.push(resource)
    else if (isMseCapturedResource(resource)) buffered.items.push(resource)
    else if (isKeyResource(resource)) keys.items.push(resource)
    else if (isInitSegmentCandidate(resource)) init.items.push(resource)
    else if (isMediaSegmentCandidate(resource)) segments.items.push(resource)
    else if (resource.kind === 'media') files.items.push(resource)
    else if (resource.kind === 'image') images.items.push(resource)
    else other.items.push(resource)
  }
  if (manifests.items.length > 1) {
    const ranked = manifests.items.map(item => ({ item, height: namedVideoHeight(item) }))
    ranked.sort((left, right) => right.height - left.height)
    manifests.items = ranked.map(entry => entry.item)
  }
  const groups = new Map<string, EmbeddedBrowserCapturedResource[]>()
  for (const track of buffered.items) {
    const key = track.mseGroupId || ''
    const group = groups.get(key)
    if (group) group.push(track)
    else groups.set(key, [track])
  }
  if (groups.size) {
    let player = 0
    const groupedSections = Array.from(groups, ([id, items]) => ({
      ...buffered, key: id ? 'playable-media-' + id : buffered.key, items,
      player: id && groups.size > 1 ? ++player : undefined,
    }))
    sections.splice(sections.indexOf(buffered), 1, ...groupedSections)
  }
  return sections.filter(section => section.items.length > 0)
}
