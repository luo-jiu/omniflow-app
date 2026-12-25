import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createEmbeddedBrowserMainController } from './embeddedBrowserMainController'
import { EmbeddedBrowserMemorySaver } from './embeddedBrowserMemorySaver'

const harness = vi.hoisted(() => ({
  channels: new Map<string, (...args: unknown[]) => unknown>(),
  cancel: vi.fn(async () => {}),
  events: [] as string[],
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
    if (harness.channels.has(channel)) throw new Error(channel)
    harness.channels.set(channel, handler)
  } },
}))
vi.mock('./embedded-browser/processing/buffered-import-jobs', () => ({
  bufferedImportJobs: {
    initialize: async () => { harness.events.push('imports.start') },
    dispose: async () => { harness.events.push('imports.dispose') },
  },
}))
vi.mock('./embeddedBrowserHistory', () => ({
  EmbeddedBrowserHistory: class {
    start() { harness.events.push('history.start') }
    async close() { harness.events.push('history.close') }
  },
}))
vi.mock('./embeddedBrowserHistoryStore', () => ({ BrowserHistoryStore: class {} }))
vi.mock('./embedded-browser/processing/task-registry', () => ({
  defaultProcessingTaskRegistry: { cancel: harness.cancel },
}))
vi.mock('./embedded-browser/processing/workspace-media-tasks', () => ({
  cancelWorkspaceMediaTasks: vi.fn(async () => {}),
}))
vi.mock('./embedded-browser/processing/mse-spool', () => ({
  MseSpoolStore: class {
    async clear(input: { tabId: string }) { harness.events.push('clear:' + input.tabId) }
    async dispose() { harness.events.push('spool.dispose') }
  },
}))

function workspace(id: number) {
  const frame = { url: 'https://fixture.invalid/#/libraries/9' }
  const sender = Object.assign(new EventEmitter(), {
    id, mainFrame: frame, getURL: () => frame.url, isDestroyed: () => false, send: vi.fn(),
  })
  const host = Object.assign(new EventEmitter(), { webContents: sender, isDestroyed: () => false })
  function invoke(channel: string, ...args: unknown[]) {
    return harness.channels.get('embedded-browser:' + channel)!({ sender, senderFrame: frame }, ...args)
  }
  return { host: host as unknown as BrowserWindow, sender, invoke }
}

beforeEach(() => {
  vi.stubGlobal('__OMNIFLOW_API_BASE_URL__', 'https://fixture.invalid/api')
  harness.events.length = 0
  harness.channels.clear()
  harness.cancel.mockClear()
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('keeps blank tab ownership, preferences and library cleanup on the originating workspace', async () => {
  const a = workspace(1)
  const b = workspace(2)
  const settings = vi.spyOn(EmbeddedBrowserMemorySaver.prototype, 'configure')
  const controller = createEmbeddedBrowserMainController({
    credentialPreloadPath: '', debugEnabled: false, getPasswordRevealReason: () => '',
    getMainWindow: () => a.host,
    resolveOwner: sender => [a, b].find(w => w.host.webContents === sender)?.host ?? null,
  })
  controller.registerIpcHandlers()
  expect(harness.events).toEqual(['imports.start', 'history.start'])
  const config = { mode: 'off', keepActiveSites: [] }
  b.invoke('memory-saver:set', config, ['tab'])
  expect(settings).toHaveBeenCalledWith(b.sender, config, ['tab'])
  const activate = harness.channels.get('embedded-browser:activate-tab')!
  expect(activate({ sender: a.sender, senderFrame: {} }, 'tab')).toBe(false)
  a.invoke('activate-tab', 'tab', { libraryId: 10, windowId: 'main' })
  b.invoke('activate-tab', 'tab', { libraryId: 9, windowId: 'main' })
  await a.invoke('open-tab', 'tab', '')
  await b.invoke('open-tab', 'tab', '')
  expect(a.sender.send).not.toHaveBeenCalled()
  expect(b.sender.send).toHaveBeenCalledOnce()
  expect(b.sender.send).toHaveBeenCalledWith('embedded-browser:state', expect.objectContaining({
    tabId: 'tab', state: 'ready', isLoading: false,
  }))
  expect(() => a.invoke('task:reserve-start', 'tab', 'req')).toThrow()
  b.invoke('task:reserve-start', 'tab', 'req')
  expect(await controller.closeLibrary(9, a.host.webContents)).toBe(0)
  expect(await controller.closeLibrary(10, b.host.webContents)).toBe(0)
  expect(await controller.closeLibrary(9, b.host.webContents)).toBe(1)
  expect(() => b.invoke('task:reserve-start', 'tab', 'late')).toThrow()
  expect(await controller.closeLibrary(9)).toBe(0)
  await controller.dispose()
  expect(harness.cancel.mock.calls).toEqual([[{ tabId: 'tab' }], [{ all: true }]])
  expect(harness.events).toEqual(['imports.start', 'history.start', 'clear:tab', 'history.close', 'spool.dispose', 'imports.dispose'])
})
