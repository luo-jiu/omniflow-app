import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, mkdir, open, rm, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import type { NativeDownloadSessionPayload } from './native-download-session'

type CaptureFile = Pick<NativeDownloadSessionPayload, 'downloadId' | 'tabId' | 'url' | 'fileName' | 'mimeType'>
export type CaptureSaveOutput = Awaited<ReturnType<CaptureSaveOutputs['reserve']>>

async function saveLocalFile(source: string, directory: string, fileName: string, signal: AbortSignal) {
  const parsed = path.parse(fileName)
  await mkdir(directory, { recursive: true })
  for (let suffix = 0; ; suffix++) {
    signal.throwIfAborted()
    const target = path.join(directory, suffix ? `${parsed.name} (${suffix})${parsed.ext}` : fileName)
    try {
      // An exclusive create at publication time also protects files added while a retry is waiting.
      try {
        await link(source, target)
      } catch (error) {
        if (!['EXDEV', 'ENOTSUP', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
        const handle = await open(target, 'wx')
        const created = await handle.stat()
        try {
          await pipeline(createReadStream(source), handle.createWriteStream(), { signal })
        } catch (copyError) {
          await handle.close()
          const current = await stat(target).catch(() => undefined)
          if (current?.ino === created.ino && current.dev === created.dev) await rm(target, { force: true })
          throw copyError
        } finally {
          await handle.close()
        }
      }
      return target
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** The native handoff owns a library output from completion until import or expiry. */
export class CaptureSaveOutputs {
  private readonly jobs = new Map<string, { tabId?: string, controller: AbortController }>()
  readonly active = new Map<string, NativeDownloadSessionPayload>()

  constructor(
    private readonly stagingRoot: () => string,
    private readonly publish: (event: NativeDownloadSessionPayload) => void,
  ) {}

  cancel(id: string) {
    const job = this.jobs.get(id)
    job?.controller.abort()
    return job?.tabId
  }

  cancelTab(tabId: string) {
    for (const job of this.jobs.values()) if (job.tabId === tabId) job.controller.abort()
  }

  async reserve(file: CaptureFile, localDirectory: string | undefined) {
    if (localDirectory !== undefined && (!localDirectory || !path.isAbsolute(localDirectory))) throw new Error('HLS_INVALID_DESTINATION')
    if (this.jobs.has(file.downloadId) || !file.fileName || file.fileName !== path.basename(file.fileName)
      || file.fileName === '.' || file.fileName === '..') throw new Error('HLS_INVALID_DESTINATION')
    const controller = new AbortController()
    this.jobs.set(file.downloadId, { tabId: file.tabId, controller })
    const base = { ...file, receivedBytes: 0, totalBytes: 0 }
    this.active.set(file.downloadId, { ...base, state: 'started' })
    const directory = this.stagingRoot()
    const outputPath = path.join(directory, randomUUID() + path.extname(file.fileName))
    try {
      this.publish({ ...base, state: 'started' })
      await mkdir(directory, { recursive: true })
      controller.signal.throwIfAborted()
    } catch (error) {
      this.jobs.delete(file.downloadId)
      this.active.delete(file.downloadId)
      this.publish({ ...base, error: error instanceof Error ? error.message : String(error),
        state: controller.signal.aborted ? 'cancelled' : 'failed' })
      throw error
    }
    let handoffPublished = false
    let lastProgressAt = -Infinity
    return {
      requestId: file.downloadId, signal: controller.signal, fileName: file.fileName,
      path: outputPath, internal: localDirectory === undefined,
      get handoffPublished() { return handoffPublished },
      streamReady: (totalBytes: number) => {
        // A live body is single-use. Never persist or replay this offer in a snapshot.
        this.publish({ ...base, totalBytes, state: 'progress', streamReady: true })
      },
      progress: (receivedBytes: number, totalBytes: number) => {
        const now = Date.now()
        if (receivedBytes !== totalBytes && now - lastProgressAt < 160) return
        lastProgressAt = now
        const event = { ...base, receivedBytes, totalBytes, state: 'progress' as const }
        this.active.set(file.downloadId, event)
        this.publish(event)
      },
      deliver: async () => {
        const { size } = await stat(outputPath)
        controller.signal.throwIfAborted()
        const destination = localDirectory === undefined ? outputPath : await saveLocalFile(outputPath, localDirectory, file.fileName, controller.signal)
        this.publish({ ...base, receivedBytes: size, totalBytes: size, state: 'completed',
          fileName: localDirectory === undefined ? file.fileName : path.basename(destination),
          tempPath: localDirectory === undefined ? outputPath : undefined })
        handoffPublished = localDirectory === undefined
        if (localDirectory !== undefined) await rm(outputPath, { force: true }).catch(() => undefined)
        return destination
      },
      failed: (error?: string, cancelled?: boolean) => {
        this.publish({ ...(this.active.get(file.downloadId) ?? base), state: cancelled ? 'cancelled' : 'failed', error })
      },
      release: () => {
        controller.abort()
        this.jobs.delete(file.downloadId)
        this.active.delete(file.downloadId)
      },
      suspend: () => { this.active.delete(file.downloadId) },
      resume: () => { this.active.set(file.downloadId, { ...base, state: 'progress' }) },
      cleanupUnpublished: () => rm(outputPath, { force: true }),
    }
  }
}
