import { link, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CaptureSaveOutputs } from './capture-save-output'

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, link: vi.fn(fs.link) }
})

describe('captured output delivery', () => {
  let root: string
  const file = { downloadId: 'job', tabId: 'tab', fileName: 'clip.mp4', mimeType: 'video/mp4', url: 'https://example.test/movie' }
  const publish = vi.fn()
  let outputs: CaptureSaveOutputs
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'capture-save-test-'))
    publish.mockReset()
    outputs = new CaptureSaveOutputs(() => path.join(root, 'staging'), publish)
  })
  afterEach(async () => { await rm(root, { force: true, recursive: true }) })

  it('hands a library output to native import, with the chosen name and actual remuxed bytes', async () => {
    const output = await outputs.reserve(file, undefined)
    await writeFile(output.path, 'media')
    output.progress(100, 200)
    expect(await output.deliver()).toBe(output.path)
    output.release()
    expect(outputs.active.size).toBe(0)
    expect(publish).toHaveBeenLastCalledWith({ ...file, tempPath: output.path, receivedBytes: 5, totalBytes: 5, state: 'completed' })
    expect(await readFile(output.path, 'utf8')).toBe('media')
  })

  it('publishes concurrent local saves without replacing a file created while a segment was awaiting retry', async () => {
    const dir = path.join(root, 'local')
    await mkdir(dir)
    const first = await outputs.reserve(file, dir)
    first.suspend()
    const second = await outputs.reserve({ ...file, downloadId: 'job2' }, dir)
    await writeFile(path.join(dir, file.fileName), 'existing')
    first.resume()
    await Promise.all([writeFile(first.path, 'first'), writeFile(second.path, 'second')])
    const results = await Promise.all([first.deliver(), second.deliver()])
    expect(results.map(p => path.basename(p)).sort()).toEqual(['clip (1).mp4', 'clip (2).mp4'])
    expect(await Promise.all(results.map(p => readFile(p, 'utf8')))).toEqual(['first', 'second'])
    expect(await readFile(path.join(dir, 'clip.mp4'), 'utf8')).toBe('existing')
    for (const [index, entry] of [first, second].entries()) {
      entry.release()
      expect(publish).toHaveBeenCalledWith(expect.objectContaining({
        downloadId: index ? 'job2' : 'job', state: 'completed', fileName: path.basename(results[index]),
        tempPath: undefined, totalBytes: index ? 6 : 5,
      }))
    }
    expect(await readdir(path.join(root, 'staging'))).toEqual([])
  })

  it('copies the complete file when the selected folder is on a different filesystem', async () => {
    vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('Different volumes'), { code: 'EXDEV' }))
    const output = await outputs.reserve(file, path.join(root, 'external'))
    await writeFile(output.path, 'full video')
    expect(await readFile(await output.deliver(), 'utf8')).toBe('full video')
    output.release()
    expect(await readdir(path.join(root, 'staging'))).toEqual([])
  })

  it('drops an unpublished retry on sign-out, including a suspended task, without creating a local file', async () => {
    const dir = path.join(root, 'local')
    const output = await outputs.reserve(file, dir)
    output.suspend()
    expect(outputs.cancel(file.downloadId)).toBe('tab')
    await writeFile(output.path, 'partial')
    await expect(output.deliver()).rejects.toMatchObject({ name: 'AbortError' })
    await output.cleanupUnpublished()
    output.release()
    expect(await readdir(root)).toEqual(['staging'])
    expect(await readdir(path.join(root, 'staging'))).toEqual([])
    expect(publish).not.toHaveBeenCalledWith(expect.objectContaining({ state: 'completed' }))
  })
})
