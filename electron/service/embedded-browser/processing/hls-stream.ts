import { FragmentHttpRetryScope } from '../cat-catch-port/processing/fragment-http-retry'
import { remuxHlsPipes, type HlsPipeInput } from './hls-stream-ffmpeg'
import { createHlsTrackReader, planHlsStream, type HlsStreamOptions } from './hls-stream-input'
import { defaultProcessingTaskRegistry } from './task-registry'

async function transfer(
  options: HlsStreamOptions,
  layout: NonNullable<ReturnType<typeof planHlsStream>>,
  signal: AbortSignal,
  stop: (error: Error) => void,
  emit: (bytes: Uint8Array) => Promise<void>,
) {
  signal.throwIfAborted()
  const scope = new FragmentHttpRetryScope()
  const totalFragments = layout.plans.reduce((count, plan) => count + plan.fragments.length, 0)
  const readers = layout.plans.map(plan => createHlsTrackReader(plan, layout.capacity, options, scope, signal))
  let completedFragments = 0
  let bytesReceived = 0

  // Open both demuxers from the first validated bytes. Never re-fetch the probe segment.
  const opening = readers.map(async (reader, trackIndex): Promise<HlsPipeInput> => {
    const plan = layout.plans[trackIndex]
    function progress(index: number, fragmentState: 'downloading' | 'retrying' | 'completed') {
      const fragmentNumber = (trackIndex ? options.plan.fragmentCount : 0) + plan.fragments[index].index + 1
      options.onEvent?.({
        bytesReceived, completedFragments, fragmentNumber, fragmentState, totalFragments,
        stage: 'downloading-fragments', status: 'running', track: trackIndex ? 'audio' : 'video',
      })
    }
    function fragment(index: number, activity?: () => void) {
      progress(index, 'downloading')
      return reader.fragment(index, { activity, retry: () => progress(index, 'retrying') })
    }
    const init = await reader.initialization()
    const first = init ?? await fragment(0)
    return {
      format: first.format,
      async pump(write, heartbeat) {
        if (init) await write(init.bytes)
        for (let index = 0; index < plan.fragments.length; index++) {
          signal.throwIfAborted()
          const data = !init && index === 0 ? first : await fragment(index, heartbeat)
          await write(data.bytes)
          signal.throwIfAborted()
          bytesReceived += data.bytes.byteLength
          completedFragments++
          progress(index, 'completed')
        }
      },
    }
  })
  try {
    const inputs = await Promise.all(opening)
    await remuxHlsPipes(options.ffmpegPath, inputs, emit, signal, stop)
  } catch (error) {
    stop(error instanceof Error ? error : new Error('HLS_INCOMPLETE'))
    await Promise.allSettled(opening)
    signal.throwIfAborted()
    throw error
  } finally {
    readers.forEach(reader => reader.dispose())
  }
}

/**
 * Unsupported plans use the existing local playlist path. No requests, buffers, registry entries
 * or processes are created while a supported stream waits for its first consumer.
 */
export function createHlsStream(options: HlsStreamOptions): ReadableStream<Uint8Array> | undefined {
  const layout = planHlsStream(options)
  if (!layout) return

  const local = new AbortController()
  let completion: Promise<void> | undefined
  let releaseRead: (() => void) | undefined
  let releaseWriter: (() => void) | undefined
  let cancelled = false

  return new ReadableStream<Uint8Array>({
    pull(output) {
      // Exactly one stdout chunk per pending read. An idle consumer leaves the pipe paused.
      const read = new Promise<void>(resolve => { releaseRead = resolve })
      releaseWriter?.()
      completion ??= defaultProcessingTaskRegistry.run({ kind: 'ffmpeg' }, async taskSignal => {
        const signal = AbortSignal.any([taskSignal, options.signal, local.signal])
        const wake = () => releaseWriter?.()
        signal.addEventListener('abort', wake, { once: true })
        try {
          await transfer(options, layout, signal, error => local.abort(error), async bytes => {
            signal.throwIfAborted()
            if (!releaseRead) {
              await new Promise<void>(resolve => { releaseWriter = resolve })
              releaseWriter = undefined
              signal.throwIfAborted()
            }
            output.enqueue(bytes)
            releaseRead!()
            releaseRead = undefined
          })
        } finally {
          signal.removeEventListener('abort', wake)
        }
      }).then(
        () => { if (!cancelled) output.close() },
        error => { if (!cancelled) output.error(error) },
      ).finally(() => releaseRead?.())
      return read
    },
    async cancel() {
      cancelled = true
      local.abort()
      await completion
    },
  }, { highWaterMark: 0 })
}
