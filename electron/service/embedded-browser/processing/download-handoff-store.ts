import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

export type DownloadHandoffPayload = {
  downloadId: string
  libraryId?: number
  error?: string
  fileName: string
  mimeType?: string
  pageUrl?: string
  receivedBytes: number
  state: 'completed'
  tabId?: string
  tempPath: string
  totalBytes: number
  url: string
}

type DownloadHandoffRecord = {
  accountScope?: string
  download: DownloadHandoffPayload
  urlHashes: string[]
  queuedAt: number
}

type PersistedDownloadHandoff = {
  items: DownloadHandoffRecord[]
  version: number
}

export type DownloadHandoffStoreOptions = {
  cleanup?: (tempPath: string) => Promise<unknown>
  journalPath: string
  maxAgeMs?: number
  now?: () => number
  stagingRootPath: string
}

const DOWNLOAD_HANDOFF_VERSION = 2
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000

function normalizeText(value: unknown) {
  return String(value ?? '').trim()
}

function normalizeByteCount(value: unknown) {
  const normalized = Number(value)
  return Number.isFinite(normalized) && normalized >= 0 ? normalized : null
}

function normalizePayload(value: unknown): DownloadHandoffPayload | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Partial<DownloadHandoffPayload>
  const downloadId = normalizeText(input.downloadId)
  const fileName = normalizeText(input.fileName)
  const tempPath = normalizeText(input.tempPath)
  const url = normalizeText(input.url)
  const receivedBytes = normalizeByteCount(input.receivedBytes)
  const totalBytes = normalizeByteCount(input.totalBytes)
  if (
    !downloadId
    || !fileName
    || !tempPath
    || !url
    || input.state !== 'completed'
    || receivedBytes === null
    || totalBytes === null
  ) {
    return null
  }
  return {
    downloadId,
    ...(Number.isSafeInteger(input.libraryId) && input.libraryId! > 0 ? { libraryId: input.libraryId } : {}),
    error: normalizeText(input.error) || undefined,
    fileName,
    mimeType: normalizeText(input.mimeType) || undefined,
    pageUrl: normalizeText(input.pageUrl) || undefined,
    receivedBytes,
    state: 'completed',
    tabId: normalizeText(input.tabId) || undefined,
    tempPath: path.resolve(tempPath),
    totalBytes,
    url,
  }
}

function isPathInside(filePath: string, directoryPath: string) {
  const resolvedFilePath = path.resolve(filePath)
  const resolvedDirectoryPath = path.resolve(directoryPath)
  return resolvedFilePath !== resolvedDirectoryPath
    && resolvedFilePath.startsWith(`${resolvedDirectoryPath}${path.sep}`)
}

function urlHash(url: string) {
  return createHash('sha256').update(url).digest('hex')
}

function safeSource(url: string) {
  try {
    const origin = new URL(url).origin
    if (origin !== 'null') return origin
  } catch {
    // Captured media may only provide an opaque source.
  }
  return 'about:blank'
}

function parseRecord(value: unknown, version: number): DownloadHandoffRecord | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Partial<DownloadHandoffRecord>
  const queuedAt = Number(input.queuedAt)
  if (!Number.isFinite(queuedAt) || queuedAt <= 0) {
    return null
  }
  const download = normalizePayload(input.download)
  if (!download) return null
  const urlHashes = version === 1 ? [urlHash(download.url)] : (Array.isArray(input.urlHashes)
    ? input.urlHashes.filter(hash => typeof hash === 'string' && /^[\da-f]{64}$/.test(hash)) : [])
  return { download, queuedAt, urlHashes, accountScope: typeof input.accountScope === 'string' ? input.accountScope : undefined }
}

/** Main-only durable handoff for completed browser outputs that outlive a renderer view. */
export class DownloadHandoffStore {
  private readonly cleanup?: (tempPath: string) => Promise<unknown>

  private readonly journalPath: string

  private readonly maxAgeMs: number

  private readonly now: () => number

  private readonly stagingRootPath: string

  private readonly records = new Map<string, DownloadHandoffRecord>()

  private readonly pendingRecords = new Map<string, DownloadHandoffRecord>()

  private readyPromise: Promise<void> | null = null

  private persistPromise: Promise<void> = Promise.resolve()

  constructor(options: DownloadHandoffStoreOptions) {
    const journalPath = normalizeText(options.journalPath)
    const stagingRootPath = normalizeText(options.stagingRootPath)
    if (!journalPath || !stagingRootPath) {
      throw new Error('download handoff store 路径无效')
    }
    this.cleanup = options.cleanup
    this.journalPath = path.resolve(journalPath)
    this.maxAgeMs = Number.isFinite(Number(options.maxAgeMs)) && Number(options.maxAgeMs) > 0
      ? Number(options.maxAgeMs)
      : DEFAULT_MAX_AGE_MS
    this.now = options.now || Date.now
    this.stagingRootPath = path.resolve(stagingRootPath)
  }

  async ensureReady() {
    if (!this.readyPromise) {
      this.readyPromise = this.initialize()
    }
    await this.readyPromise
    await this.flushPendingRecords()
  }

  record(payload: unknown, downloadUrls?: string[], accountScope?: string) {
    const download = normalizePayload(payload)
    if (!download || !isPathInside(download.tempPath, this.stagingRootPath)) {
      return false
    }
    const hashes = new Set((downloadUrls?.length ? downloadUrls : [download.url]).map(urlHash))
    const record = { download, accountScope, queuedAt: this.now(), urlHashes: [...hashes] }
    this.pendingRecords.set(download.downloadId, record)
    void this.ensureReady().then(() => this.persist()).catch(() => undefined)
    return record.queuedAt + this.maxAgeMs
  }

  async list(accountScope?: string) {
    await this.ensureReady()
    if (await this.pruneUnavailableRecords()) {
      await this.persist()
    }
    return [...this.records.values()].filter(record => !record.accountScope || record.accountScope === accountScope).map(record => ({
      ...record.download, expiresAt: record.queuedAt + this.maxAgeMs,
    }))
  }

  async matchesNavigation(tabId: string, url: string) {
    await this.ensureReady()
    const hash = urlHash(url)
    return [...this.records.values()].some(record => record.download.tabId === tabId
      && this.now() - record.queuedAt <= this.maxAgeMs && record.urlHashes.includes(hash))
  }

  async acknowledge(downloadId: string) {
    await this.ensureReady()
    const normalizedId = normalizeText(downloadId)
    const removed = this.records.delete(normalizedId) || this.pendingRecords.delete(normalizedId)
    if (removed) {
      await this.persist()
    }
    return removed
  }

  async flush() {
    await this.ensureReady()
    await this.persistPromise
  }

  private async initialize() {
    const requiresMigration = await this.load()
    if (await this.pruneUnavailableRecords() || requiresMigration) {
      await this.persist()
    }
  }

  private async load() {
    const raw = await readFile(this.journalPath, 'utf8').catch(() => null)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedDownloadHandoff>
      if ((parsed.version !== DOWNLOAD_HANDOFF_VERSION && parsed.version !== 1) || !Array.isArray(parsed.items)) return
      const version = parsed.version
      parsed.items.forEach((item) => {
        const record = parseRecord(item, version)
        if (!record || !isPathInside(record.download.tempPath, this.stagingRootPath)) return
        if (!this.records.has(record.download.downloadId)) {
          this.records.set(record.download.downloadId, record)
        }
      })
      return version === 1
    } catch {
      // A corrupt handoff journal is disposable; the staging TTL remains the final cleanup boundary.
    }
  }

  private async flushPendingRecords() {
    if (!this.pendingRecords.size) return
    this.pendingRecords.forEach((record, downloadId) => {
      this.records.set(downloadId, record)
    })
    this.pendingRecords.clear()
  }

  private async pruneUnavailableRecords() {
    const invalidRecords: DownloadHandoffRecord[] = []
    for (const [downloadId, record] of this.records) {
      const available = this.now() - record.queuedAt <= this.maxAgeMs
        && isPathInside(record.download.tempPath, this.stagingRootPath)
        && await stat(record.download.tempPath)
          .then(metadata => metadata.isFile())
          .catch(() => false)
      if (available) {
        continue
      }
      this.records.delete(downloadId)
      invalidRecords.push(record)
    }
    await Promise.all(invalidRecords.map(record => (
      this.cleanup?.(record.download.tempPath).catch(() => undefined)
    )))
    return invalidRecords.length
  }

  private persist() {
    this.persistPromise = this.persistPromise
      .catch(() => undefined)
      .then(async () => {
        await mkdir(path.dirname(this.journalPath), { recursive: true })
        const payload: PersistedDownloadHandoff = {
          items: [...this.records.values()].map(record => ({
            ...record,
            download: {
              ...record.download,
              url: safeSource(record.download.url),
              pageUrl: record.download.pageUrl && safeSource(record.download.pageUrl),
            },
          })),
          version: DOWNLOAD_HANDOFF_VERSION,
        }
        if (!payload.items.length) {
          await rm(this.journalPath, { force: true }).catch(() => undefined)
          return
        }
        const temporaryPath = `${this.journalPath}.${process.pid}.${randomUUID()}.tmp`
        try {
          await writeFile(temporaryPath, JSON.stringify(payload), 'utf8')
          await rename(temporaryPath, this.journalPath)
        } finally {
          await rm(temporaryPath, { force: true }).catch(() => undefined)
        }
      })
    return this.persistPromise
  }
}
