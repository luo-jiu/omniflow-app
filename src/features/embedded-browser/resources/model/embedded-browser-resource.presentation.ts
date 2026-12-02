import type { MessageKey } from '@/shared/i18n'
import type { EmbeddedBrowserCapturedResource } from '../types'

export type EmbeddedBrowserResourceSection = {
  description: MessageKey
  items: EmbeddedBrowserCapturedResource[]
  key: string
  title: MessageKey
}

export type EmbeddedBrowserMergeableResourcePair = {
  audio: EmbeddedBrowserCapturedResource
  video: EmbeddedBrowserCapturedResource
}

export function isPageContextManagedResource(resource: EmbeddedBrowserCapturedResource) {
  return resource.source === 'probe'
}

export function isMseCapturedResource(resource: EmbeddedBrowserCapturedResource) {
  return resource.resourceType === 'mse-stream' && resource.source === 'probe'
}

export function isPreviewableResource(resource: EmbeddedBrowserCapturedResource) {
  if (isMseCapturedResource(resource)) {
    return true
  }
  if (resource.kind === 'media' || resource.kind === 'subtitle') {
    return true
  }
  const mimeType = String(resource.mimeType || '').toLowerCase()
  return mimeType.startsWith('video/') || mimeType.startsWith('audio/')
}

function isManifestResource(resource: EmbeddedBrowserCapturedResource) {
  return resource.kind === 'manifest'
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
  if (isInitSegmentCandidate(resource)) {
    return false
  }
  const url = resource.url.toLowerCase()
  return (
    resource.ext === 'm4s'
    || resource.ext === 'ts'
    || /(^|[/_.-])(seg|segment|chunk|frag|fragment|part)($|[/_.?-])/.test(url)
  )
}

function inferPlayableResourceRole(resource: EmbeddedBrowserCapturedResource) {
  if (resource.streamType === 'audio' || resource.streamType === 'video') {
    return resource.streamType
  }
  const mimeType = String(resource.mimeType || '').toLowerCase()
  if (mimeType.startsWith('audio/')) {
    return 'audio' as const
  }
  if (mimeType.startsWith('video/')) {
    return 'video' as const
  }
  if (/(^|[/_.-])audio([/_.-]|$)/i.test(resource.url)) {
    return 'audio' as const
  }
  if (/(^|[/_.-])video([/_.-]|$)/i.test(resource.url)) {
    return 'video' as const
  }
  if (/(mp4a|aac|opus|vorbis|mp3|flac)/i.test(mimeType)) {
    return 'audio' as const
  }
  if (/(avc1|av01|hev1|hvc1|vp8|vp9|theora)/i.test(mimeType)) {
    return 'video' as const
  }
  return undefined
}

function pickPrimaryPlayableResources(resources: EmbeddedBrowserCapturedResource[]) {
  const playableResources = resources.filter(isMseCapturedResource)
  if (!playableResources.length) {
    return []
  }

  return [...playableResources].sort((left, right) => {
    const getStreamOrder = (value: EmbeddedBrowserCapturedResource) => {
      const role = inferPlayableResourceRole(value)
      if (role === 'video') return 0
      if (role === 'audio') return 1
      return 2
    }
    const orderDelta = getStreamOrder(left) - getStreamOrder(right)
    if (orderDelta !== 0) {
      return orderDelta
    }
    return (right.contentLength || 0) - (left.contentLength || 0)
  })
}

export function findMergeableResourcePair(resources: EmbeddedBrowserCapturedResource[]) {
  const primaryPlayableResources = pickPrimaryPlayableResources(resources)
  const inferredVideo = primaryPlayableResources.find((resource) => inferPlayableResourceRole(resource) === 'video')
  const inferredAudio = primaryPlayableResources.find((resource) => (
    resource.id !== inferredVideo?.id && inferPlayableResourceRole(resource) === 'audio'
  ))
  if (inferredVideo && inferredAudio) {
    return {
      audio: inferredAudio,
      video: inferredVideo,
    } satisfies EmbeddedBrowserMergeableResourcePair
  }

  if (primaryPlayableResources.length < 2) {
    return null
  }

  const sortedBySize = [...primaryPlayableResources].sort((left, right) => {
    const sizeDelta = (right.contentLength || 0) - (left.contentLength || 0)
    if (sizeDelta !== 0) {
      return sizeDelta
    }
    return right.capturedAt - left.capturedAt
  })
  const [largestResource, secondLargestResource] = sortedBySize
  if (!largestResource || !secondLargestResource || largestResource.id === secondLargestResource.id) {
    return null
  }

  return {
    audio: inferPlayableResourceRole(largestResource) === 'audio' ? largestResource : secondLargestResource,
    video: inferPlayableResourceRole(secondLargestResource) === 'video' ? secondLargestResource : largestResource,
  } satisfies EmbeddedBrowserMergeableResourcePair
}

export function createEmbeddedBrowserResourceSections(
  resources: EmbeddedBrowserCapturedResource[],
): EmbeddedBrowserResourceSection[] {
  const primaryPlayableResources = pickPrimaryPlayableResources(resources)
  const keys = resources.filter(isKeyResource)
  if (primaryPlayableResources.length > 0) {
    const sections: EmbeddedBrowserResourceSection[] = [
      {
        description: 'capture.section.playable.description',
        items: primaryPlayableResources,
        key: 'playable-media',
        title: 'capture.section.playable.title',
      },
    ]
    if (keys.length > 0) {
      sections.push({
        description: 'capture.section.keys.description',
        items: keys,
        key: 'keys',
        title: 'capture.section.keys.title',
      })
    }
    return sections
  }

  const manifests = resources.filter(isManifestResource)
  const initSegments = resources.filter(isInitSegmentCandidate)
  const mediaSegments = resources.filter(isMediaSegmentCandidate)
  const otherMedia = resources.filter((resource) => (
    !isManifestResource(resource)
    && !isKeyResource(resource)
    && !isInitSegmentCandidate(resource)
    && !isMediaSegmentCandidate(resource)
  ))

  return ([
    {
      description: 'capture.section.keys.description',
      items: keys,
      key: 'keys',
      title: 'capture.section.keys.title',
    },
    {
      description: 'capture.section.manifests.description',
      items: manifests,
      key: 'manifests',
      title: 'capture.section.manifests.title',
    },
    {
      description: 'capture.section.init.description',
      items: initSegments,
      key: 'init-segments',
      title: 'capture.section.init.title',
    },
    {
      description: 'capture.section.segments.description',
      items: mediaSegments,
      key: 'media-segments',
      title: 'capture.section.segments.title',
    },
    {
      description: 'capture.section.other.description',
      items: otherMedia,
      key: 'other-media',
      title: 'capture.section.other.title',
    },
  ] satisfies EmbeddedBrowserResourceSection[]).filter((section) => section.items.length > 0)
}
