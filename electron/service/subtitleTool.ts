import { spawn } from 'node:child_process'
import { lstat, stat } from 'node:fs/promises'
import path from 'node:path'
import { app, type WebContents } from 'electron'
import { MAX_SUBTITLE_TOOL_BYTES, type SubtitleToolRequest, type SubtitleToolResult } from '../../src/shared/subtitle-tool'
import type { EmbeddedSubtitleTrack } from '../../src/shared/video-tracks'
import { resolveDesktopFfprobePath } from '../platform/mediaExecutable'
import { getDesktopMediaOutputStore } from './embedded-browser/processing/staged-output-lease'
import { publishStagedOutput } from './embedded-browser/processing/staged-output-publisher'
import { discoverFfmpeg } from './ffmpegRuntime'
import { openVideoTrackInput } from './video-track-input'
import { probeVideoTracks } from './video-tracks'

export function validSubtitleToolRequest(value: unknown): value is SubtitleToolRequest {
  const request = value as SubtitleToolRequest
  if (!request || typeof request.taskId !== 'string' || !/^[\w-]{1,100}$/.test(request.taskId)
    || !Number.isSafeInteger(request.libraryId) || request.libraryId < 1
    || typeof request.fileName !== 'string' || !request.fileName || request.fileName.length > 1024
    || /[\\/]/.test(request.fileName) || [...request.fileName].some(c => c.charCodeAt(0) < 32)
    || typeof request.url !== 'string' || !request.url || request.url.length > 32_768) return false
  if (request.operation === 'extract') return Number.isSafeInteger(request.streamIndex) && request.streamIndex >= 0
  return request.operation === 'add' && ['srt', 'vtt', 'ass', 'ssa'].includes(request.format)
    && typeof request.text === 'string' && request.text.length <= MAX_SUBTITLE_TOOL_BYTES
    && Buffer.byteLength(request.text) <= MAX_SUBTITLE_TOOL_BYTES && !request.text.includes('\0')
    && (request.format === 'ass' || request.format === 'ssa'
      ? /^Dialogue\s*:[^\r\n]+/im.test(request.text)
      : /\d:\d\d[,.]\d+\s*-->\s*\d+:/.test(request.text))
    && (request.language === undefined || (typeof request.language === 'string' && /^[a-z]{3}$/i.test(request.language)))
}

export function subtitleToolArgs(
  request: SubtitleToolRequest, input: string[], tracks: EmbeddedSubtitleTrack[], output: string,
) {
  const args = ['-nostdin', '-hide_banner', '-v', 'error', '-xerror', '-n', '-max_alloc', '67108864', '-max_streams', '1000', ...input]
  if (request.operation === 'extract') {
    const track = tracks.find(item => item.index === request.streamIndex && item.supported)
    if (!track) throw new Error('INVALID_SUBTITLE_TRACK')
    return [...args, '-map', '0:' + track.index, '-c:s', 'srt', '-f', 'srt', output]
  }
  const demuxer = { srt: 'srt', vtt: 'webvtt', ass: 'ass', ssa: 'ass' }[request.format]
  // Names, source paths and arbitrary FFmpeg options are never accepted as an input.
  args.push('-protocol_whitelist', 'pipe', '-f', demuxer, '-i', 'pipe:0',
    '-map', '0:v', '-map', '0:a?', '-map', '0:s?', '-map', '0:t?', '-map', '1:s:0',
    '-map_metadata', '0', '-map_chapters', '0', '-c', 'copy')
  // MOV timed text cannot be copied into Matroska. Preserve ASS styling and
  // bitmap subtitles by copying the other original subtitle streams verbatim.
  tracks.forEach((track, index) => {
    if (track.codec === 'mov_text' || track.codec === 'text') args.push('-c:s:' + index, 'srt')
  })
  const added = 's:' + tracks.length
  if (demuxer === 'webvtt') args.push('-c:' + added, 'srt')
  if (request.language) args.push('-metadata:s:' + added, 'language=' + request.language.toLowerCase())
  return [...args, '-disposition:' + added, '0', '-f', 'matroska', output]
}

async function writeOutput(binary: string, args: string[], text: string | undefined, signal: AbortSignal) {
  signal.throwIfAborted()
  // Feed the selected subtitle directly through stdin and discard diagnostics
  // that can contain sensitive input references. Wait for close before cleanup.
  const child = spawn(binary, args, {
    shell: false, windowsHide: true, signal, killSignal: 'SIGKILL', timeout: 1_800_000, stdio: ['pipe', 'ignore', 'ignore'],
    env: { ...process.env, no_proxy: '127.0.0.1', NO_PROXY: '127.0.0.1' },
  })
  let failed = false
  const closed = new Promise<boolean>(resolve => {
    child.once('error', () => { failed = true })
    child.stdin.on('error', () => { failed = true })
    child.once('close', code => resolve(!failed && code === 0))
  })
  if (text) child.stdin.end(text)
  else child.stdin.end()
  if (!await closed) throw new Error('SUBTITLE_EXPORT_FAILED')
  signal.throwIfAborted()
}

export async function saveVideoSubtitle(
  owner: WebContents, request: SubtitleToolRequest, targetPath: string, signal: AbortSignal, taskId: string,
): Promise<SubtitleToolResult> {
  const ext = request.operation === 'extract' ? '.srt' : '.mkv'
  if (!path.isAbsolute(targetPath) || path.extname(targetPath).toLowerCase() !== ext) return { status: 'failed' }
  const existing = await lstat(targetPath).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (existing) return { status: 'exists' }
  const [ffmpeg, ffprobe] = await Promise.all([discoverFfmpeg(), resolveDesktopFfprobePath()])
  if (!ffmpeg || !ffprobe) return { status: 'unavailable' }
  const { url, libraryId } = request
  const { subtitles } = await probeVideoTracks(owner, url, libraryId, signal)
  const input = await openVideoTrackInput(owner, url, libraryId, signal)
  try {
    const output = await publishStagedOutput({
      store: getDesktopMediaOutputStore(app.getPath('userData')), ownerTaskId: taskId,
      purpose: 'workspace-subtitles', targetPath, uniqueName: true, fileName: 'output' + ext,
      write: async stagedPath => {
        const args = subtitleToolArgs(request, input.args, subtitles, stagedPath)
        await writeOutput(ffmpeg.path, args, request.operation === 'add' ? request.text : undefined, input.signal)
        const staged = await stat(stagedPath)
        if (!staged.isFile() || !staged.size) throw new Error('EMPTY_SUBTITLE_OUTPUT')
        input.signal.throwIfAborted()
      },
    })
    return { status: 'saved', fileName: path.basename(output.outputPath) }
  } finally {
    input.release()
  }
}
