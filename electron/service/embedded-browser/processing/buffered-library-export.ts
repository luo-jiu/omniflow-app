import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import type { BufferedLibraryExportResult } from '../contracts/captured-resource'
import type { EmbeddedBrowserExtractedResourceFile } from '../../embeddedBrowserResourceMergeService'
import { createTempImportJobDirectory } from '../../stagedFilePolicy'

export type SavedBufferedTrack = Pick<EmbeddedBrowserExtractedResourceFile, 'resourceKey' | 'mseRevision' | 'mseExportOffset'>
export type BufferedLibraryTarget = { directory: string; recordTracks: (tracks: SavedBufferedTrack[]) => void }

type TrackReceipt = SavedBufferedTrack & { resourceId: string }

export class BufferedLibraryExports<Owner extends object> {
  private readonly receipts = new WeakMap<Owner, Map<string, TrackReceipt[]>>()

  async stage(
    owner: Owner,
    tempPath: string,
    idsByKey: Map<string, string>,
    write: (target: BufferedLibraryTarget) => Promise<{ ok: boolean; outputPath?: string; error?: string; cancelled?: boolean }>,
  ): Promise<BufferedLibraryExportResult> {
    const directory = await createTempImportJobDirectory(tempPath)
    let published = false
    try {
      const tracks: TrackReceipt[] = []
      const result = await write({ directory, recordTracks: files => {
        for (const { resourceKey, mseRevision, mseExportOffset } of files) {
          const resourceId = resourceKey && idsByKey.get(resourceKey)
          if (resourceId) tracks.push({ resourceKey, resourceId, mseRevision, mseExportOffset })
        }
      } })
      if (!result.ok || !result.outputPath) return { ok: false, error: result.error, cancelled: result.cancelled }
      let receiptId: string | undefined
      if (tracks.length === idsByKey.size && tracks.every(track => !track.mseExportOffset && Number.isSafeInteger(track.mseRevision))) {
        const records = this.receipts.get(owner) ?? new Map<string, TrackReceipt[]>()
        receiptId = randomUUID()
        records.set(receiptId, tracks)
        this.receipts.set(owner, records)
      }
      published = true
      return { ok: true, outputPath: result.outputPath, stagingDirectory: directory, receiptId }
    } finally {
      if (!published) await rm(directory, { recursive: true, force: true })
    }
  }

  settle(owner: Owner, receiptId: string, imported: boolean, currentKey: (resourceId: string) => string | null) {
    const records = this.receipts.get(owner)
    const tracks = records?.get(receiptId)
    records?.delete(receiptId)
    return imported && tracks?.every(track => currentKey(track.resourceId) === track.resourceKey) ? tracks : []
  }
}
