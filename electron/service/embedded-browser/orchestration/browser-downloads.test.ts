import type { WebContents } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { createBrowserDownloads } from './browser-downloads'

const io = vi.hoisted(() => ({
  record: vi.fn(), list: vi.fn(), acknowledge: vi.fn(), flush: vi.fn(),
  cleanup: vi.fn(), cancel: vi.fn(), fromId: vi.fn(),
}))
vi.mock('electron', () => ({ app: { getPath: () => '/fixture' }, webContents: { fromId: io.fromId } }))
vi.mock('../processing/download-handoff-store', () => ({ DownloadHandoffStore: class {
  record = io.record
  list = io.list
  acknowledge = io.acknowledge
  flush = io.flush
} }))
vi.mock('../../embeddedBrowserService', () => ({
  cleanupEmbeddedBrowserDownloadFile: io.cleanup, cancelEmbeddedBrowserDownload: io.cancel,
  listActiveEmbeddedBrowserDownloads: () => [], getEmbeddedBrowserDownloadStagingRoot: () => '/fixture',
}))
afterEach(() => vi.resetAllMocks())

const download = {
  tabId: 'tab', downloadId: 'id', state: 'completed', tempPath: '/fixture/item',
  fileName: 'item', url: 'https://download.invalid/', totalBytes: 5, receivedBytes: 5,
} as const

function sender(id: number) {
  return { id, send: vi.fn(), isDestroyed: () => false } as unknown as WebContents
}

it('binds progress and handoff to the original account and window even as a tab changes owner', async () => {
  const first = sender(10)
  const second = sender(11)
  let current = first
  io.fromId.mockImplementation(id => id === first.id ? first : second)
  io.record.mockReturnValue(42)
  io.cleanup.mockResolvedValue(true)
  const downloads = createBrowserDownloads(() => ({ sender: current, libraryId: 8 }), () => 'A', () => first)
  downloads.emitEmbeddedBrowserDownload({ ...download, state: 'started' })
  current = second
  downloads.emitEmbeddedBrowserDownload(download)
  expect(first.send).toHaveBeenLastCalledWith('embedded-browser:download', { ...download, expiresAt: 42, libraryId: 8 })
  expect(second.send).not.toHaveBeenCalled()
  expect(downloads.listActive(second, [download])).toEqual([])
  expect(await downloads.handleCleanupDownloadFile(second, download.tempPath)).toBe(false)
  expect(io.cleanup).not.toHaveBeenCalled()
  downloads.cancelLibrary(8, second)
  downloads.cancelLibrary(8, first)
  expect(io.cancel.mock.calls).toEqual([['id']])
  io.acknowledge.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect(await downloads.handleAcknowledgeDownloadHandoff(first, 'id')).toBe(false)
  expect(downloads.ownsDownload(first, 'id')).toBe(true)
  expect(await downloads.handleAcknowledgeDownloadHandoff(first, 'id')).toBe(true)
  expect(downloads.ownsDownload(first, 'id')).toBe(false)
})

it('does not adopt a late list result or deliver a completed download to a replacement account', async () => {
  const owner = sender(10)
  let account = 'A'
  io.fromId.mockReturnValue(owner)
  io.cleanup.mockResolvedValue(true)
  io.list.mockResolvedValue([download])
  const downloads = createBrowserDownloads(() => ({ sender: owner, libraryId: 7 }), () => account, () => owner)
  downloads.emitEmbeddedBrowserDownload({ ...download, state: 'started' })
  const late = downloads.handleListDownloadHandoff(owner)
  account = 'B'
  expect(await late).toEqual([])
  expect(downloads.emitEmbeddedBrowserDownload(download)).toBe(false)
  expect(io.cleanup.mock.calls).toEqual([[download.tempPath]])
  expect(owner.send).toHaveBeenCalledOnce()
  expect(io.record).not.toHaveBeenCalled()
  expect(downloads.ownsDownload(owner, 'id')).toBe(false)
})
