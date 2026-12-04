import { expect, it, vi } from 'vitest'
import { createHlsFragmentProgress } from './hls-fragment-progress'

it('coalesces a burst of out-of-order writes and preserves on-disk fragments on retry', () => {
  vi.useFakeTimers()
  try {
    const publish = vi.fn()
    const progress = createHlsFragmentProgress(5, publish)
    const running = { stage: 'downloading-fragments', status: 'running' } as const
    progress.accept({ ...running, cachedFragmentNumbers: [1, 3] })
    progress.accept({ ...running, fragmentNumber: 4, fragmentState: 'completed' })
    progress.accept({ ...running, fragmentNumber: 4, fragmentState: 'completed' })
    progress.accept({ ...running, fragmentNumber: 2, fragmentState: 'retrying' })
    expect(publish).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(160)
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 3 }), '24220')
    progress.accept({ ...running, fragmentNumber: 2, fragmentState: 'failed' })
    progress.accept({ stage: 'error', status: 'error', failedFragments: [2, 5] })
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 3, failedFragments: [2, 5] }), '23220')
    progress.flush()
    vi.runAllTimers()
    expect(publish).toHaveBeenCalledTimes(3)
  } finally {
    vi.useRealTimers()
  }
})
