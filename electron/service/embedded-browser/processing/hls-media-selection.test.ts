import { describe, expect, it, vi } from 'vitest'

import { resolveHlsMediaSelection } from './hls-media-selection'

const root = 'https://media.example/'
const master = [
  '#EXTM3U',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="other",NAME="Other",DEFAULT=YES,URI="other.m3u8"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="main",NAME="Second",URI="second.m3u8"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="main",NAME="First",DEFAULT=YES,URI="first.m3u8"',
  '#EXT-X-STREAM-INF:BANDWIDTH=1000,AUDIO="other"', 'lo.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2000,AUDIO="main"', 'hi.m3u8',
].join('\n')
const media = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\n1.ts\n'

function fixture(rootText = master, childText = media + '#EXT-X-ENDLIST') {
  return vi.fn(async (url: string) => new Response(url === root + 'master.m3u8' ? rootText : childText))
}
describe('captured HLS media selection', () => {
  it('reads the highest bitrate child and its default audio before deciding whether it is live', async () => {
    for (const isLive of [true, false]) {
      const fetch = fixture(master, isLive ? media : media + '#EXT-X-ENDLIST')
      const plans = await resolveHlsMediaSelection({ fetch, manifestUrl: root + 'master.m3u8' })
      expect(plans.video).toMatchObject({ manifestUrl: root + 'hi.m3u8', fragmentCount: 1, isLive })
      expect(plans.audio).toMatchObject({ manifestUrl: root + 'first.m3u8', fragmentCount: 1, isLive })
      expect(fetch.mock.calls.map(([url]) => url)).toEqual(['master.m3u8', 'hi.m3u8', 'first.m3u8'].map(name => root + name))
    }
  })
  it('accepts an explicitly listed rendition in the selected group and rejects other URLs before fetching them', async () => {
    const fetch = fixture()
    const source = { fetch, manifestUrl: root + 'master.m3u8', variantUrl: root + 'hi.m3u8' }
    const plan = await resolveHlsMediaSelection({ ...source, audioRenditionUrl: root + 'second.m3u8' })
    expect(plan.audio?.manifestUrl).toBe(root + 'second.m3u8')
    fetch.mockClear()
    await expect(resolveHlsMediaSelection({ ...source, audioRenditionUrl: root + 'other.m3u8' })).rejects.toThrow('HLS_INVALID_SELECTION')
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([source.manifestUrl])
  })
  it('preserves in-band audio when the default rendition has no URI', async () => {
    const fetch = fixture(master.replace('DEFAULT=YES,URI="first.m3u8"', 'DEFAULT=YES'))
    const plans = await resolveHlsMediaSelection({ fetch, manifestUrl: root + 'master.m3u8' })
    expect(plans.audio).toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
