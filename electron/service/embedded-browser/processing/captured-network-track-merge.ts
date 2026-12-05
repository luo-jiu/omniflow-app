import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mergeEmbeddedBrowserResourceTracks } from '../../embeddedBrowserResourceMergeService'
import { discoverFfprobe } from '../../ffmpegRuntime'
import type { CapturedResourceAccessService } from '../integrations/captured-resource-access'
import type { StagedOutputLeaseStore } from './staged-output-lease'
import type { StreamingTransfer } from './streaming-transfer'

type TrackSelection = { audioId: string; videoId: string } | { networkTrackIds: readonly [string, string] }

async function identifyM4sTrack(ffprobe: string, filePath: string, signal: AbortSignal) {
  try {
    const { stdout } = await promisify(execFile)(ffprobe, [
      '-v', 'error', '-protocol_whitelist', 'file', '-f', 'mov',
      '-read_intervals', '%+#8', '-show_entries', 'stream=index,codec_type:packet=stream_index,size', '-of', 'json', filePath,
    ], { signal, timeout: 15_000, maxBuffer: 64 * 1024, windowsHide: true })
    const probe = JSON.parse(stdout) as {
      streams?: { index: number; codec_type: string }[]
      packets?: { stream_index: number; size: string }[]
    }
    const streams = probe.streams?.filter(stream => stream.codec_type === 'audio' || stream.codec_type === 'video')
    // An initialization segment describes a stream even when it contains no media samples.
    if (streams?.length === 1 && probe.packets?.some(packet =>
      packet.stream_index === streams[0].index && Number(packet.size) > 0,
    )) return streams[0].codec_type
  } catch {
    signal.throwIfAborted()
  }
  throw new Error('M4S_TRACKS_UNMATCHED')
}

/** A partial object can look like a playable, shortened movie to FFmpeg. */
async function completeTrackLength(response: Response) {
  if (response.status !== 206) return undefined
  const range = /^bytes\s+0-(\d+)\/(\d+)$/i.exec(response.headers.get('content-range')?.trim() || '')
  const total = Number(range?.[2])
  if (range && Number.isSafeInteger(total) && total > 0 && Number(range[1]) === total - 1) return total
  await response.body?.cancel().catch(() => undefined)
  throw new Error('NETWORK_TRACK_INCOMPLETE')
}

export async function writeCompleteTrack(response: Response, filePath: string, transfer: StreamingTransfer, signal: AbortSignal) {
  const total = await completeTrackLength(response)
  const { bytesReceived } = await transfer.writeResponse(response, filePath, { signal })
  if (total !== undefined && bytesReceived !== total) throw new Error('NETWORK_TRACK_INCOMPLETE')
}

export async function mergeCapturedNetworkTracks(input: {
  access: Pick<CapturedResourceAccessService, 'fetch'>
  ffmpegPath?: string
  outputPath: string
  signal: AbortSignal
  store: StagedOutputLeaseStore
  tabId: string
  taskId: string
  transfer: StreamingTransfer
} & TrackSelection) {
  const leases: string[] = []
  const stage = async (resourceId: string, fileName: string) => {
    input.signal.throwIfAborted()
    const lease = await input.store.create({ ownerTaskId: input.taskId, purpose: 'capture-merge-input', fileName })
    leases.push(lease.leaseId)
    const track = await input.access.fetch({ purpose: 'resource-download', resourceId, signal: input.signal, tabId: input.tabId })
      .catch((error: unknown) => {
        input.signal.throwIfAborted()
        if (error instanceof Error && error.message === 'net::ERR_BLOCKED_BY_CLIENT') {
          throw new Error('NETWORK_TRACK_REQUEST_BLOCKED')
        }
        throw error
      })
    await writeCompleteTrack(track.response, lease.path, input.transfer, input.signal)
    return { fileName, filePath: lease.path, mimeType: track.resource.mimeType }
  }
  try {
    let video
    let audio
    if ('networkTrackIds' in input) {
      const probe = await discoverFfprobe(input.ffmpegPath ? { environment: { ...process.env, OMNIFLOW_FFMPEG_PATH: input.ffmpegPath } } : undefined)
      if (!probe) throw new Error('M4S_FFPROBE_REQUIRED')
      const first = await stage(input.networkTrackIds[0], 'first.m4s')
      const firstRole = await identifyM4sTrack(probe.path, first.filePath, input.signal)
      const second = await stage(input.networkTrackIds[1], 'second.m4s')
      const secondRole = await identifyM4sTrack(probe.path, second.filePath, input.signal)
      if (firstRole === secondRole) throw new Error('M4S_TRACKS_UNMATCHED')
      video = firstRole === 'video' ? first : second
      audio = firstRole === 'audio' ? first : second
    } else {
      video = await stage(input.videoId, 'video.mp4')
      audio = await stage(input.audioId, 'audio.m4a')
    }
    return await mergeEmbeddedBrowserResourceTracks({
      audio, ffmpegPath: input.ffmpegPath, outputPath: input.outputPath, signal: input.signal, video,
    })
  } finally {
    await Promise.all(leases.map(id => input.store.release(id)))
  }
}
