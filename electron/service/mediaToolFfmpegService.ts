import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import { resolveEmbeddedBrowserFfmpegPath } from './embeddedBrowserResourceMergeService'
import { defaultFfmpegTaskExecutor } from './embedded-browser/processing/ffmpeg-executor'
import { getDesktopMediaOutputStore } from './embedded-browser/processing/staged-output-lease'
import { publishStagedOutput } from './embedded-browser/processing/staged-output-publisher'

export type MediaToolOperation = 'extract-audio' | 'compress-video'

export type MediaToolProcessFileRequest = {
  ffmpegPath?: string
  inputFileName?: string
  inputUrl: string
  operation: MediaToolOperation
  outputDirectoryPath?: string
}

export type MediaToolProcessFileResponse = {
  commandArgs?: string[]
  error?: string
  ffmpegPath?: string
  ok: boolean
  outputPath?: string
}

function isMediaToolOperation(input: unknown): input is MediaToolOperation {
  return input === 'extract-audio' || input === 'compress-video'
}

function sanitizeFileName(input: string) {
  const normalized = String(input || '').trim().replace(/[\\/:*?"<>|]+/g, '_')
  return normalized || 'media'
}

function deriveOutputFileName(inputFileName: string | undefined, operation: MediaToolOperation) {
  const parsed = path.parse(sanitizeFileName(inputFileName || 'media'))
  const baseName = parsed.name || 'media'
  if (operation === 'extract-audio') {
    return `${baseName}-audio.m4a`
  }
  return `${baseName}-compressed.mp4`
}

function buildMediaToolArgs(request: {
  inputUrl: string
  operation: MediaToolOperation
  outputPath: string
}) {
  if (request.operation === 'extract-audio') {
    return [
      '-y',
      '-i',
      request.inputUrl,
      '-vn',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      request.outputPath,
    ]
  }

  return [
    '-y',
    '-i',
    request.inputUrl,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '28',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    request.outputPath,
  ]
}

export async function processMediaToolFile(
  request: MediaToolProcessFileRequest,
  signal?: AbortSignal,
  taskId: string = randomUUID(),
): Promise<MediaToolProcessFileResponse> {
  const inputUrl = String(request.inputUrl || '').trim()
  if (!inputUrl) {
    return { ok: false, error: '缺少输入文件地址' }
  }
  if (!isMediaToolOperation(request.operation)) {
    return { ok: false, error: '未知的媒体处理操作' }
  }

  const ffmpegPath = await resolveEmbeddedBrowserFfmpegPath(request.ffmpegPath)
  if (!ffmpegPath) {
    return { ok: false, error: '未找到可用的 ffmpeg，可在系统环境变量里配置，或确认 /opt/homebrew/bin/ffmpeg 可执行' }
  }

  const outputDirectoryPath = path.resolve(
    String(request.outputDirectoryPath || '').trim() || app.getPath('downloads'),
  )
  const fileName = deriveOutputFileName(request.inputFileName, request.operation)
  const outputPath = path.join(outputDirectoryPath, fileName)
  let commandArgs: string[] = []

  try {
    const published = await publishStagedOutput({
      fileName, ownerTaskId: taskId, purpose: 'workspace-library-media', targetPath: outputPath, uniqueName: true,
      store: getDesktopMediaOutputStore(app.getPath('userData')),
      write: async stagedPath => {
        commandArgs = buildMediaToolArgs({ inputUrl, operation: request.operation, outputPath: stagedPath })
        await defaultFfmpegTaskExecutor.execute({ commandArgs, ffmpegPath, outputPath: stagedPath, signal })
        signal?.throwIfAborted()
      },
    })
    return {
      commandArgs,
      ffmpegPath,
      ok: true,
      outputPath: published.outputPath,
    }
  } catch (error) {
    return {
      commandArgs,
      error: error instanceof Error ? error.message : String(error),
      ffmpegPath,
      ok: false,
      outputPath,
    }
  }
}
