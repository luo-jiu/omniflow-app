import type { HlsTaskExecutionEvent } from './hls-task'
import type { EmbeddedBrowserHlsDownloadPlan, HlsFragmentTrackLayout } from '../contracts/hls'
import { hlsFragmentSourceId } from './hls-media-selection'

const stateCodes = { downloading: '1', completed: '2', failed: '3', retrying: '4' } as const

type ProgressPlan = Pick<EmbeddedBrowserHlsDownloadPlan, 'fragments' | 'fragmentCount' | 'manifestUrl' | 'fragmentSourceId'>

function trackSlots(kind: HlsFragmentTrackLayout['kind'], plan: ProgressPlan) {
  const rows = plan.fragments
  const firstIndex = rows[0]?.index
  const firstSequence = rows[0]?.sequence
  const contiguous = Number.isSafeInteger(firstIndex) && firstIndex >= 0
    && rows.every((row, i) => row.index === firstIndex + i)
  const layout = contiguous && Number.isSafeInteger(firstSequence)
    && rows.every((row, i) => row.sequence === firstSequence + i) ? {
      kind, sourceId: plan.fragmentSourceId ?? hlsFragmentSourceId(plan.manifestUrl), firstIndex, firstSequence, count: rows.length,
    } : undefined
  const sparse = contiguous ? undefined : new Map(rows.map((row, i) => [row.index ?? i, i]))
  return {
    layout,
    indexOf(sourceNumber: number) {
      const sourceIndex = sourceNumber - 1
      const index = sparse ? sparse.get(sourceIndex) : sourceIndex - firstIndex
      return index !== undefined && index >= 0 && index < rows.length ? index : undefined
    },
  }
}

/** One ASCII digit per fragment. Only serialize/send the snapshot at display cadence. */
export function createHlsFragmentProgress(
  plan: ProgressPlan,
  audioPlan: ProgressPlan | undefined,
  publish: (event: HlsTaskExecutionEvent, states: string, layout?: HlsFragmentTrackLayout[]) => void,
  previousStates?: string,
) {
  const primary = trackSlots('primary', plan)
  const audio = audioPlan && trackSlots('audio', audioPlan)
  const layout = primary.layout && (!audio || audio.layout)
    ? [primary.layout, ...(audio?.layout ? [audio.layout] : [])] : undefined
  const states = Buffer.alloc(plan.fragments.length + (audioPlan?.fragments.length ?? 0), '0')
  let completed = 0
  if (previousStates?.length === states.length) {
    states.write(previousStates, 'ascii')
    for (const code of previousStates) if (code === stateCodes.completed) completed++
  }
  let pending: HlsTaskExecutionEvent | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastPublishedAt = -Infinity
  let lastStage: HlsTaskExecutionEvent['stage'] | undefined

  function flush() {
    if (timer) clearTimeout(timer)
    timer = undefined
    if (!pending) return
    publish({ ...pending, completedFragments: completed }, states.toString('ascii'), layout)
    lastStage = pending.stage
    lastPublishedAt = Date.now()
    pending = undefined
  }

  function update(number: number, state: keyof typeof stateCodes, track: HlsTaskExecutionEvent['track']) {
    // The dual-track executor offsets audio events by the primary plan's count.
    const row = track === 'audio' ? audio?.indexOf(number - plan.fragmentCount) : primary.indexOf(number)
    if (row === undefined) return
    const index = track === 'audio' ? plan.fragments.length + row : row
    const code = stateCodes[state].charCodeAt(0)
    if (states[index] === code) return
    if (state === 'completed') completed++
    else if (states[index] === stateCodes.completed.charCodeAt(0)) completed--
    states[index] = code
  }

  function accept(event: HlsTaskExecutionEvent) {
    const { fragmentNumber, fragmentState, cachedFragmentNumbers, missingFragmentNumbers } = event
    if (fragmentNumber && fragmentState) update(fragmentNumber, fragmentState, event.track)
    for (const index of cachedFragmentNumbers || []) {
      update(index, 'completed', event.track)
    }
    for (const index of missingFragmentNumbers || []) update(index, 'failed', event.track)
    pending = event
    const delay = lastPublishedAt + 160 - Date.now()
    if (lastStage !== event.stage || event.status !== 'running' || delay <= 0) flush()
    else timer ??= setTimeout(flush, delay)
  }

  return { accept, flush }
}
