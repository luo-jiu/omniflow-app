import { describe, expect, it } from 'vitest'

import { projectHlsFragmentStates, selectNewestMatchingHlsTaskProjection } from './hls-task-projection'
import type { HlsFragmentListTrack } from '../../../../electron/service/embedded-browser/contracts/hls'

describe('HLS fragment progress', () => {
  const fragments = [0, 1].map(index => ({ duration: 6, index, sequence: 10 + index, name: index + '.ts' }))
  const tracks: HlsFragmentListTrack[] = [
    { kind: 'primary', sourceId: '1080', fragments },
    { kind: 'audio', sourceId: 'en', fragments },
  ]
  const layout = tracks.map(({ kind, sourceId }) => ({ kind, sourceId, firstIndex: 0, firstSequence: 10, count: 2 }))

  it('maps independent track progress even when the lists have identical counts and names', () => {
    expect(projectHlsFragmentStates(tracks, layout, '3224')).toEqual({
      firstIndex: 0, states: '32', audio: { firstIndex: 0, states: '24' },
    })
    expect(projectHlsFragmentStates([{ ...tracks[0], sourceId: '720' }, tracks[1]], layout, '3224')).toEqual({
      firstIndex: 0, states: '', audio: { firstIndex: 0, states: '24' },
    })
    expect(projectHlsFragmentStates([tracks[0], { ...tracks[1], sourceId: 'zh' }], layout, '3224'))
      .toEqual({ firstIndex: 0, states: '32' })
  })

  it('withholds per-row progress for snapshots without a matching sequence, range or state vector', () => {
    expect(projectHlsFragmentStates(tracks, layout, '222')).toBeUndefined()
    expect(projectHlsFragmentStates(tracks, [{ ...layout[0], firstSequence: 12 }], '22')).toBeUndefined()
    expect(projectHlsFragmentStates(tracks, [{ ...layout[0], firstIndex: 1, firstSequence: 11 }], '22')).toBeUndefined()
    expect(projectHlsFragmentStates(tracks, undefined, '2222')).toBeUndefined()
  })
})

describe('HLS task projection recovery', () => {
  it('does not let an older snapshot overwrite a newer live event', () => {
    expect(selectNewestMatchingHlsTaskProjection([
      {
        manifestUrl: 'https://example.com/variant.m3u8',
        mode: 'local-plan',
        requestId: 'request-1',
        revision: 4,
        stage: 'preparing',
        status: 'running',
        tabId: 'tab-1',
      },
    ], {
      afterRevision: 5,
      manifestUrls: ['https://example.com/master.m3u8', 'https://example.com/variant.m3u8'],
      tabId: 'tab-1',
    })).toBeNull()
  })

  it('selects only the newest projection for the current tab and HLS resource', () => {
    expect(selectNewestMatchingHlsTaskProjection([
      {
        manifestUrl: 'https://example.com/variant.m3u8',
        mode: 'local-plan',
        requestId: 'same-request',
        revision: 7,
        stage: 'downloading-fragments',
        status: 'running',
        tabId: 'another-tab',
      },
      {
        manifestUrl: 'https://example.com/unrelated.m3u8',
        mode: 'local-plan',
        requestId: 'unrelated-request',
        revision: 8,
        stage: 'completed',
        status: 'success',
        tabId: 'tab-1',
      },
      {
        manifestUrl: 'https://example.com/master.m3u8',
        mode: 'direct-manifest',
        requestId: 'request-1',
        revision: 6,
        stage: 'preparing',
        status: 'running',
        tabId: 'tab-1',
      },
      {
        manifestUrl: 'https://example.com/variant.m3u8',
        mode: 'local-plan',
        requestId: 'request-1',
        revision: 9,
        stage: 'downloading-fragments',
        status: 'running',
        tabId: 'tab-1',
      },
    ], {
      afterRevision: 0,
      manifestUrls: ['https://example.com/master.m3u8', 'https://example.com/variant.m3u8'],
      tabId: 'tab-1',
    })).toEqual(expect.objectContaining({
      manifestUrl: 'https://example.com/variant.m3u8',
      requestId: 'request-1',
      revision: 9,
    }))
  })

  it('keeps an already bound request isolated from later tasks on the same manifest', () => {
    expect(selectNewestMatchingHlsTaskProjection([
      {
        manifestUrl: 'https://example.com/live.m3u8',
        mode: 'local-plan',
        requestId: 'later-request',
        revision: 12,
        stage: 'downloading-fragments',
        status: 'running',
        tabId: 'tab-1',
      },
      {
        manifestUrl: 'https://example.com/live.m3u8',
        mode: 'local-plan',
        requestId: 'bound-request',
        revision: 11,
        stage: 'completed',
        status: 'success',
        tabId: 'tab-1',
      },
    ], {
      afterRevision: 0,
      manifestUrls: ['https://example.com/live.m3u8'],
      requestId: 'bound-request',
      tabId: 'tab-1',
    })?.requestId).toBe('bound-request')
  })
})
