import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import {
  DownloadHandoffStore,
  type DownloadHandoffPayload,
} from './download-handoff-store'

function completedDownload(tempPath: string, downloadId = 'download-1'): DownloadHandoffPayload {
  return {
    downloadId,
    fileName: 'video.mp4',
    receivedBytes: 4,
    state: 'completed',
    tempPath,
    totalBytes: 4,
    url: 'https://media.example/video.mp4',
  }
}

describe('DownloadHandoffStore', () => {
  it('download-handoff.replays completed outputs and acknowledges them', async () => {
    const rootPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-download-handoff-'))
    const stagingRootPath = path.join(rootPath, 'staging')
    const journalPath = path.join(rootPath, 'handoff.json')
    const filePath = path.join(stagingRootPath, 'video.mp4')
    try {
      await mkdir(stagingRootPath, { recursive: true })
      await writeFile(filePath, 'media', 'utf8')
      const store = new DownloadHandoffStore({ journalPath, stagingRootPath, now: () => 10_000 })
      const download = {
        ...completedDownload(filePath), tabId: 'tab-1', libraryId: 512,
        url: 'https://media.example/video.mp4?secret=opaque', pageUrl: 'https://page.example/private',
      }
      const expiresAt = 10_000 + 24 * 60 * 60 * 1_000
      expect(store.record(download, [download.url, 'https://initial.example/file'], 'account-A')).toBe(expiresAt)
      await store.flush()
      const persisted = await readFile(journalPath, 'utf8')
      expect(persisted).not.toContain('secret')
      expect(persisted).not.toContain('/private')

      const restarted = new DownloadHandoffStore({ journalPath, stagingRootPath, now: () => 10_001 })
      await expect(restarted.list('account-B')).resolves.toEqual([])
      await expect(restarted.list()).resolves.toEqual([])
      await expect(restarted.list('account-A')).resolves.toEqual([{
        ...download, expiresAt, url: 'https://media.example', pageUrl: 'https://page.example',
      }])
      await expect(restarted.matchesNavigation('tab-1', download.url)).resolves.toBe(true)
      await expect(restarted.matchesNavigation('tab-2', download.url)).resolves.toBe(false)
      await expect(restarted.matchesNavigation('tab-1', 'https://initial.example/file')).resolves.toBe(true)
      await expect(restarted.matchesNavigation('tab-1', 'https://media.example/video.mp4')).resolves.toBe(false)
      await expect(restarted.acknowledge('download-1')).resolves.toBe(true)
      await expect(restarted.list()).resolves.toEqual([])
      await expect(readFile(journalPath)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      await rm(rootPath, { force: true, recursive: true })
    }
  })

  it('download-handoff.rejects unsafe or non-completed payloads', async () => {
    const rootPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-download-handoff-'))
    const stagingRootPath = path.join(rootPath, 'staging')
    const journalPath = path.join(rootPath, 'handoff.json')
    try {
      const store = new DownloadHandoffStore({ journalPath, stagingRootPath })
      expect(store.record({ ...completedDownload(path.join(stagingRootPath, 'outside.mp4')), state: 'progress' })).toBe(false)
      expect(store.record(completedDownload(path.join(rootPath, 'outside.mp4'), 'outside'))).toBe(false)
      await expect(store.list()).resolves.toEqual([])
    } finally {
      await rm(rootPath, { force: true, recursive: true })
    }
  })

  it('replays every unexpired pending file even when more than 64 have completed', async () => {
    const rootPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-download-handoff-'))
    const stagingRootPath = path.join(rootPath, 'staging')
    const journalPath = path.join(rootPath, 'handoff.json')
    try {
      await mkdir(stagingRootPath)
      const store = new DownloadHandoffStore({ journalPath, stagingRootPath })
      const downloads = await Promise.all(Array.from({ length: 66 }, async (_, i) => {
        const filePath = path.join(stagingRootPath, `${i}.mp4`)
        await writeFile(filePath, 'media')
        return completedDownload(filePath, `download-${i}`)
      }))
      downloads.forEach(download => store.record(download))
      await store.flush()
      const restarted = new DownloadHandoffStore({ journalPath, stagingRootPath })
      expect((await restarted.list()).map(download => download.downloadId)).toEqual(downloads.map(download => download.downloadId))
    } finally {
      await rm(rootPath, { force: true, recursive: true })
    }
  })

  it('migrates pending v1 outputs and preserves exact navigation matching without persisting their URLs', async () => {
    const rootPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-download-handoff-'))
    const stagingRootPath = path.join(rootPath, 'staging')
    const journalPath = path.join(rootPath, 'handoff.json')
    const filePath = path.join(stagingRootPath, 'video.mp4')
    const url = 'https://example.com/media?signature=private-value'
    try {
      await mkdir(stagingRootPath)
      await writeFile(filePath, 'media')
      await writeFile(journalPath, JSON.stringify({
        version: 1, items: [{ queuedAt: 10, download: { ...completedDownload(filePath), url, tabId: 'source' } }],
      }))
      const store = new DownloadHandoffStore({ journalPath, stagingRootPath, now: () => 20 })
      await expect(store.matchesNavigation('source', url)).resolves.toBe(true)
      expect(await readFile(journalPath, 'utf8')).not.toContain('private-value')
      await expect(store.list()).resolves.toHaveLength(1)
    } finally {
      await rm(rootPath, { force: true, recursive: true })
    }
  })

  it('download-handoff.removes missing and expired records during replay', async () => {
    const rootPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-download-handoff-'))
    const stagingRootPath = path.join(rootPath, 'staging')
    const journalPath = path.join(rootPath, 'handoff.json')
    const cleanup = vi.fn(async () => undefined)
    try {
      const store = new DownloadHandoffStore({
        cleanup,
        journalPath,
        maxAgeMs: 100,
        now: () => 10_000,
        stagingRootPath,
      })
      expect(store.record(completedDownload(path.join(stagingRootPath, 'missing.mp4')))).toBe(10_100)
      await store.flush()
      const restarted = new DownloadHandoffStore({
        cleanup,
        journalPath,
        maxAgeMs: 100,
        now: () => 10_200,
        stagingRootPath,
      })
      await expect(restarted.list()).resolves.toEqual([])
      expect(cleanup).toHaveBeenCalledWith(path.join(stagingRootPath, 'missing.mp4'))
    } finally {
      await rm(rootPath, { force: true, recursive: true })
    }
  })

  it('download-handoff.prunes expired records during startup before renderer replay', async () => {
    const rootPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-download-handoff-'))
    const stagingRootPath = path.join(rootPath, 'staging')
    const journalPath = path.join(rootPath, 'handoff.json')
    const filePath = path.join(stagingRootPath, 'expired.mp4')
    const cleanup = vi.fn(async () => undefined)
    try {
      await mkdir(stagingRootPath, { recursive: true })
      await writeFile(filePath, 'media', 'utf8')
      const store = new DownloadHandoffStore({
        journalPath,
        maxAgeMs: 100,
        now: () => 10_000,
        stagingRootPath,
      })
      expect(store.record(completedDownload(filePath, 'expired'))).toBe(10_100)
      await store.flush()

      const restarted = new DownloadHandoffStore({
        cleanup,
        journalPath,
        maxAgeMs: 100,
        now: () => 10_200,
        stagingRootPath,
      })
      await restarted.ensureReady()

      expect(cleanup).toHaveBeenCalledWith(filePath)
      await expect(readFile(journalPath)).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(restarted.list()).resolves.toEqual([])
    } finally {
      await rm(rootPath, { force: true, recursive: true })
    }
  })
})
