import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { MseSpoolStore, mseSpoolFailureCode, writeMseSpoolSnapshot } from './mse-spool'

const temporaryDirectories = new Set<string>()

async function createTemporaryRoot() {
  const directoryPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-mse-test-'))
  temporaryDirectories.add(directoryPath)
  return directoryPath
}

afterEach(async () => {
  await Promise.all([...temporaryDirectories].map(directoryPath => (
    rm(directoryPath, { force: true, recursive: true })
  )))
  temporaryDirectories.clear()
})

describe('MSE spool store', () => {
  it('mse.lifecycle-cleanup', async () => {
    const temporaryRootPath = await createTemporaryRoot()
    const store = new MseSpoolStore({ temporaryRootPath })
    const first = await store.append({
      chunk: new Uint8Array([1, 2]),
      fileName: 'video.mp4',
      resourceKey: 'mse-stream:video',
      streamType: 'video',
      tabId: 'tab-a',
    })
    const second = await store.append({
      chunk: new Uint8Array([3]),
      fileName: 'audio.m4a',
      resourceKey: 'mse-stream:audio',
      streamType: 'audio',
      tabId: 'tab-b',
    })

    await store.clear({ tabId: 'tab-a' })
    await expect(access(first.filePath)).rejects.toThrow()
    await expect(readFile(second.filePath)).resolves.toEqual(Buffer.from([3]))
    expect(store.getSnapshot()).toEqual({
      fileCount: 1,
      reservedBytes: 0,
      totalBytes: 1,
    })

    await store.dispose()
    await expect(access(second.filePath)).rejects.toThrow()
    expect(store.getSnapshot()).toEqual({
      fileCount: 0,
      reservedBytes: 0,
      totalBytes: 0,
    })
  })

  it('mse.spool-budget-recovery', async () => {
    const temporaryRootPath = await createTemporaryRoot()
    const store = new MseSpoolStore({
      maxChunkBytes: 4,
      maxEntryBytes: 4,
      maxTotalBytes: 4,
      temporaryRootPath,
    })
    await store.append({
      chunk: new Uint8Array([1, 2, 3, 4]),
      resourceKey: 'mse-stream:full',
      tabId: 'tab-budget',
    })
    await expect(store.append({
      chunk: new Uint8Array([5]),
      resourceKey: 'mse-stream:blocked',
      tabId: 'tab-budget',
    })).rejects.toThrow('MSE_SPOOL_TOTAL_LIMIT')
    expect(store.getSnapshot()).toMatchObject({ totalBytes: 4 })

    await store.clear({ resourceKey: 'mse-stream:full', tabId: 'tab-budget' })
    const recovered = await store.append({
      chunk: new Uint8Array([5]),
      resourceKey: 'mse-stream:recovered',
      tabId: 'tab-budget',
    })
    await expect(readFile(recovered.filePath)).resolves.toEqual(Buffer.from([5]))
    expect(store.getSnapshot()).toEqual({
      fileCount: 1,
      reservedBytes: 0,
      totalBytes: 1,
    })
    await store.dispose()
  })

  it('reports the last contiguous committed byte count with each capture write failure', async () => {
    const store = new MseSpoolStore({ maxEntryBytes: 5, maxTotalBytes: 6, temporaryRootPath: await createTemporaryRoot() })
    const track = { tabId: 'test', resourceKey: 'mse-stream:a' }
    try {
      expect(await store.appendCapturedChunk({ ...track, offset: 0, chunk: Buffer.alloc(4) })).toBeUndefined()
      expect(await store.appendCapturedChunk({ ...track, offset: 4, chunk: Buffer.alloc(2) }))
        .toEqual({ code: 'MSE_SPOOL_TRACK_LIMIT', writtenBytes: 4 })
      expect(await store.appendCapturedChunk({ ...track, offset: 8, chunk: Buffer.alloc(1) }))
        .toEqual({ code: 'MSE_CAPTURE_INCOMPLETE', writtenBytes: 4 })
      expect(await store.appendCapturedChunk({ ...track, resourceKey: 'mse-stream:b', offset: 0, chunk: Buffer.alloc(3) }))
        .toEqual({ code: 'MSE_SPOOL_TOTAL_LIMIT', writtenBytes: 0 })
      expect(mseSpoolFailureCode(Object.assign(new Error(), { code: 'ENOSPC' }))).toBe('MSE_SPOOL_DISK_FULL')
      expect(mseSpoolFailureCode(Object.assign(new Error(), { code: 'EIO' }))).toBe('MSE_SPOOL_WRITE_FAILED')
    } finally { await store.dispose() }
  })

  it('rejects a gap in an append stream without shifting subsequent bytes into the missing range', async () => {
    const store = new MseSpoolStore({ temporaryRootPath: await createTemporaryRoot() })
    const track = { resourceKey: 'mse-stream:offsets', tabId: 'offsets' }
    try {
      const entry = await store.append({ ...track, offset: 0, chunk: Buffer.from('first') })
      await expect(store.append({ ...track, offset: 9, chunk: Buffer.from('third') })).rejects.toThrow('MSE_CAPTURE_INCOMPLETE')
      await expect(readFile(entry.filePath, 'utf8')).resolves.toBe('first')
      await store.append({ ...track, offset: 5, chunk: Buffer.from('next') })
      await expect(readFile(entry.filePath, 'utf8')).resolves.toBe('firstnext')
    } finally { await store.dispose() }
  })

  it('mse.last-segment-export-preserves-original-spool', async () => {
    const dir = await createTemporaryRoot()
    const store = new MseSpoolStore({ temporaryRootPath: dir })
    const track = { resourceKey: 'mse-stream:video', tabId: 'tab-header' }
    const prefix = Buffer.from('header1|media1|')
    const selected = Buffer.from('header2|media2|')
    const tail = Buffer.from('header3|media3')
    try {
      await store.append({ ...track, chunk: prefix })
      const snapshot = await store.append({ ...track, chunk: selected })
      await store.append({ ...track, chunk: Buffer.from('later append outside snapshot') })
      for (const offset of [0, prefix.length, snapshot.bytesWritten, snapshot.bytesWritten + 3]) {
        const destination = path.join(dir, `export-${offset}.mp4`)
        await writeMseSpoolSnapshot(snapshot.filePath, destination, snapshot.bytesWritten, tail, offset)
        expect(await readFile(destination)).toEqual(Buffer.concat([prefix, selected, tail]).subarray(offset))
      }
      expect(await readFile(snapshot.filePath)).toEqual(Buffer.concat([prefix, selected, Buffer.from('later append outside snapshot')]))
      await expect(writeMseSpoolSnapshot(snapshot.filePath, path.join(dir, 'short.mp4'), 999, tail, 4))
        .rejects.toThrow('MSE_CAPTURE_INCOMPLETE')
    } finally { await store.dispose() }
  })
})
