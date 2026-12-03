import { mergeEmbeddedBrowserResourceTracks, type EmbeddedBrowserExtractedResourceFile } from '../../embeddedBrowserResourceMergeService'
import type { CapturedResourceAccessService } from '../integrations/captured-resource-access'
import type { StagedOutputLeaseStore } from './staged-output-lease'
import type { StreamingTransfer } from './streaming-transfer'

/** Download each selected track via its original tab grant before passing local files to FFmpeg. */
export async function mergeCapturedNetworkTracks(input: {
  access: Pick<CapturedResourceAccessService, 'fetch'>
  audioId: string
  ffmpegPath?: string
  outputPath: string
  signal: AbortSignal
  store: StagedOutputLeaseStore
  tabId: string
  taskId: string
  transfer: StreamingTransfer
  videoId: string
}) {
  const leases: string[] = []
  const stage = async (resourceId: string, streamType: 'audio' | 'video'): Promise<EmbeddedBrowserExtractedResourceFile> => {
    input.signal.throwIfAborted()
    const fileName = streamType === 'audio' ? 'audio.m4a' : 'video.mp4'
    const lease = await input.store.create({ ownerTaskId: input.taskId, purpose: 'capture-merge-input', fileName })
    leases.push(lease.leaseId)
    const track = await input.access.fetch({ purpose: 'resource-download', resourceId, signal: input.signal, tabId: input.tabId })
    await input.transfer.writeResponse(track.response, lease.path, { signal: input.signal })
    return { fileName, filePath: lease.path, mimeType: track.resource.mimeType, streamType }
  }
  try {
    const video = await stage(input.videoId, 'video')
    const audio = await stage(input.audioId, 'audio')
    return await mergeEmbeddedBrowserResourceTracks({
      audio, ffmpegPath: input.ffmpegPath, outputPath: input.outputPath, signal: input.signal, video,
    })
  } finally {
    await Promise.all(leases.map(id => input.store.release(id)))
  }
}
