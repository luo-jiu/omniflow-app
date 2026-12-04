import type { HlsTaskExecutionEvent } from './hls-task'

const stateCodes = { downloading: '1', completed: '2', failed: '3', retrying: '4' } as const

/** One ASCII digit per fragment. Only serialize/send the snapshot at display cadence. */
export function createHlsFragmentProgress(
  totalFragments: number,
  publish: (event: HlsTaskExecutionEvent, states: string) => void,
) {
  const states = Buffer.alloc(totalFragments, '0')
  let completed = 0
  let pending: HlsTaskExecutionEvent | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastPublishedAt = -Infinity
  let lastStage: HlsTaskExecutionEvent['stage'] | undefined

  function flush() {
    if (timer) clearTimeout(timer)
    timer = undefined
    if (!pending) return
    publish({ ...pending, completedFragments: completed }, states.toString('ascii'))
    lastStage = pending.stage
    lastPublishedAt = Date.now()
    pending = undefined
  }

  function update(number: number, state: keyof typeof stateCodes) {
    if (number < 1 || number > totalFragments) return
    const index = number - 1
    const code = stateCodes[state].charCodeAt(0)
    if (states[index] === code) return
    if (state === 'completed') completed++
    else if (states[index] === stateCodes.completed.charCodeAt(0)) completed--
    states[index] = code
  }

  function accept(event: HlsTaskExecutionEvent) {
    const { fragmentNumber, fragmentState, cachedFragmentNumbers } = event
    if (fragmentNumber && fragmentState) update(fragmentNumber, fragmentState)
    for (const index of cachedFragmentNumbers || []) {
      update(index, 'completed')
    }
    pending = event
    const delay = lastPublishedAt + 160 - Date.now()
    if (lastStage !== event.stage || event.status !== 'running' || delay <= 0) flush()
    else timer ??= setTimeout(flush, delay)
  }

  return { accept, flush }
}
