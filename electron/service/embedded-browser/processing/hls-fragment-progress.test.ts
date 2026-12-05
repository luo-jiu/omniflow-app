import { expect, it, vi } from 'vitest'
import { createHlsFragmentProgress } from './hls-fragment-progress'
import { EmbeddedBrowserHlsSessionOwner } from './hls-session-owner'

function track(firstIndex: number, firstSequence: number, count: number, fragmentSourceId = 'primary') {
  return {
    fragmentSourceId, manifestUrl: 'https://cdn.example/manifest', fragmentCount: count,
    fragments: Array.from({ length: count }, (_, i) => ({
      index: firstIndex + i, sequence: firstSequence + i, duration: 1, part: false, url: 'file.ts', discontinuitySequence: 0,
    })),
  }
}

it('coalesces a burst of out-of-order writes and preserves on-disk fragments on retry', () => {
  vi.useFakeTimers()
  try {
    const publish = vi.fn()
    const progress = createHlsFragmentProgress(track(0, 7, 5), undefined, publish)
    const running = { stage: 'downloading-fragments', status: 'running' } as const
    progress.accept({ ...running, cachedFragmentNumbers: [1, 3] })
    progress.accept({ ...running, fragmentNumber: 4, fragmentState: 'completed' })
    progress.accept({ ...running, fragmentNumber: 4, fragmentState: 'completed' })
    progress.accept({ ...running, fragmentNumber: 2, fragmentState: 'retrying' })
    expect(publish).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(160)
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 3 }), '24220', expect.any(Array))
    progress.accept({ ...running, fragmentNumber: 2, fragmentState: 'failed' })
    progress.accept({ stage: 'error', status: 'error', failedFragments: [2, 5] })
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 3, failedFragments: [2, 5] }), '23220', expect.any(Array))
    progress.flush()
    vi.runAllTimers()
    expect(publish).toHaveBeenCalledTimes(3)
  } finally {
    vi.useRealTimers()
  }
})

it('keeps both tracks visible during a one-row retry and marks a newly missing cached file', () => {
  const publish = vi.fn()
  const progress = createHlsFragmentProgress(track(0, 30, 3), track(0, 8, 2, 'audio'), publish, '23223')
  const running = { stage: 'downloading-fragments', status: 'running' } as const
  progress.accept({ ...running, track: 'audio', fragmentNumber: 5, fragmentState: 'downloading' })
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 3 }), '23221', expect.any(Array))
  progress.accept({ ...running, track: 'video', missingFragmentNumbers: [1, 2] })
  progress.accept({ ...running, track: 'audio', fragmentNumber: 5, fragmentState: 'completed' })
  progress.flush()
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 3 }), '33222', expect.any(Array))
})

it('maps source numbers from a retry on a sliced plan and preserves the original failed numbers', () => {
  const publish = vi.fn()
  const progress = createHlsFragmentProgress(track(42, 204, 3), undefined, publish)
  const running = { stage: 'downloading-fragments', status: 'running' } as const
  progress.accept({ ...running, cachedFragmentNumbers: [43, 45] })
  progress.accept({ ...running, fragmentNumber: 44, fragmentState: 'failed' })
  progress.accept({ stage: 'error', status: 'error', failedFragments: [44] })
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ failedFragments: [44], completedFragments: 2 }), '232', [
    { kind: 'primary', sourceId: 'primary', firstIndex: 42, firstSequence: 204, count: 3 },
  ])
  progress.flush()
})

it('retains independent primary and audio layouts and final fragment states through output publication', async () => {
  const owner = new EmbeddedBrowserHlsSessionOwner({ removeWorkDirectory: async () => undefined })
  const input = { manifestUrl: 'https://cdn.example/v.m3u8', mode: 'local-plan', requestId: 'hls-workspace', tabId: 'tab' } as const
  const layout = [
    { kind: 'primary', sourceId: 'primary', firstIndex: 0, firstSequence: 80, count: 2 },
    { kind: 'audio', sourceId: 'audio', firstIndex: 0, firstSequence: 11, count: 1 },
  ]
  const progress = createHlsFragmentProgress(track(0, 80, 2), track(0, 11, 1, 'audio'), (event, fragmentStates, fragmentLayout) => {
    owner.recordTaskEvent({ ...input, ...event, fragmentStates, fragmentLayout })
  })
  const running = { stage: 'downloading-fragments', status: 'running' } as const
  progress.accept({ ...running, track: 'video', fragmentNumber: 1, fragmentState: 'completed' })
  progress.accept({ ...running, track: 'audio', cachedFragmentNumbers: [3] })
  progress.flush()
  expect(owner.listTaskSnapshots({ tabId: 'tab' })[0]).toMatchObject({ fragmentLayout: layout, fragmentStates: '202' })
  progress.accept({ ...running, track: 'video', fragmentNumber: 2, fragmentState: 'completed' })
  progress.accept({ status: 'running', stage: 'rewriting-playlist' })
  progress.accept({ status: 'running', stage: 'ffmpeg' })
  owner.recordTaskEvent({ ...input, status: 'success', stage: 'completed' })
  expect(owner.listTaskSnapshots({ tabId: 'tab' })[0]).toMatchObject({ fragmentLayout: layout, fragmentStates: '222', completedFragments: 3 })
  await owner.dispose()
})

it('omits the layout for sparse source indices but still counts exact writes', () => {
  const source = track(0, 0, 2)
  source.fragments[1].index = 9
  const publish = vi.fn()
  const progress = createHlsFragmentProgress(source, undefined, publish)
  progress.accept({ stage: 'downloading-fragments', status: 'running', fragmentState: 'completed', fragmentNumber: 10 })
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 1 }), '02', undefined)
  progress.flush()
})
