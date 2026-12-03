import { describe, expect, it } from 'vitest'
import { alignHlsLiveTracks } from './hls-live-alignment'

const video = { continuousTimeline: true, durationSeconds: 4 }
const audio = { continuousTimeline: true, durationSeconds: 4.04 }
const videoWindow = { start: 1.566667, end: 5.566667 }
const audioWindow = { start: 1.4, end: 5.44 }

describe('dual HLS live timeline', () => {
  it('preserves the measured encoder lead and independent packet durations', () => {
    const offsets = alignHlsLiveTracks(video, audio, videoWindow, audioWindow)
    expect(offsets.videoOffset).toBeCloseTo(0.166667)
    expect(offsets.audioOffset).toBe(0)
  })

  it('rejects mismatched programme clocks even when packet counters start at the same timestamps', () => {
    expect(() => alignHlsLiveTracks(
      { ...video, programStartSeconds: 100 }, { ...audio, programStartSeconds: 110 }, videoWindow, audioWindow,
    )).toThrow('HLS_LIVE_ALIGNMENT')
  })

  it('rejects mismatched start or end, missing packet spans, and skipped sequences', () => {
    const invalid = [
      () => alignHlsLiveTracks(video, audio, videoWindow, { ...audioWindow, start: 2 }),
      () => alignHlsLiveTracks(video, audio, videoWindow, { ...audioWindow, end: 4 }),
      () => alignHlsLiveTracks(video, { ...audio, durationSeconds: 5 }, videoWindow, audioWindow),
      () => alignHlsLiveTracks({ ...video, continuousTimeline: false }, audio, videoWindow, audioWindow),
    ]
    for (const check of invalid) expect(check).toThrow('HLS_LIVE_ALIGNMENT')
  })
})
