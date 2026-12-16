import { describe, expect, it, vi } from 'vitest'

import { hlsFragmentSourceId, projectHlsFragmentListTrack, resolveHlsMediaSelection } from './hls-media-selection'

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
  it('defaults to the largest declared resolution, breaks ties by bitrate and honors explicit choices', async () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=900000', 'unknown.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=320x180', 'small.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=640x360', 'large.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=250000,RESOLUTION=640x360', 'better.m3u8',
    ].join('\n')
    const source = { fetch: fixture(text), manifestUrl: root + 'master.m3u8' }
    expect((await resolveHlsMediaSelection(source)).video.manifestUrl).toBe(root + 'better.m3u8')
    expect((await resolveHlsMediaSelection({ ...source, variantUrl: root + 'small.m3u8' })).video.manifestUrl).toBe(root + 'small.m3u8')
  })
  it.each([undefined, 'ticket=new%2Fvalue'])('applies the fragment query %s to both selected media tracks', async segmentQuery => {
    const manifestUrl = root + 'master.m3u8?master=original'
    const fetch = vi.fn(async (url: string) => {
      if (url === manifestUrl) return new Response(master)
      const track = url === root + 'hi.m3u8' ? 'video' : 'audio'
      return new Response(media.replace('1.ts', track + '.ts?signed=' + track) + '#EXT-X-ENDLIST')
    })
    const { video, audio } = await resolveHlsMediaSelection({ fetch, manifestUrl, segmentQuery })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([manifestUrl, root + 'hi.m3u8', root + 'first.m3u8'])
    expect(video.fragments[0].url).toBe(root + 'video.ts?' + (segmentQuery ?? 'signed=video'))
    expect(audio?.fragments[0].url).toBe(root + 'audio.ts?' + (segmentQuery ?? 'signed=audio'))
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
  it('rejects an unresolved AUDIO group before fetching video, without blocking unrelated variants', async () => {
    const text = master.replace('AUDIO="main"', 'AUDIO="missing"')
    const fetch = fixture(text)
    const input = { fetch, manifestUrl: root + 'master.m3u8' }
    await expect(resolveHlsMediaSelection(input)).rejects.toThrow('HLS_INVALID_SELECTION')
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([input.manifestUrl])
    const plans = await resolveHlsMediaSelection({ ...input, variantUrl: root + 'lo.m3u8' })
    expect(plans.audio?.manifestUrl).toBe(root + 'other.m3u8')
  })
  it('accepts a merged variant when one of its audio groups resolves', async () => {
    const text = master.replace('AUDIO="main"', 'AUDIO="missing"')
      + '\n#EXT-X-STREAM-INF:BANDWIDTH=2000,AUDIO="main"\nhi.m3u8'
    const plans = await resolveHlsMediaSelection({ fetch: fixture(text), manifestUrl: root + 'master.m3u8' })
    expect(plans.audio?.manifestUrl).toBe(root + 'first.m3u8')
  })
  it('lists both selected playlists in order and projects display paths without request credentials', async () => {
    const video = [
      '#EXTM3U', '#EXT-X-TARGETDURATION:5', '#EXT-X-MEDIA-SEQUENCE:72',
      '#EXTINF:4.5,', 'https://user:password@example.com/private/seq-72/%E7%89%87.ts?sig=secret#token',
      '#EXTINF:2,', 'seq-73/%E7%89%87.ts;auth=secret?sig=secret', '#EXT-X-ENDLIST',
    ].join('\n')
    const fetch = vi.fn(async (url: string) => new Response(
      url.endsWith('master.m3u8') ? master : url.endsWith('hi.m3u8') ? video : media + '#EXT-X-ENDLIST',
    ))
    const plans = await resolveHlsMediaSelection({ fetch, manifestUrl: root + 'master.m3u8' })
    expect(projectHlsFragmentListTrack('primary', plans.video)).toEqual({
      kind: 'primary', sourceId: hlsFragmentSourceId(root + 'hi.m3u8'), fragments: [
        { index: 0, duration: 4.5, sequence: 72, name: 'seq-72/片.ts' },
        { index: 1, duration: 2, sequence: 73, name: 'seq-73/片.ts' },
      ],
    })
    expect(projectHlsFragmentListTrack('audio', plans.audio!)).toEqual({
      kind: 'audio', sourceId: hlsFragmentSourceId(root + 'first.m3u8'), fragments: [{ index: 0, duration: 4, sequence: 0, name: '1.ts' }],
    })
    expect(fetch).toHaveBeenCalledTimes(3)
  })
  it('distinguishes query-selected media using its requested playlist identity across CDN redirects', async () => {
    const variants = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=20\nv?quality=hi\n#EXT-X-STREAM-INF:BANDWIDTH=10\nv?quality=lo'
    let signature = 0
    const fetch = vi.fn(async (url: string) => {
      const response = new Response(url.endsWith('master.m3u8') ? variants : media + '#EXT-X-ENDLIST')
      Object.defineProperty(response, 'url', { value: url.endsWith('master.m3u8') ? url : root + 'signed?token=' + ++signature })
      return response
    })
    const projection = async (quality: string) => {
      const result = await resolveHlsMediaSelection({ fetch, manifestUrl: root + 'master.m3u8', variantUrl: root + 'v?quality=' + quality })
      return projectHlsFragmentListTrack('primary', result.video).sourceId
    }
    const high = await projection('hi')
    expect(high).toMatch(/^[0-9a-f]{16}$/)
    expect(await projection('hi')).toBe(high)
    expect(await projection('lo')).not.toBe(high)
  })
})
