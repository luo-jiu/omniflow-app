import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { downloadToDesktopPath, ensureDownloadDirectory } from './desktop-download'

async function tempDirectory() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'omniflow-download-test-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return root
}

async function source() {
  const server = createServer((request, response) => {
    if (request.url === '/interrupted') {
      response.writeHead(200, { 'Content-Length': 100, Connection: 'close' })
      response.end('partial')
    } else {
      response.end(request.headers['x-test'] || 'complete')
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  onTestFinished(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test HTTP port')
  return 'http://127.0.0.1:' + address.port
}

it('keeps existing files and directories and returns each concurrent download’s actual path', async () => {
  const root = await tempDirectory()
  const url = await source()
  const dir = await ensureDownloadDirectory(root, 'album')
  await writeFile(path.join(dir, 'page.png'), 'previous')
  await mkdir(path.join(dir, 'page (1).png'))
  const results = await Promise.all(['first', 'second'].map(payload =>
    downloadToDesktopPath(url, root, 'album/page.png', { 'x-test': payload })))
  expect(results.map(file => path.basename(file)).sort()).toEqual(['page (2).png', 'page (3).png'])
  expect(await Promise.all(results.map(file => readFile(file, 'utf8')))).toEqual(['first', 'second'])
  expect(await readFile(path.join(dir, 'page.png'), 'utf8')).toBe('previous')
  expect(await readdir(path.join(dir, 'page (1).png'))).toEqual([])
  expect(await readdir(root)).toEqual(['album'])
})

it('discards only the staged payload when the HTTP stream stops mid-file', async () => {
  const root = await tempDirectory()
  const url = await source()
  await writeFile(path.join(root, 'page.png'), 'original')
  await expect(downloadToDesktopPath(url + '/interrupted', root, 'page.png')).rejects.toThrow()
  expect(await readFile(path.join(root, 'page.png'), 'utf8')).toBe('original')
  expect(await readdir(root)).toEqual(['page.png'])
})

it('allows selected volume roots and aliases but refuses links and files inside the chosen directory', async () => {
  const root = await tempDirectory()
  const outside = await tempDirectory()
  const alias = path.join(outside, 'selected')
  await symlink(root, alias, 'junction')
  const volume = path.parse(root).root
  expect(await ensureDownloadDirectory(volume, '')).toBe(volume)
  const nested = await ensureDownloadDirectory(alias, 'album/volume')
  expect(await ensureDownloadDirectory(alias, 'album\\volume')).toBe(nested)
  await symlink(outside, path.join(nested, 'link'), 'junction')
  await writeFile(path.join(nested, 'note'), 'original')
  await expect(ensureDownloadDirectory(alias, 'album/volume/link/child')).rejects.toThrow()
  await expect(ensureDownloadDirectory(alias, 'album/volume/note')).rejects.toThrow()
  await expect(downloadToDesktopPath(await source(), alias, 'album/volume/link/page.png')).rejects.toThrow()
  expect(await readdir(outside)).toEqual(['selected'])
  expect(await readFile(path.join(nested, 'note'), 'utf8')).toBe('original')
})

it('rejects invalid relative paths before creating directories or writing files', async () => {
  const root = await tempDirectory()
  for (const invalid of ['nested/..', 'dir\\..\\file', 'a/./b', '/absolute', 'C:\\absolute', 'bad\0name']) {
    await expect(ensureDownloadDirectory(root, invalid)).rejects.toThrow()
  }
  await expect(downloadToDesktopPath('invalid', root, '')).rejects.toThrow('Missing download file name')
  expect(await readdir(root)).toEqual([])
})
