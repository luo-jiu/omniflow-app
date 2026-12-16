import type { HlsSaveMode } from '../../../../src/shared/browser-transfer-buffer'
import type { EmbeddedBrowserHlsDownloadPlan as Plan } from '../contracts/hls'
import type { CaptureSaveOutput } from './capture-save-output'
import type { CaptureStreamUploads } from './capture-stream-upload'
import { createHlsStream } from './hls-stream'
import type { HlsStreamOptions } from './hls-stream-input'
import { transferBufferPool, type TransferBufferPool } from './transfer-buffer-pool'

const MiB = 1024 * 1024
const EDGE_TOLERANCE_SECONDS = 0.25

// Independently segmented audio and video need not share sequence numbers or
// fragment counts. Check their outer time boundaries instead.
function alignedTracks(video: Plan, audio: Plan) {
  const startVideo = video.fragments[0]?.programDateTimeSeconds
  const startAudio = audio.fragments[0]?.programDateTimeSeconds
  const offset = startVideo !== undefined && startAudio !== undefined ? startAudio - startVideo : 0
  return video.durationSeconds > 0 && audio.durationSeconds > 0
    && Math.abs(offset) <= EDGE_TOLERANCE_SECONDS
    && Math.abs(offset + audio.durationSeconds - video.durationSeconds) <= EDGE_TOLERANCE_SECONDS
}

type LibraryStream = Omit<HlsStreamOptions, 'memoryBudgetBytes'> & {
  mode: HlsSaveMode
  output: Pick<CaptureSaveOutput, 'requestId' | 'streamReady' | 'progress'>
  uploads: Pick<CaptureStreamUploads, 'run'>
}

/** Returning false permits exactly one pass through the existing local playlist path. */
export async function tryStreamHlsToLibrary(input: LibraryStream, pool: TransferBufferPool = transferBufferPool) {
  const { mode, output, uploads, ...options } = input
  const { plan, audioPlan, signal } = options
  signal.throwIfAborted()
  if (mode !== 'auto' && mode !== 'stream') return false
  if (audioPlan) {
    if (!alignedTracks(plan, audioPlan)) return false
    // Automatic prefers a separate initialization segment for both tracks.
    // The disk-saving mode can also probe raw transport streams and packed audio.
    if (mode === 'auto' && (!plan.fragments[0]?.initSegment || !audioPlan.fragments[0]?.initSegment)) return false
  }
  const reservation = pool.tryReserveMedia((mode === 'stream' ? 48 : 32) * MiB)
  if (!reservation) return false
  try {
    const body = createHlsStream({ ...options, memoryBudgetBytes: reservation.size })
    if (!body) return false
    const result = await uploads.run({
      id: output.requestId, body, signal, ready: () => output.streamReady(0),
      progress: received => output.progress(received, 0),
    })
    signal.throwIfAborted()
    return result === 'streamed'
  } finally {
    reservation.release()
  }
}
