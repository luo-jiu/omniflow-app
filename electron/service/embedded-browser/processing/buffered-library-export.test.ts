import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { BufferedLibraryExports } from './buffered-library-export'
import { resolveTempImportStagingRoot } from '../../stagedFilePolicy'

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'buffered-export-test-')) })
afterEach(async () => rm(root, { recursive: true, force: true }))

const page = {}
const audio = { resourceKey: 'mse-stream:a', mseRevision: 3 }
const video = { resourceKey: 'mse-stream:v', mseRevision: 4 }
const ids = new Map([[audio.resourceKey, 'audio'], [video.resourceKey, 'video']])
const current = (id: string) => id === 'audio' ? audio.resourceKey : video.resourceKey

async function stage(owner: BufferedLibraryExports<object>, trim = false) {
  const result = await owner.stage(page, root, ids, async ({ directory, recordTracks }) => {
    const outputPath = path.join(directory, 'clip.mp4')
    await writeFile(outputPath, 'clip')
    recordTracks([audio, { ...video, mseExportOffset: trim ? 40 : 0 }])
    return { ok: true, outputPath }
  })
  if (!result.ok) throw Error('fixture export failed')
  return result
}

it('keeps the published pair until library delivery and consumes only its own receipt once', async () => {
  const owner = new BufferedLibraryExports()
  const result = await stage(owner)
  expect(await readFile(result.outputPath, 'utf8')).toBe('clip')
  expect(path.dirname(result.stagingDirectory)).toBe(resolveTempImportStagingRoot(root))
  expect(owner.settle({}, result.receiptId!, true, current)).toEqual([])
  expect(owner.settle(page, result.receiptId!, true, current)).toMatchObject([audio, video])
  expect(owner.settle(page, result.receiptId!, true, current)).toEqual([])
})

it('keeps original captures on cancellation, a page change, or a shortened export', async () => {
  const owner = new BufferedLibraryExports()
  const cancelled = await stage(owner)
  expect(owner.settle(page, cancelled.receiptId!, false, current)).toEqual([])
  const navigated = await stage(owner)
  expect(owner.settle(page, navigated.receiptId!, true, () => null)).toEqual([])
  expect((await stage(owner, true)).receiptId).toBeUndefined()
})

it('removes a partially written job when the exporter fails', async () => {
  const owner = new BufferedLibraryExports()
  await expect(owner.stage(page, root, ids, async ({ directory }) => {
    await writeFile(path.join(directory, 'partial'), 'partial')
    throw Error('failed')
  })).rejects.toThrow('failed')
  expect(await readdir(resolveTempImportStagingRoot(root))).toEqual([])
})
