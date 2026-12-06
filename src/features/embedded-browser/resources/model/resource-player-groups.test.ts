import { expect, it } from 'vitest'
import { parseHlsManifest } from '../../../../../electron/service/embedded-browser/cat-catch-port/hls/parser'
import type { EmbeddedBrowserCapturedResource } from '../types'
import { manifestMediaUrls, resolveResourcePlayerGroups } from './resource-player-groups'

const origin = 'https://media.example/'
const document = '1-0'
const inventory = { document, players: [{ id: 1, label: 'Movie' }, { id: 2, label: 'Preview' }], picked: 0, pickRevision: 0 }

function row(file: string, playerId?: number, playerDocument = document): EmbeddedBrowserCapturedResource {
  return { id: file, tabId: 'tab', capturedAt: 1, kind: 'manifest', source: 'network', url: origin + file, playerDocument, playerId }
}

it('propagates exact declared HLS children, including key and initialization, and keeps shared descendants public', () => {
  const movie = row('master.m3u8', 1)
  const trailer = row('preview.m3u8', 2)
  const variant = row('video.m3u8')
  const soundtrack = row('shared.m3u8')
  const links = new Map<string, string[]>()
  function playlist(resource: EmbeddedBrowserCapturedResource, text: string) {
    links.set(resource.id, manifestMediaUrls({ type: 'hls', manifest: parseHlsManifest({ baseUrl: resource.url, text }) }))
  }
  playlist(movie, '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="A",URI="shared.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=100000,AUDIO="a"\nvideo.m3u8')
  playlist(trailer, '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000\nshared.m3u8')
  playlist(variant, '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:1,\nchunk.m4s?v=1')
  playlist(soundtrack, '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\naudio.m4s')
  const owners = resolveResourcePlayerGroups([movie, trailer, variant, soundtrack], inventory, links)
  for (const file of ['video.m3u8', 'key.bin', 'init.mp4', 'chunk.m4s?v=1']) expect(owners.get(origin + file)).toBe(1)
  for (const file of ['shared.m3u8', 'audio.m4s']) expect(owners.get(origin + file)).toBe(0)
  expect(owners.has(origin + 'chunk.m4s?v=2')).toBe(false)
})

it('terminates on cyclic manifest links and ignores old-document owner evidence', () => {
  const a = row('a', 1)
  const b = row('b')
  const stale = row('old', 2, '1-1')
  const links = new Map([[a.id, [b.url]], [b.id, [a.url]], [stale.id, [b.url]]])
  const owners = resolveResourcePlayerGroups([stale, b, a], inventory, links)
  expect([...owners.entries()]).toEqual([[a.url, 1], [b.url, 1]])
})
