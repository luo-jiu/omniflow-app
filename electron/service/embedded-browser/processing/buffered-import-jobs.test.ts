import { EventEmitter } from 'node:events'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { WebContents } from 'electron'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import * as ownedTemp from '../../owned-temp-directory'
import { BufferedImportJobs } from './buffered-import-jobs'

class Sender extends EventEmitter { isDestroyed() { return false } }
const sender = () => new Sender() as unknown as WebContents
let root: string
let jobs: BufferedImportJobs
const contents = sender()
const other = sender()

async function write(directory: string) {
  const outputPath = path.join(directory, 'clip.mp4')
  await writeFile(outputPath, 'video')
  return { ok: true as const, stagingDirectory: directory, outputPath }
}
async function published(owner = contents) {
  const result = await jobs.stage(owner, write)
  if (!result.ok) throw Error('stage failed')
  return result
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'capture-cleanup-test-'))
  jobs = new BufferedImportJobs(() => root, () => root, () => root)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await jobs.dispose()
  await rm(root, { recursive: true, force: true })
})

it('keeps queued or retryable jobs in use and permits explicitly released media to be inspected and removed', async () => {
  const { outputPath, stagingDirectory } = await published()
  const protectedJob = await published()
  expect(await jobs.resolveOutput(other, outputPath)).toBeNull()
  expect(jobs.releaseForCleanup(other, stagingDirectory)).toBe(false)
  expect(await jobs.cleanup(other, stagingDirectory)).toBe(false)
  expect(await jobs.inspect()).toMatchObject({ count: 0, bytes: 0 })
  expect(await jobs.clear()).toEqual({ removedCount: 0, removedBytes: 0, failedCount: 0 })
  expect(jobs.releaseForCleanup(contents, stagingDirectory)).toBe(true)
  expect(await jobs.resolveOutput(contents, outputPath)).toBeTruthy()
  expect(await jobs.inspect()).toMatchObject({ count: 1, bytes: 5 })
  expect(await jobs.clear()).toEqual({ removedCount: 1, removedBytes: 5, failedCount: 0 })
  expect(await readFile(protectedJob.outputPath, 'utf8')).toBe('video')
  expect(await jobs.cleanup(contents, protectedJob.stagingDirectory)).toBe(true)
  expect(await readdir(path.dirname(stagingDirectory))).toEqual([])
})

it.each(['render-process-gone', 'did-navigate', 'destroyed'])('cleans a retired upload owner on %s while preserving the new document', async event => {
  const old = await published()
  const otherJob = await published(other)
  let started!: () => void, finish!: () => void
  const writing = new Promise<void>(resolve => { started = resolve })
  const unblock = new Promise<void>(resolve => { finish = resolve })
  const inFlight = jobs.stage(contents, async directory => {
    started()
    await unblock
    return write(directory)
  })
  await writing
  contents.emit(event as 'destroyed', {} as never)
  const next = await published()
  finish()
  expect(await inFlight).toMatchObject({ cancelled: true })
  expect((await readdir(path.dirname(old.stagingDirectory))).sort()).toEqual([otherJob, next].map(job => path.basename(job.stagingDirectory)).sort())
  await jobs.dispose()
  expect(await readdir(path.dirname(old.stagingDirectory))).toEqual([])
})

it('removes partially written exports after a thrown or unsuccessful write, even without a receipt', async () => {
  await expect(jobs.stage(contents, async directory => { await write(directory); throw Error('merge failed') })).rejects.toThrow('merge failed')
  await jobs.stage(contents, async directory => { await write(directory); return { ok: false, cancelled: true } })
  expect(await readdir(path.join(root, 'omniflow-buffered-imports'))).toEqual([])
})

it('only measures recognized legacy directories, ignores links and recovers abandoned captures on startup', async () => {
  const legacyImports = path.join(root, 'omniflow-import-staging')
  const oldJob = path.join(legacyImports, 'job-abc123')
  const oldWork = path.join(root, 'omniflow-mse-spool-aBc123')
  const oldLease = path.join(root, 'embedded-browser-output-leases', 'output-lease-ae77cf50-6af0-4d05-879f-9f3ab4939ebe')
  const staging = path.join(root, 'omniflow-buffered-imports')
  const dead = path.join(staging, 'capture-2147483646-abc123')
  const live = path.join(staging, 'capture-' + process.pid + '-bcd123')
  for (const dir of [oldJob, oldWork, oldLease, dead, live]) {
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, 'file'), 'keep')
  }
  await symlink(oldWork, path.join(legacyImports, 'job-bbb111'), 'junction')
  await symlink(live, path.join(oldWork, 'outside'), 'junction')
  await jobs.initialize()
  expect(await readdir(staging)).toEqual([path.basename(live)])
  expect(await jobs.inspect()).toEqual({ count: 0, bytes: 0, legacyCount: 1, legacyBytes: 4, legacyWorkCount: 2, legacyWorkBytes: 8 })
  expect(await jobs.nextLegacyWorkDirectory()).toBe(oldLease)
  expect(await jobs.nextLegacyWorkDirectory()).toBe(oldWork)
  expect(await jobs.clear()).toEqual({ removedCount: 0, removedBytes: 0, failedCount: 0 })
  for (const dir of [oldJob, oldWork, oldLease, live]) expect(await readFile(path.join(dir, 'file'), 'utf8')).toBe('keep')
})

it('continues exporting if a previous process’s orphan is busy during startup cleanup', async () => {
  const dir = path.join(root, 'omniflow-buffered-imports', 'capture-2147483646-abc123')
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'partial.mp4'), 'old')
  vi.spyOn(ownedTemp, 'sweepOrphanedTempDirectories').mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' }))
  await jobs.initialize()
  const current = await published()
  expect(await jobs.inspect()).toMatchObject({ count: 1, bytes: 3 })
  expect(await jobs.clear()).toMatchObject({ removedCount: 1, removedBytes: 3 })
  expect(await readFile(current.outputPath, 'utf8')).toBe('video')
})

it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)('keeps manual cleanup usable when legacy file sizes cannot be read', async () => {
  const oldJob = path.join(root, 'omniflow-import-staging', 'job-old123')
  await mkdir(oldJob, { recursive: true })
  await writeFile(path.join(oldJob, 'hidden.mp4'), 'legacy')
  await chmod(oldJob, 0)
  try {
    const result = await published()
    expect(jobs.releaseForCleanup(contents, result.stagingDirectory)).toBe(true)
    expect(await jobs.inspect()).toMatchObject({ count: 1, bytes: 5, legacyCount: 1, legacyBytes: 0, sizesIncomplete: true })
    expect(await jobs.clear()).toMatchObject({ removedCount: 1, removedBytes: 5 })
  } finally { await chmod(oldJob, 0o700) }
})
