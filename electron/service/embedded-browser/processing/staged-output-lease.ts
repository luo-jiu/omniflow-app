import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { runtimeLogger } from '../../../runtimeLogger'
import { createOwnedTempDirectory, releaseOwnedTempDirectory, sweepOrphanedTempDirectories } from '../../owned-temp-directory'

export type StagedOutputLeaseState = 'staged' | 'claimed'

let desktopOutputStore: StagedOutputLeaseStore | undefined
export function getDesktopMediaOutputStore(userDataDirectory: string) {
  return desktopOutputStore ??= new StagedOutputLeaseStore({ rootPath: path.join(userDataDirectory, 'embedded-browser-output-leases') })
}

export type StagedOutputLeaseMetadata = {
  fileName: string
  mimeType?: string
  purpose: string
  sizeBytes: number
}

export type StagedOutputLeaseSnapshot = {
  createdAt: number
  expiresAt: number
  fileName: string
  lastActivityAt: number
  leaseId: string
  mimeType?: string
  ownerTaskId: string
  purpose: string
  sizeBytes: number
  state: StagedOutputLeaseState
}

export type StagedOutputLeaseHandle = {
  leaseId: string
  metadata: StagedOutputLeaseMetadata
  path: string
}

export type StagedOutputLeaseClaim = {
  claimId: string
  leaseId: string
  metadata: StagedOutputLeaseMetadata
}

type StagedOutputLeaseRecord = StagedOutputLeaseSnapshot & {
  claimId?: string
  directory: string
  path: string
}

export type StagedOutputLeaseStoreOptions = {
  now?: () => number
  rootPath: string
  ttlMs?: number
}

const DEFAULT_TTL_MS = 30 * 60 * 1000
const DIRECTORY_PREFIX = 'owned-output-'

function normalizeText(value: unknown, fallback: string) {
  return String(value ?? '').trim() || fallback
}

function normalizeTtl(value: unknown) {
  const normalized = Number(value)
  return Number.isFinite(normalized) && normalized > 0 ? normalized : DEFAULT_TTL_MS
}

function normalizeSize(value: unknown) {
  const normalized = Number(value)
  return Number.isFinite(normalized) && normalized >= 0 ? normalized : 0
}

function sanitizeFileName(value: unknown) {
  const normalized = Array.from(String(value ?? ''), (character) => {
    const code = character.charCodeAt(0)
    return character === '/' || character === '\\' || code < 0x20 ? '_' : character
  }).join('').trim()
  return normalized && normalized !== '.' && normalized !== '..' ? normalized : 'output'
}

/** Main-only owner for temporary output paths and one delivery claim. */
export class StagedOutputLeaseStore {
  private readonly now: () => number

  private readonly rootPath: string

  private readonly ttlMs: number

  private readonly leases = new Map<string, StagedOutputLeaseRecord>()

  private readyPromise: Promise<void> | null = null

  constructor(options: StagedOutputLeaseStoreOptions) {
    this.now = options.now || Date.now
    this.rootPath = path.resolve(String(options.rootPath || '').trim())
    if (!String(options.rootPath || '').trim() || this.rootPath === path.parse(this.rootPath).root) {
      throw new Error('staged output lease rootPath 无效')
    }
    this.ttlMs = normalizeTtl(options.ttlMs)
  }

  /** Runs startup orphan cleanup once, before the first production lease is created. */
  async ensureReady() {
    if (!this.readyPromise) {
      this.readyPromise = this.quarantineOrphaned()
        .catch(error => runtimeLogger.warn('embedded browser output orphan cleanup failed', { error: String(error) }))
        .then(() => this.reapExpired())
        .then(() => undefined)
    }
    return this.readyPromise
  }

  async create(input: {
    fileName?: string
    mimeType?: string
    ownerTaskId: string
    purpose: string
    sizeBytes?: number
    ttlMs?: number
  }): Promise<StagedOutputLeaseHandle> {
    await this.ensureReady()
    const ownerTaskId = normalizeText(input.ownerTaskId, '')
    const purpose = normalizeText(input.purpose, '')
    if (!ownerTaskId || !purpose) {
      throw new Error('staged output lease 缺少 ownerTaskId 或 purpose')
    }
    const leaseId = `output-lease-${randomUUID()}`
    const fileName = sanitizeFileName(input.fileName)
    await mkdir(this.rootPath, { recursive: true })
    const directory = await createOwnedTempDirectory(this.rootPath, DIRECTORY_PREFIX)
    const leasePath = path.join(directory, fileName)
    const createdAt = this.now()
    const metadata: StagedOutputLeaseMetadata = {
      fileName,
      mimeType: normalizeText(input.mimeType, '') || undefined,
      purpose,
      sizeBytes: normalizeSize(input.sizeBytes),
    }
    this.leases.set(leaseId, {
      ...metadata,
      createdAt,
      directory,
      expiresAt: createdAt + normalizeTtl(input.ttlMs ?? this.ttlMs),
      lastActivityAt: createdAt,
      leaseId,
      ownerTaskId,
      path: leasePath,
      state: 'staged',
    })
    return { leaseId, metadata, path: leasePath }
  }

  get(leaseId: string, ownerTaskId?: string) {
    const record = this.getRecord(leaseId, ownerTaskId)
    return record ? this.toSnapshot(record) : null
  }

  resolvePath(leaseId: string, ownerTaskId: string) {
    return this.getRecord(leaseId, ownerTaskId)?.path || null
  }

  claim(leaseId: string, deliveryId: string): StagedOutputLeaseClaim | null {
    const record = this.getRecord(leaseId)
    const normalizedDeliveryId = normalizeText(deliveryId, '')
    if (!record || record.expiresAt <= this.now() || record.state !== 'staged' || !normalizedDeliveryId) {
      return null
    }
    record.claimId = `output-claim-${randomUUID()}`
    record.state = 'claimed'
    record.lastActivityAt = this.now()
    record.expiresAt = record.lastActivityAt + this.ttlMs
    return {
      claimId: record.claimId,
      leaseId: record.leaseId,
      metadata: this.toMetadata(record),
    }
  }

  touch(leaseId: string, claimId?: string) {
    const record = this.getRecord(leaseId)
    if (!record || (record.state === 'claimed' && record.claimId !== claimId)) {
      return false
    }
    record.lastActivityAt = this.now()
    record.expiresAt = record.lastActivityAt + this.ttlMs
    return true
  }

  async release(leaseId: string, claimId?: string) {
    const record = this.getRecord(leaseId)
    if (!record || (record.state === 'claimed' && record.claimId !== claimId)) {
      return false
    }
    this.leases.delete(record.leaseId)
    return releaseOwnedTempDirectory(record.directory).then(() => true, () => false)
  }

  async reapExpired() {
    const expired = Array.from(this.leases.values())
      .filter(record => record.expiresAt <= this.now())
    await Promise.all(expired.map(record => this.release(record.leaseId, record.claimId)))
    return expired.length
  }

  /** Releases every in-process lease during normal application shutdown. */
  async dispose() {
    await this.ensureReady()
    const activeLeases = Array.from(this.leases.values())
    await Promise.all(activeLeases.map(record => this.release(record.leaseId, record.claimId)))
  }

  /** Removes lease directories left by a previous process before any new lease is created. */
  async quarantineOrphaned() {
    if (this.leases.size > 0) {
      throw new Error('不能在活动 lease 存在时执行 staged output crash quarantine')
    }
    return sweepOrphanedTempDirectories(this.rootPath, [DIRECTORY_PREFIX])
  }

  getSnapshot() {
    return Array.from(this.leases.values()).map(record => this.toSnapshot(record))
  }

  private getRecord(leaseId: string, ownerTaskId?: string) {
    const normalizedLeaseId = String(leaseId || '').trim()
    const record = normalizedLeaseId ? this.leases.get(normalizedLeaseId) : undefined
    if (!record || (ownerTaskId !== undefined && record.ownerTaskId !== ownerTaskId)) {
      return null
    }
    return record
  }

  private toMetadata(record: StagedOutputLeaseRecord): StagedOutputLeaseMetadata {
    return {
      fileName: record.fileName,
      mimeType: record.mimeType,
      purpose: record.purpose,
      sizeBytes: record.sizeBytes,
    }
  }

  private toSnapshot(record: StagedOutputLeaseRecord): StagedOutputLeaseSnapshot {
    return {
      ...this.toMetadata(record),
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      lastActivityAt: record.lastActivityAt,
      leaseId: record.leaseId,
      ownerTaskId: record.ownerTaskId,
      state: record.state,
    }
  }
}
