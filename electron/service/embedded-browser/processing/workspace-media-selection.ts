import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { WorkspaceMediaFile, WorkspaceMediaSelectionRequest, WorkspaceMediaTrack } from '../contracts/media-selection'
import {
  AAC_192K_ENCODING_ARGS, MP4_COMPRESSION_ARGS, buildEmbeddedBrowserResourceMergeArgs, buildEmbeddedBrowserResourceTranscodeArgs,
  deriveEmbeddedBrowserMergedFileName, normalizeEmbeddedBrowserResourceTranscodeFormat,
  resolveEmbeddedBrowserFfmpegPath, type EmbeddedBrowserExtractedResourceFile,
} from '../../embeddedBrowserResourceMergeService'
import { defaultFfmpegTaskExecutor } from './ffmpeg-executor'
import { writeCompleteTrack } from './captured-network-track-merge'
import { publishStagedOutput } from './staged-output-publisher'
import type { StagedOutputLeaseStore } from './staged-output-lease'
import type { StreamingTransfer } from './streaming-transfer'

type CaptureFile = Extract<WorkspaceMediaFile, { source: 'capture' }>
export type WorkspaceCapturedInput = { name: string; response: Response } | { name: string; snapshot: EmbeddedBrowserExtractedResourceFile }

function validateInput(input: WorkspaceMediaFile) {
  if (input?.source === 'capture' && typeof input.tabId === 'string' && input.tabId && typeof input.resourceId === 'string' && input.resourceId) return
  if (input?.source === 'library' && Number.isSafeInteger(input.libraryId) && input.libraryId > 0 && typeof input.url === 'string' && typeof input.name === 'string' && input.name.trim()) {
    const url = URL.parse(input.url)
    if (url && (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return
  }
  throw new Error('INVALID_MEDIA_INPUT')
}

export function validateWorkspaceMediaSelection(request: WorkspaceMediaSelectionRequest) {
  if (!request || !['transcode', 'merge', 'extract', 'compress'].includes(request.operation)
    || (request.outputDirectoryPath !== undefined && (typeof request.outputDirectoryPath !== 'string' || !path.isAbsolute(request.outputDirectoryPath)))) {
    throw new Error('INVALID_MEDIA_SELECTION')
  }
  if (request.operation === 'transcode' && !normalizeEmbeddedBrowserResourceTranscodeFormat(request.outputFormat)) throw new Error('INVALID_MEDIA_FORMAT')
  if (request.operation === 'extract' && request.track !== 'audio' && request.track !== 'video') throw new Error('INVALID_MEDIA_TRACK')
  const inputs = request.operation === 'merge' ? [request.video, request.audio] : [request.file]
  inputs.forEach(validateInput)
  if (request.operation === 'merge' && inputs.every(input => input.source === 'capture')) throw new Error('INVALID_MEDIA_SELECTION')
  return inputs
}

async function extractMediaTrack(
  file: { path: string; inputArgs: string[] },
  track: WorkspaceMediaTrack,
  options: { ffmpegPath: string; outputPath: string; signal: AbortSignal },
) {
  // Uppercase V excludes attached pictures, thumbnails and cover art.
  const maps = track === 'audio' ? ['-map', '0:a:0', '-vn'] : ['-map', '0:V:0', '-an']
  const run = (codecArgs: readonly string[]) => defaultFfmpegTaskExecutor.execute({
    ...options,
    commandArgs: ['-y', ...file.inputArgs, '-i', file.path, ...maps, '-map_chapters', '-1',
      ...codecArgs, '-movflags', '+faststart', options.outputPath],
  })
  try {
    await run(track === 'audio' ? AAC_192K_ENCODING_ARGS : ['-c:v', 'copy'])
  } catch (error) {
    options.signal.throwIfAborted()
    const message = error instanceof Error ? error.message : ''
    if (/matches no streams|does not contain any stream/i.test(message)) {
      throw new Error(track === 'audio' ? 'MEDIA_AUDIO_TRACK_MISSING' : 'MEDIA_VIDEO_TRACK_MISSING')
    }
    // Preserve the selected video when MP4 can carry its codec. Only an
    // incompatible container/codec combination triggers a new encoding.
    if (track === 'video' && /could not find tag for codec|codec .*not (?:currently )?supported in container/i.test(message)) {
      await run(['-c:v', 'libx264'])
      return
    }
    throw error
  }
}

export async function processWorkspaceMediaSelection(request: WorkspaceMediaSelectionRequest, context: {
  getCapture: (input: CaptureFile, signal: AbortSignal) => Promise<WorkspaceCapturedInput>
  resolveOutput: (fileName: string) => string
  signal: AbortSignal
  store: StagedOutputLeaseStore
  taskId: string
  transfer: StreamingTransfer
}) {
  validateWorkspaceMediaSelection(request)
  const { signal, store, taskId } = context
  const leases: string[] = []
  // These actions consume self-contained media files. Do not let FFmpeg interpret
  // a downloaded file as another playlist, concat script, or network input.
  const inputArgs = ['-protocol_whitelist', 'file', '-format_whitelist',
    'mov,matroska,webm,mp3,wav,aac,flac,ogg,avi,asf,mpeg,mpegvideo,mpegts,flv,aiff,ape,amr,ac3,eac3,au,caf,dts,loas,m4v,h264,hevc,av1,obu,wavpack,tta,rm']

  async function prepare(input: WorkspaceMediaFile, tag: string) {
    signal.throwIfAborted()
    const content = input.source === 'capture' ? await context.getCapture(input, signal)
      : { name: input.name, response: await fetch(input.url, { signal, credentials: 'omit' }) }
    if ('snapshot' in content) {
      const snapshot = content.snapshot
      if (snapshot.mseSnapshotLeaseId) leases.push(snapshot.mseSnapshotLeaseId)
      if (snapshot.mseReinitialized && !snapshot.mseExportOffset) throw new Error('MSE_MULTIPLE_INITIALIZATIONS')
      if (snapshot.filePath) return { name: content.name, path: snapshot.filePath, inputArgs }
      if (!snapshot.base64) throw new Error('MSE_CAPTURE_EXPIRED')
    }
    let filePath: string
    try {
      signal.throwIfAborted()
      const lease = await store.create({ fileName: tag + '.media', ownerTaskId: taskId, purpose: 'workspace-media-input' })
      leases.push(lease.leaseId)
      filePath = lease.path
      if ('response' in content) await writeCompleteTrack(content.response, filePath, context.transfer, signal)
      else await writeFile(filePath, Buffer.from(content.snapshot.base64!, 'base64'), { signal })
    } catch (error) {
      if ('response' in content) await content.response.body?.cancel().catch(() => undefined)
      throw error
    }
    return { name: content.name, path: filePath, inputArgs }
  }

  try {
    const ffmpegPath = await resolveEmbeddedBrowserFfmpegPath()
    if (!ffmpegPath) throw new Error('FFmpeg unavailable')
    const file = await prepare(request.operation === 'merge' ? request.video : request.file, 'primary')
    const audio = request.operation === 'merge' ? await prepare(request.audio, 'audio') : null
    const outputFormat = request.operation === 'transcode' ? normalizeEmbeddedBrowserResourceTranscodeFormat(request.outputFormat)!
      : request.operation === 'extract' && request.track === 'audio' ? 'm4a' : 'mp4'
    const suffix = request.operation === 'extract' ? '-' + request.track : request.operation === 'compress' ? '-compressed' : ''
    const name = audio ? deriveEmbeddedBrowserMergedFileName(file.name, audio.name)
      : (path.parse(file.name).name || 'media') + suffix + '.' + outputFormat
    const targetPath = context.resolveOutput(name)
    signal.throwIfAborted()
    const result = await publishStagedOutput({
      store, ownerTaskId: taskId, purpose: 'workspace-media-selection', targetPath, uniqueName: true, fileName: path.basename(targetPath),
      write: async outputPath => {
        if (request.operation === 'extract') {
          await extractMediaTrack(file, request.track, { ffmpegPath, outputPath, signal })
        } else if (request.operation === 'compress') {
          const commandArgs = ['-y', ...file.inputArgs, '-i', file.path, ...MP4_COMPRESSION_ARGS, outputPath]
          await defaultFfmpegTaskExecutor.execute({ commandArgs, ffmpegPath, outputPath, signal })
        } else {
          const commandArgs = audio ? buildEmbeddedBrowserResourceMergeArgs({ audio, video: file, outputPath })
            : buildEmbeddedBrowserResourceTranscodeArgs({ input: file, outputFormat, outputPath })
          await defaultFfmpegTaskExecutor.execute({ commandArgs, ffmpegPath, outputPath, signal })
        }
        signal.throwIfAborted()
      },
    })
    return { ok: true, outputPath: result.outputPath }
  } finally {
    await Promise.allSettled(leases.map(id => store.release(id)))
  }
}
