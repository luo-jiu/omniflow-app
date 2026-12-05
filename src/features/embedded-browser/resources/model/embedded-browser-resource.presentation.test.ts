import { describe, expect, it } from 'vitest'
import type { EmbeddedBrowserCapturedResource } from '../types'
import { createManualMergePair } from './embedded-browser-resource-display'
import { capturedVideoQuality, createEmbeddedBrowserResourceSections, findMergeableResourcePair } from './embedded-browser-resource.presentation'
import { parseHlsManifest } from '../../../../../electron/service/embedded-browser/cat-catch-port/hls/parser'

function resource(id: string, extra: Partial<EmbeddedBrowserCapturedResource> = {}): EmbeddedBrowserCapturedResource {
  return { id, tabId: 'tab', capturedAt: 1, kind: 'media', source: 'network', url: 'https://example.test/' + id, ...extra }
}

function track(id: string, streamType: 'audio' | 'video', mseGroupId?: string) {
  return resource(id, { source: 'probe', resourceType: 'mse-stream', streamType, mseGroupId })
}

describe('captured resource list', () => {
  it('counts distinct video qualities and falls back only to an explicit named resolution', () => {
    const file = resource('master.m3u8?token=1080p', { kind: 'manifest' })
    const manifest = parseHlsManifest({ baseUrl: file.url, text: [
      '#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=12000,CODECS="mp4a.40.2"', 'audio.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=850000,RESOLUTION=720x1280', 'a.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=720x1280', 'b.m3u8',
    ].join('\n') })
    expect(capturedVideoQuality(file, { type: 'hls', manifest })).toBe('720p')
    expect(capturedVideoQuality(file)).toBeUndefined()
    expect(capturedVideoQuality(resource('episode/480p/index.m3u8'))).toBe('480p')
    const representation = { id: 'video', segments: [], segmentCount: 0 }
    expect(capturedVideoQuality(file, { type: 'mpd', manifest: {
      baseUrl: file.url, hasDrm: false, protections: [], unsupportedReasons: [], representations: [
        { ...representation, contentType: 'audio', height: 2160 },
        { ...representation, contentType: 'video', height: 360 }, { ...representation, contentType: 'video', height: 1080 },
      ],
    } })).toBe('1080p…')
  })
  it('keeps every resource visible once when a buffered track arrives', () => {
    const list = [
      resource('parts/init.m4s', { ext: 'm4s' }), resource('part.ts', { ext: 'ts' }),
      resource('movie.mp4'), resource('lyrics.vtt', { kind: 'subtitle' }),
      resource('manifest.m3u8', { kind: 'manifest' }), resource('key', { kind: 'key' }),
      track('buffer', 'video', 'player'),
    ]
    const sections = createEmbeddedBrowserResourceSections(list)
    expect(sections[0].items[0].kind).toBe('manifest')
    expect(sections.flatMap(section => section.items.map(item => item.id)).sort()).toEqual(list.map(item => item.id).sort())
  })

  it('prioritizes explicitly named resolutions and keeps unlabelled playlists available', () => {
    const names = ['opaque.m3u8?token=2160p', '720p/index.m3u8', 'parent.m3u8', 'stream-1920x1080.m3u8']
    const items = names.map(name => resource(name, { kind: 'manifest' }))
    expect(createEmbeddedBrowserResourceSections(items)[0].items).toEqual([items[3], items[1], items[0], items[2]])
  })

  it('keeps network tracks ahead of page assets regardless of when images arrive', () => {
    const poster = resource('poster.webp', { kind: 'image' })
    const audio = resource('43678044001-30232.m4s', { ext: 'm4s' })
    const video = resource('43678044001-100028.m4s', { ext: 'm4s' })
    const avatar = resource('man.png', { kind: 'image' })
    expect(createEmbeddedBrowserResourceSections([poster, audio, video, avatar]).map(section => section.items))
      .toEqual([[audio, video], [poster, avatar]])
    const movie = resource('movie.mp4')
    const manifest = resource('index.m3u8', { kind: 'manifest' })
    expect(createEmbeddedBrowserResourceSections([avatar, audio, movie, poster, manifest, video]).map(section => section.items))
      .toEqual([[manifest], [movie], [audio, video], [avatar, poster]])
  })

  it('keeps player groups in discovery order even when a later player has a lower opaque id', () => {
    const video = track('v', 'video', 'z')
    const audio = track('a', 'audio', 'z')
    const trailer = track('trailer', 'video', 'a')
    const sections = createEmbeddedBrowserResourceSections([video, trailer, audio])
    expect(sections.map(section => [section.player, section.items])).toEqual([[1, [video, audio]], [2, [trailer]]])
    expect(sections[0].key).toBe(createEmbeddedBrowserResourceSections([video, audio])[0].key)
  })

  it('allows explicit HTTP audio/video pairs without recommending them as buffered tracks', () => {
    const audio = resource('audio', { mimeType: 'audio/mp4' })
    const video = resource('video', { mimeType: 'video/mp4' })
    expect(createManualMergePair([video, audio])).toEqual({ audio, video })
    expect(findMergeableResourcePair([video, audio])).toBeNull()
    expect(createManualMergePair([video, { ...audio, mimeType: 'video/mp4' }])).toBeNull()
    expect(createManualMergePair([audio, track('buffer', 'video', 'film')])).toBeNull()
  })

  it('defers roles for two distinct M4S files in the same tab until their content is inspected', () => {
    const first = resource('one.M4S?token=signed', { mimeType: 'video/mp4' })
    const second = resource('two', { ext: 'm4s', mimeType: 'video/mp4' })
    expect(createManualMergePair([first, second])).toEqual({ networkTracks: [first, second] })
    expect(createManualMergePair([second, first])).toEqual({ networkTracks: [second, first] })
    const mimeOnly = resource('opaque', { mimeType: 'application/m4s' })
    expect(createManualMergePair([first, mimeOnly])).toEqual({ networkTracks: [first, mimeOnly] })
    for (const invalid of [
      first, { ...second, tabId: 'other' }, { ...second, source: 'probe' as const },
      { ...second, kind: 'manifest' as const }, { ...second, url: 'blob:movie' },
      resource('play?file=two.m4s'),
    ]) {
      expect(createManualMergePair([first, invalid])).toBeNull()
    }
    expect(findMergeableResourcePair([first, second])).toBeNull()
  })

  it('pairs exactly one audio and one video from the same known MediaSource', () => {
    const video = track('movie', 'video', 'player')
    const audio = track('sound', 'audio', 'player')
    expect(createManualMergePair([audio, video])).toEqual({ audio, video })
    const trailerAudio = track('trailer-sound', 'audio', 'other')
    for (const selection of [
      [video, trailerAudio], [video, audio, trailerAudio], [video, track('other-quality', 'video', 'player')],
      [video, { ...audio, tabId: 'different' }], [track('old-v', 'video'), track('old-a', 'audio')],
      [resource('music.m4a'), resource('video.mp4')],
    ]) {
      expect(findMergeableResourcePair(selection)).toBeNull()
      expect(createManualMergePair(selection)).toBeNull()
    }
  })
})
