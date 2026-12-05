import { lstat, mkdir, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { app, type WebContents } from 'electron'
import { createOwnedTempDirectory, isOrphanedTempDirectory, releaseOwnedTempDirectory, sweepOrphanedTempDirectories } from '../../owned-temp-directory'
import { resolveTempImportStagingRoot } from '../../stagedFilePolicy'
import { runtimeLogger } from '../../../runtimeLogger'
import type { BufferedLibraryExportResult } from '../contracts/captured-resource'

const importPrefix = 'capture-'
const workPrefixes = ['omniflow-buffer-track-', 'omniflow-resource-merge-']
const uid = process.getuid?.()

async function metadata(file: string) {
  return lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
}

type Unreadable = () => void
const ignoreUnavailable = () => {}

async function matchedDirectories(root: string, accepts: (name: string) => boolean, unreadable: Unreadable) {
  const paths: string[] = []
  try {
    if (!(await metadata(root))?.isDirectory()) return paths
    for (const item of await readdir(root, { withFileTypes: true })) {
      if (!item.isDirectory() || !accepts(item.name)) continue
      const directory = path.join(root, item.name)
      const info = await metadata(directory).catch(() => { unreadable(); return undefined })
      if (info?.isDirectory() && (uid === undefined || info.uid === uid)) paths.push(directory)
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') unreadable()
  }
  return paths
}

async function byteSize(entry: string, unreadable: Unreadable): Promise<number> {
  let size = 0
  try {
    const info = await metadata(entry)
    if (info?.isFile()) return info.size
    if (info?.isDirectory()) {
      for (const name of await readdir(entry)) size += await byteSize(path.join(entry, name), unreadable)
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') unreadable()
  }
  return size
}

type DocumentOwner = { sender: WebContents; active: boolean; close: () => void }
type Job = { document: DocumentOwner; state: 'writing' | 'published' | 'released' }

export class BufferedImportJobs {
  private readonly owners = new Map<WebContents, DocumentOwner>()
  private readonly jobs = new Map<string, Job>()
  private readonly writing = new Set<Promise<BufferedLibraryExportResult>>()
  private readonly disposing = new Map<string, Promise<boolean>>()
  private lastLegacyWork?: string
  private startup?: Promise<void>
  private stopped = false

  constructor(
    private readonly temp: () => string,
    private readonly workTemp: () => string,
    private readonly userData: () => string,
  ) {}

  private get root() { return path.join(this.temp(), 'omniflow-buffered-imports') }
  private get leases() { return path.join(this.userData(), 'embedded-browser-output-leases') }

  initialize() {
    if (!this.startup) {
      this.startup = sweepOrphanedTempDirectories(this.root, [importPrefix]).then(() => undefined, () => {
        runtimeLogger.warn('An abandoned buffered capture import could not be removed at startup')
      })
    }
    return this.startup
  }

  private documentFor(sender: WebContents): DocumentOwner {
    const existing = this.owners.get(sender)
    if (existing) return existing
    const document = { sender, active: true, close: () => {
      document.active = false
      this.owners.delete(sender)
      sender.removeListener('destroyed', document.close)
      sender.removeListener('render-process-gone', document.close)
      sender.removeListener('did-navigate', document.close)
      for (const [directory, job] of this.jobs) {
        if (job.document === document && job.state !== 'writing') void this.removeJob(directory)
      }
    } }
    this.owners.set(sender, document)
    sender.once('destroyed', document.close)
    sender.once('render-process-gone', document.close)
    sender.once('did-navigate', document.close)
    return document
  }

  async stage(sender: WebContents, write: (directory: string) => Promise<BufferedLibraryExportResult>): Promise<BufferedLibraryExportResult> {
    if (this.stopped || sender.isDestroyed()) return { ok: false, cancelled: true }
    const document = this.documentFor(sender)
    const writeJob = async (): Promise<BufferedLibraryExportResult> => {
      void this.initialize()
      await mkdir(this.root, { recursive: true, mode: 0o700 })
      const root = await lstat(this.root)
      if (!root.isDirectory() || (uid !== undefined && root.uid !== uid)) throw new Error('Invalid capture staging directory')
      const directory = await createOwnedTempDirectory(this.root, importPrefix)
      const job: Job = { document, state: 'writing' }
      this.jobs.set(directory, job)
      try {
        if (!document.active) return { ok: false, cancelled: true }
        const result = await write(directory)
        if (!document.active) return { ok: false, cancelled: true }
        if (result.ok) job.state = 'published'
        return result
      } finally {
        if (job.state === 'writing') await this.removeJob(directory)
      }
    }
    const operation = writeJob()
    this.writing.add(operation)
    try { return await operation } finally { this.writing.delete(operation) }
  }

  releaseForCleanup(sender: WebContents, directory: string) {
    const job = this.jobs.get(directory)
    if (!job || !job.document.active || job.document.sender !== sender || job.state === 'writing') return false
    job.state = 'released'
    return true
  }

  async cleanup(sender: WebContents, directory: string) {
    return this.releaseForCleanup(sender, directory) && await this.removeJob(directory)
  }

  private async removeJob(directory: string) {
    const existing = this.disposing.get(directory)
    if (existing) return existing
    const job = this.jobs.get(directory)
    if (job) job.state = 'released'
    const remove = async () => {
      const parent = await metadata(path.dirname(directory))
      if (parent && !parent.isDirectory()) throw new Error('Capture staging root has changed')
      await releaseOwnedTempDirectory(directory)
    }
    const operation = remove().then(() => {
      this.jobs.delete(directory)
      return true
    }, () => {
      runtimeLogger.warn('Could not remove a buffered capture staging directory')
      return false
    })
    this.disposing.set(directory, operation)
    try { return await operation } finally { this.disposing.delete(directory) }
  }

  async resolveOutput(sender: WebContents, outputPath: string) {
    if (typeof outputPath !== 'string' || !path.isAbsolute(outputPath)) return null
    const directory = path.dirname(outputPath)
    const job = this.jobs.get(directory)
    if (!job || !job.document.active || job.document.sender !== sender || job.state === 'writing') return null
    if (!(await metadata(this.root))?.isDirectory() || !(await metadata(directory))?.isDirectory() || !(await metadata(outputPath))?.isFile()) return null
    const [root, file] = await Promise.all([realpath(this.root), realpath(outputPath)])
    return path.join(root, path.basename(directory), path.basename(outputPath)) === file ? file : null
  }

  async dispose() {
    this.stopped = true
    for (const owner of this.owners.values()) owner.close()
    await Promise.allSettled([...this.writing, ...this.disposing.values()])
  }

  private async cleanable(unreadable: Unreadable) {
    const [jobs, work, leases] = await Promise.all([
      matchedDirectories(this.root, name =>
        this.jobs.get(path.join(this.root, name))?.state === 'released' || isOrphanedTempDirectory(name, [importPrefix], this.root), unreadable),
      matchedDirectories(this.workTemp(), name => isOrphanedTempDirectory(name, workPrefixes, this.workTemp()), unreadable),
      matchedDirectories(this.leases, name => isOrphanedTempDirectory(name, ['owned-output-'], this.leases), unreadable),
    ])
    return [...jobs, ...work, ...leases]
  }

  async legacyImportDirectories(unreadable = ignoreUnavailable) {
    return matchedDirectories(resolveTempImportStagingRoot(this.temp()), name => /^job-[a-zA-Z0-9]{6}$/.test(name), unreadable)
  }

  async legacyWorkDirectories(unreadable = ignoreUnavailable) {
    const [work, leases] = await Promise.all([
      matchedDirectories(this.workTemp(), name => /^omniflow-(?:mse-spool|resource-merge)-[a-zA-Z0-9]{6}$/.test(name), unreadable),
      matchedDirectories(this.leases, name => /^output-lease-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(name), unreadable),
    ])
    return [...work, ...leases].sort()
  }

  async nextLegacyWorkDirectory() {
    const directories = await this.legacyWorkDirectories()
    this.lastLegacyWork = directories.find(directory => directory > (this.lastLegacyWork ?? '')) ?? directories[0]
    return this.lastLegacyWork
  }

  async inspect() {
    await this.startup
    let sizesIncomplete = false
    const unreadable = () => { sizesIncomplete = true }
    const [items, legacy, legacyWork] = await Promise.all([
      this.cleanable(unreadable), this.legacyImportDirectories(unreadable), this.legacyWorkDirectories(unreadable),
    ])
    const sum = async (directories: string[]) => {
      let bytes = 0
      for (const directory of directories) bytes += await byteSize(directory, unreadable)
      return bytes
    }
    const [bytes, legacyBytes, legacyWorkBytes] = await Promise.all([sum(items), sum(legacy), sum(legacyWork)])
    return { count: items.length, bytes, legacyCount: legacy.length, legacyBytes,
      legacyWorkCount: legacyWork.length, legacyWorkBytes, ...(sizesIncomplete ? { sizesIncomplete: true } : {}) }
  }

  async clear() {
    await this.startup
    let removedCount = 0
    let removedBytes = 0
    let failedCount = 0
    for (const directory of await this.cleanable(() => { failedCount++ })) {
      try {
        if (this.disposing.has(directory)) continue
        const info = await metadata(directory)
        if (!info?.isDirectory() || (uid !== undefined && info.uid !== uid)) continue
        const size = await byteSize(directory, ignoreUnavailable)
        const removed = await this.removeJob(directory)
        if (removed) {
          removedCount++
          removedBytes += size
        } else {
          failedCount++
        }
      } catch { failedCount++ }
    }
    return { removedCount, removedBytes, failedCount }
  }
}

export const bufferedImportJobs = new BufferedImportJobs(() => app.getPath('temp'), os.tmpdir, () => app.getPath('userData'))
