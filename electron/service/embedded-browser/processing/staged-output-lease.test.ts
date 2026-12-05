import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { StagedOutputLeaseStore } from './staged-output-lease'

async function createStore(now: () => number) {
  const rootPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-output-lease-test-'))
  return {
    rootPath,
    store: new StagedOutputLeaseStore({ now, rootPath, ttlMs: 100 }),
  }
}

function exitedOwnerDirectory(root: string) {
  const child = spawnSync(process.execPath, ['-e', ''], { timeout: 5_000 })
  expect(child.status).toBe(0)
  return path.join(root, `owned-output-${child.pid}-abc123`)
}

describe('StagedOutputLeaseStore', () => {
  it('creates an owner-scoped path and permits one delivery claim', async () => {
    const harness = await createStore(() => 1_000)
    try {
      const lease = await harness.store.create({
        fileName: '../video.mp4',
        mimeType: 'video/mp4',
        ownerTaskId: 'task-1',
        purpose: 'library-delivery',
      })
      await writeFile(lease.path, 'payload')

      expect(path.dirname(path.dirname(lease.path))).toBe(harness.rootPath)
      expect(path.basename(path.dirname(lease.path))).toMatch(new RegExp(`^owned-output-${process.pid}-[a-zA-Z0-9]{6}$`))
      expect(harness.store.resolvePath(lease.leaseId, 'other-task')).toBeNull()
      expect(harness.store.getSnapshot()[0]).toMatchObject({
        fileName: '.._video.mp4',
        ownerTaskId: 'task-1',
        state: 'staged',
      })

      const claim = harness.store.claim(lease.leaseId, 'delivery-1')
      expect(claim).toMatchObject({ leaseId: lease.leaseId, metadata: { fileName: '.._video.mp4' } })
      expect(harness.store.claim(lease.leaseId, 'delivery-2')).toBeNull()
      expect(harness.store.touch(lease.leaseId, claim!.claimId)).toBe(true)
      expect(harness.store.touch(lease.leaseId, 'wrong-claim')).toBe(false)
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })

  it('reaps expired staged and claimed files without exposing their paths in snapshots', async () => {
    let now = 1_000
    const harness = await createStore(() => now)
    try {
      const staged = await harness.store.create({
        fileName: 'staged.bin',
        ownerTaskId: 'task-1',
        purpose: 'local-save',
      })
      const claimed = await harness.store.create({
        fileName: 'claimed.bin',
        ownerTaskId: 'task-2',
        purpose: 'external-tool',
      })
      harness.store.claim(claimed.leaseId, 'delivery-1')
      await Promise.all([
        writeFile(staged.path, 'staged'),
        writeFile(claimed.path, 'claimed'),
      ])
      now = 1_101

      expect(harness.store.getSnapshot().every(snapshot => !('path' in snapshot))).toBe(true)
      await expect(harness.store.reapExpired()).resolves.toBe(2)
      await expect(readFile(staged.path)).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(readFile(claimed.path)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(harness.store.getSnapshot()).toEqual([])
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })

  it('requires the claim token to release a claimed output', async () => {
    const harness = await createStore(() => 1_000)
    try {
      const lease = await harness.store.create({
        fileName: 'output.bin',
        ownerTaskId: 'task-1',
        purpose: 'library-delivery',
      })
      const claim = harness.store.claim(lease.leaseId, 'delivery-1')
      await writeFile(lease.path, 'payload')

      await expect(harness.store.release(lease.leaseId, 'wrong-claim')).resolves.toBe(false)
      await expect(harness.store.release(lease.leaseId, claim!.claimId)).resolves.toBe(true)
      await expect(readFile(lease.path)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })

  it('quarantines orphaned lease directories without touching unknown entries', async () => {
    const harness = await createStore(() => 1_000)
    const orphanPath = exitedOwnerDirectory(harness.rootPath)
    const unknownPath = path.join(harness.rootPath, 'keep-me')
    try {
      await mkdir(orphanPath, { recursive: true })
      await writeFile(path.join(orphanPath, 'payload'), 'crashed')
      await mkdir(unknownPath, { recursive: true })
      await writeFile(path.join(unknownPath, 'payload'), 'keep')

      await expect(harness.store.quarantineOrphaned()).resolves.toBe(1)
      await expect(readdir(harness.rootPath)).resolves.toEqual(['keep-me'])
      await expect(readFile(path.join(unknownPath, 'payload'), 'utf8')).resolves.toBe('keep')
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })

  it('waits for startup quarantine before creating the first lease', async () => {
    const harness = await createStore(() => 1_000)
    const orphanPath = exitedOwnerDirectory(harness.rootPath)
    try {
      await mkdir(orphanPath, { recursive: true })
      await writeFile(path.join(orphanPath, 'payload'), 'crashed')

      const lease = await harness.store.create({
        ownerTaskId: 'task-first-create',
        purpose: 'library-delivery',
      })

      await expect(readFile(orphanPath)).rejects.toMatchObject({ code: 'ENOENT' })
      await harness.store.release(lease.leaseId)
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })

  it('rejects crash quarantine while an in-process lease is active', async () => {
    const harness = await createStore(() => 1_000)
    try {
      await harness.store.create({
        fileName: 'active.bin',
        ownerTaskId: 'task-1',
        purpose: 'library-delivery',
      })
      await expect(harness.store.quarantineOrphaned()).rejects.toThrow('活动 lease')
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })

  it('can create and release new output when startup cleanup hits a busy directory', async () => {
    const harness = await createStore(() => 1_000)
    try {
      vi.spyOn(harness.store, 'quarantineOrphaned').mockRejectedValueOnce(new Error('busy'))
      const lease = await harness.store.create({ ownerTaskId: 'new-task', purpose: 'library-delivery' })
      await writeFile(lease.path, 'new')
      await expect(harness.store.release(lease.leaseId)).resolves.toBe(true)
      await expect(readdir(harness.rootPath)).resolves.toEqual([])
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })

  it('retains a live controller’s lease during initialization of a second controller', async () => {
    const harness = await createStore(() => 1_000)
    const other = new StagedOutputLeaseStore({ rootPath: harness.rootPath })
    try {
      const input = { fileName: 'video.mp4', purpose: 'mse-snapshot', ownerTaskId: 'first-window' }
      const live = await harness.store.create(input)
      await writeFile(live.path, 'playing')
      const second = await other.create({ ...input, fileName: '.', ownerTaskId: 'second-window' })
      expect(second.metadata.fileName).toBe('output')
      await other.dispose()
      expect(await readFile(live.path, 'utf8')).toBe('playing')
    } finally {
      await harness.store.dispose()
      await rm(harness.rootPath, { recursive: true, force: true })
    }
  })

  it('releases active leases during normal shutdown', async () => {
    const harness = await createStore(() => 1_000)
    try {
      const staged = await harness.store.create({
        fileName: 'staged.bin',
        ownerTaskId: 'task-1',
        purpose: 'library-delivery',
      })
      const claimed = await harness.store.create({
        fileName: 'claimed.bin',
        ownerTaskId: 'task-2',
        purpose: 'external-tool',
      })
      const claim = harness.store.claim(claimed.leaseId, 'delivery-1')
      await Promise.all([
        writeFile(staged.path, 'staged'),
        writeFile(claimed.path, 'claimed'),
      ])

      await expect(harness.store.dispose()).resolves.toBeUndefined()
      await expect(readFile(staged.path)).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(readFile(claimed.path)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(claim).not.toBeNull()
      expect(harness.store.getSnapshot()).toEqual([])
      await expect(harness.store.dispose()).resolves.toBeUndefined()
    } finally {
      await rm(harness.rootPath, { force: true, recursive: true })
    }
  })
})
