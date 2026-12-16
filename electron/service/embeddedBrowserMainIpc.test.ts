import { beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  EmbeddedBrowserDashTaskEventPayload,
  EmbeddedBrowserHlsTaskEventPayload,
} from './embeddedBrowserMainTypes'

const electronMock = vi.hoisted(() => {
  const handlers = new Map<string, (...args: any[]) => unknown>()
  return {
    handle: vi.fn((channel: string, handler: (...args: any[]) => unknown) => {
      handlers.set(channel, handler)
    }),
    handlers,
  }
})

vi.mock('electron', () => ({
  ipcMain: {
    handle: electronMock.handle,
  },
}))

import { registerEmbeddedBrowserMainIpcHandlers } from './embeddedBrowserMainIpc'
import { getBrowserTransferBufferBytes, onBrowserTransferBufferChange } from './embedded-browser/processing/transfer-buffer-policy'

const sender = { mainFrame: {} }
const ownerEvent = { sender, senderFrame: sender.mainFrame }
const access = { getOwner: () => sender, ownsTab: () => true }

describe('EmbeddedBrowser main IPC', () => {
  beforeEach(() => {
    electronMock.handle.mockClear()
    electronMock.handlers.clear()
  })

  it('only accepts capture upload tickets from a workspace main frame', async () => {
    const sendCaptureStreamPart = vi.fn(async () => ({ stage: true }))
    const stageCaptureStream = vi.fn(() => true)
    const keepCaptureUploadQueued = vi.fn(() => true)
    const sendCaptureUploadParts = vi.fn(async () => [])
    registerEmbeddedBrowserMainIpcHandlers({
      ...access, sendCaptureUploadParts, keepCaptureUploadQueued, sendCaptureStreamPart, stageCaptureStream,
    } as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0])
    const send = electronMock.handlers.get('embedded-browser:download:upload-parts')!
    const guest = { mainFrame: {} }
    const batch = { downloadId: 'capture-1', uploadId: 'up', parts: [] }
    expect(() => send({ sender, senderFrame: {} }, batch)).toThrow()
    expect(() => send({ sender: guest, senderFrame: guest.mainFrame }, batch)).toThrow()
    await expect(send(ownerEvent, batch)).resolves.toEqual([])
    expect(sendCaptureUploadParts).toHaveBeenCalledOnce()
    expect(sendCaptureUploadParts).toHaveBeenCalledWith(sender, batch)
    const renew = electronMock.handlers.get('embedded-browser:download:upload-queued')!
    expect(() => renew({ sender, senderFrame: {} }, batch.downloadId)).toThrow()
    expect(() => renew({ sender: guest, senderFrame: guest.mainFrame }, batch.downloadId)).toThrow()
    expect(renew(ownerEvent, batch.downloadId)).toBe(true)
    expect(keepCaptureUploadQueued).toHaveBeenCalledOnce()
    expect(keepCaptureUploadQueued).toHaveBeenCalledWith(sender, batch.downloadId)
    for (const key of ['stage-stream', 'stream-part']) {
      const call = electronMock.handlers.get('embedded-browser:download:' + key)!
      expect(() => call({ sender, senderFrame: {} }, batch)).toThrow()
      expect(() => call({ sender: guest, senderFrame: guest.mainFrame }, batch)).toThrow()
      await call(ownerEvent, key === 'stage-stream' ? batch.downloadId : batch)
    }
    expect(sendCaptureStreamPart).toHaveBeenCalledWith(sender, batch)
    expect(stageCaptureStream).toHaveBeenCalledWith(sender, batch.downloadId)
  })

  it('only accepts memory policy and visible tab ids from the workspace main frame', () => {
    const setMemorySaver = vi.fn()
    const guest = { mainFrame: {} }
    registerEmbeddedBrowserMainIpcHandlers({
      ...access, setMemorySaver,
    } as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0])
    const configure = electronMock.handlers.get('embedded-browser:memory-saver:set')!
    const policy = { mode: 'moderate', keepActiveSites: ['example.org'] }
    expect(() => configure({ sender, senderFrame: {} }, policy, [])).toThrow()
    expect(() => configure({ sender: guest, senderFrame: guest.mainFrame }, policy, [])).toThrow()
    expect(setMemorySaver).not.toHaveBeenCalled()
    configure(ownerEvent, policy, ['visible'])
    expect(setMemorySaver).toHaveBeenCalledWith(sender, policy, ['visible'])
  })

  it('limits buffer updates to workspace frames and notifies pending transfers only on capacity changes', () => {
    registerEmbeddedBrowserMainIpcHandlers(access as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0])
    const set = electronMock.handlers.get('embedded-browser:transfer-buffer:set')!
    const read = electronMock.handlers.get('embedded-browser:transfer-buffer:recommended')!
    const guest = { mainFrame: {} }
    expect(() => read({ sender, senderFrame: {} })).toThrow()
    expect(() => set({ sender: guest, senderFrame: guest.mainFrame }, 128)).toThrow()
    expect(() => set({ sender, senderFrame: {} }, 128)).toThrow()
    const recommended = read(ownerEvent)
    const custom = recommended === 512 ? 64 : 512
    const changed = vi.fn()
    const unsubscribe = onBrowserTransferBufferChange(changed)
    try {
      set(ownerEvent, custom)
      set(ownerEvent, custom)
      for (const bad of [0, 80.5, 96.1, 65, 528, undefined, '512', {}, Infinity, NaN]) {
        expect(() => set(ownerEvent, bad)).toThrow('INVALID_TRANSFER_BUFFER_LIMIT')
      }
      expect(changed).toHaveBeenCalledTimes(1)
      expect(getBrowserTransferBufferBytes()).toBe(custom * 1024 ** 2)
      expect(read(ownerEvent)).toBe(recommended)
    } finally {
      unsubscribe()
      set(ownerEvent, null)
    }
    expect(changed).toHaveBeenCalledTimes(1)
    expect(getBrowserTransferBufferBytes()).toBe(Number(recommended) * 1024 ** 2)
  })

  it('reads page memory only for a trusted workspace main frame and its own tab', async () => {
    const other = { mainFrame: {} }
    const guest = { mainFrame: {} }
    const getPagePrivateBytes = vi.fn().mockResolvedValue(2048)
    registerEmbeddedBrowserMainIpcHandlers({
      getPagePrivateBytes,
      getOwner: (contents: unknown) => contents === sender || contents === other ? contents : null,
      ownsTab: (contents: unknown, id: string) => contents === sender && id === 'tab',
    } as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0])
    const read = electronMock.handlers.get('embedded-browser:page-private-bytes')!
    expect(() => read({ sender: guest, senderFrame: guest.mainFrame }, 'tab')).toThrow()
    expect(() => read({ sender, senderFrame: {} }, 'tab')).toThrow()
    expect(() => read({ sender: other, senderFrame: other.mainFrame }, 'tab')).toThrow()
    expect(() => read(ownerEvent, 'unowned')).toThrow()
    expect(getPagePrivateBytes).not.toHaveBeenCalled()
    await expect(read(ownerEvent, 'tab', 123)).resolves.toBe(2048)
    expect(getPagePrivateBytes.mock.calls).toEqual([[sender, 'tab']])
  })

  it('only routes a workspace main frame to its own pages and forwards the local surface identity', async () => {
    const other = { mainFrame: {} }
    const activateTab = vi.fn()
    const reload = vi.fn()
    const handlers = {
      activateTab, reload,
      getOwner: (contents: unknown) => contents === sender || contents === other ? contents : null,
      ownsTab: (contents: unknown, tabId: string) => contents === sender && tabId === 'first',
    } as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0]
    registerEmbeddedBrowserMainIpcHandlers(handlers)
    const activate = electronMock.handlers.get('embedded-browser:activate-tab')!
    const reloadTab = electronMock.handlers.get('embedded-browser:reload')!
    const host = { windowId: 'child-1', libraryId: 3 }
    activate({ sender, senderFrame: {} }, 'first', host)
    expect(activateTab).not.toHaveBeenCalled()
    activate(ownerEvent, 'first', host)
    expect(activateTab).toHaveBeenCalledWith(sender, 'first', host)
    expect(() => reloadTab({ sender: other, senderFrame: other.mainFrame }, 'first')).toThrow('不属于')
    await reloadTab(ownerEvent, 'first')
    expect(reload).toHaveBeenCalledWith('first')
  })

  it.each([
    ['list', 'list', { query: 'fixture' }],
    ['suggest', 'suggest', 'fixture'],
    ['remove-suggestion', 'removeSuggestion', 'synthetic-selection'],
    ['remove', 'remove', 1],
    ['preview-clear', 'previewClear', 'today'],
    ['clear', 'clear', 'synthetic-preview'],
  ] as const)('restricts history %s to a trusted workspace main frame', (channel, method, input) => {
    const operation = vi.fn()
    registerEmbeddedBrowserMainIpcHandlers({
      ...access, history: { [method]: operation },
    } as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0])
    const invoke = electronMock.handlers.get(`embedded-browser:history:${channel}`)!
    const webpage = { mainFrame: {} }
    expect(() => invoke({ sender: webpage, senderFrame: webpage.mainFrame }, input)).toThrow()
    expect(() => invoke({ sender, senderFrame: {} }, input)).toThrow()
    expect(operation).not.toHaveBeenCalled()
    invoke(ownerEvent, input)
    expect(operation).toHaveBeenCalledWith(sender, input)
  })

  it.each([
    ['read', 'readSiteSecurity'], ['cookie-count', 'readSiteCookieCount'],
  ] as const)('restricts site-security %s to an owning workspace main frame', (channel, method) => {
    const read = vi.fn()
    registerEmbeddedBrowserMainIpcHandlers({
      ...access, ownsTab: (_contents: unknown, id: string) => id === 'own', [method]: read,
    } as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0])
    const invoke = electronMock.handlers.get('embedded-browser:site-security:' + channel)!
    const page = { mainFrame: {} }
    expect(() => invoke({ sender: page, senderFrame: page.mainFrame }, 'own')).toThrow()
    expect(() => invoke({ sender, senderFrame: {} }, 'own')).toThrow()
    expect(() => invoke(ownerEvent, 'other')).toThrow()
    expect(read).not.toHaveBeenCalled()
    invoke(ownerEvent, 'own')
    expect(read).toHaveBeenCalledWith(sender, 'own')
  })

  it.each([
    ['open-media-preview', 'openCapturedMediaPreview', ['resource-id']],
    ['probe-video-size', 'probeCapturedVideoSize', ['resource-id', 'request-id']],
    ['close-media-preview', 'closeCapturedMediaPreview', ['session-id']],
    ['stage-buffered-import', 'stageBufferedLibraryExport', [{ trackId: 'raw' }]],
    ['finish-buffered-import', 'finishBufferedLibraryExport', ['receipt', true]],
  ] as const)('restricts %s to the owning workspace and tab', (channel, method, args) => {
    const operation = vi.fn()
    registerEmbeddedBrowserMainIpcHandlers({
      ...access, ownsTab: (_sender: unknown, tabId: string) => tabId === 'own', [method]: operation,
    } as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0])
    const invoke = electronMock.handlers.get('embedded-browser:resource:' + channel)!
    expect(() => invoke({ sender, senderFrame: {} }, 'own', ...args)).toThrow()
    expect(() => invoke(ownerEvent, 'other', ...args)).toThrow()
    expect(operation).not.toHaveBeenCalled()
    invoke(ownerEvent, 'own', ...args)
    expect(operation).toHaveBeenCalledWith('own', ...args)
  })

  it('hls.renderer-task-snapshot-ipc', () => {
    const snapshots: EmbeddedBrowserHlsTaskEventPayload[] = [{
      manifestUrl: 'https://example.com/live.m3u8',
      mode: 'local-plan',
      requestId: 'request-1',
      revision: 3,
      stage: 'downloading-fragments',
      status: 'running',
      tabId: 'tab-1',
    }]
    const listHlsTaskSnapshots = vi.fn(() => snapshots)
    const fallbackHandler = vi.fn()
    const handlers = new Proxy({ ...access, listHlsTaskSnapshots }, {
      get: (target, property, receiver) => (
        Reflect.has(target, property)
          ? Reflect.get(target, property, receiver)
          : fallbackHandler
      ),
    }) as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0]
    registerEmbeddedBrowserMainIpcHandlers(handlers)

    const handler = electronMock.handlers.get('embedded-browser:resource:list-hls-task-snapshots')
    expect(handler?.(ownerEvent, 'tab-1')).toEqual(snapshots)
    expect(listHlsTaskSnapshots).toHaveBeenCalledWith('tab-1')
  })

  it('dash.renderer-task-snapshot-ipc', async () => {
    const snapshots: EmbeddedBrowserDashTaskEventPayload[] = [{
      manifestUrl: 'https://example.com/live.mpd',
      message: 'running',
      requestId: 'request-1',
      revision: 4,
      stage: 'downloading',
      status: 'running',
      tabId: 'tab-1',
    }]
    const listDashTaskSnapshots = vi.fn(() => snapshots)
    const startDashRecording = vi.fn(async () => ({ ok: true, requestId: 'request-1' }))
    const stopDashRecording = vi.fn(async () => ({ ok: true, outputPath: '/tmp/output.mp4' }))
    const discardDashRecording = vi.fn(async () => ({ ok: true }))
    const fallbackHandler = vi.fn()
    const handlers = new Proxy({
      ...access, discardDashRecording,
      listDashTaskSnapshots,
      startDashRecording,
      stopDashRecording,
    }, {
      get: (target, property, receiver) => (
        Reflect.has(target, property)
          ? Reflect.get(target, property, receiver)
          : fallbackHandler
      ),
    }) as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0]
    registerEmbeddedBrowserMainIpcHandlers(handlers)

    await expect(electronMock.handlers.get('embedded-browser:resource:list-dash-task-snapshots')?.(ownerEvent, 'tab-1'))
      .resolves.toEqual(snapshots)
    await expect(electronMock.handlers.get('embedded-browser:resource:start-dash-recording')?.(ownerEvent, 'tab-1', { requestId: 'request-1' }))
      .resolves.toEqual({ ok: true, requestId: 'request-1' })
    await expect(electronMock.handlers.get('embedded-browser:resource:stop-dash-recording')?.(ownerEvent, 'tab-1', { requestId: 'request-1' }))
      .resolves.toEqual({ ok: true, outputPath: '/tmp/output.mp4' })
    await expect(electronMock.handlers.get('embedded-browser:resource:discard-dash-recording')?.(ownerEvent, 'tab-1', { requestId: 'request-1' }))
      .resolves.toEqual({ ok: true })
    expect(startDashRecording).toHaveBeenCalledWith('tab-1', { requestId: 'request-1' })
    expect(stopDashRecording).toHaveBeenCalledWith('tab-1', { requestId: 'request-1' })
    expect(discardDashRecording).toHaveBeenCalledWith('tab-1', { requestId: 'request-1' })
  })

  it('download-handoff.replay-and-ack-ipc', async () => {
    const listDownloadHandoff = vi.fn(async () => [{
      downloadId: 'download-1',
      fileName: 'video.mp4',
      receivedBytes: 4,
      state: 'completed' as const,
      tempPath: '/tmp/embedded-browser-downloads/video.mp4',
      totalBytes: 4,
      url: 'https://media.example/video.mp4',
    }])
    const acknowledgeDownloadHandoff = vi.fn(async () => true)
    const listActiveDownloads = vi.fn(() => [{ downloadId: 'active-1' }])
    const cancelDownload = vi.fn(async () => true)
    const fallbackHandler = vi.fn()
    const handlers = new Proxy({ acknowledgeDownloadHandoff, listDownloadHandoff, listActiveDownloads, cancelDownload, ...access }, {
      get: (target, property, receiver) => (
        Reflect.has(target, property)
          ? Reflect.get(target, property, receiver)
          : fallbackHandler
      ),
    }) as unknown as Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0]
    registerEmbeddedBrowserMainIpcHandlers(handlers)

    await expect(electronMock.handlers.get('embedded-browser:download-handoff:list')?.(ownerEvent))
      .resolves.toMatchObject([{ downloadId: 'download-1', state: 'completed' }])
    await expect(electronMock.handlers.get('embedded-browser:download-handoff:acknowledge')?.(ownerEvent, 'download-1'))
      .resolves.toBe(true)
    expect(listDownloadHandoff).toHaveBeenCalledOnce()
    expect(acknowledgeDownloadHandoff).toHaveBeenCalledWith(sender, 'download-1')
    const listActive = electronMock.handlers.get('embedded-browser:download:list-active')
    const cancel = electronMock.handlers.get('embedded-browser:download:cancel')
    expect(listActive?.(ownerEvent)).toEqual([{ downloadId: 'active-1' }])
    expect(listActive?.({ sender: {}, senderFrame: {} })).toEqual([])
    expect(cancel?.({ sender, senderFrame: {} }, 'active-1')).toBe(false)
    expect(cancel?.(ownerEvent, '')).toBe(false)
    await expect(cancel?.(ownerEvent, 'active-1')).resolves.toBe(true)
    expect(cancelDownload).toHaveBeenCalledTimes(1)
    expect(cancelDownload).toHaveBeenCalledWith(sender, 'active-1')
  })
})
