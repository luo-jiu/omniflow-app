import type { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: { getPath: () => '/tmp/omniflow-view-lifecycle-test' },
    BrowserWindow: class {
      static getAllWindows() { return [] }
      static getFocusedWindow() { return null }
    },
    dialog: { showMessageBox: vi.fn() },
    Menu: { buildFromTemplate: vi.fn() },
    session: { fromPartition: vi.fn() },
    WebContentsView: class {
      webContents = Object.assign(new EventEmitter(), {
        debugger: new EventEmitter(),
        executeJavaScript: vi.fn().mockResolvedValue({ title: '测试网页' }),
        executeJavaScriptInIsolatedWorld: vi.fn().mockResolvedValue(''),
        getURL: vi.fn(() => 'https://page.example/'),
        getUserAgent: () => 'Browser',
        isDestroyed: vi.fn(() => false),
        isLoading: vi.fn(() => true),
        setWindowOpenHandler: vi.fn(),
        setZoomFactor: vi.fn(),
      })
    },
  }
})

import { afterBufferedCaptureNavigation, createEmbeddedBrowserView, installEmbeddedBrowserResourceProbe, suspendEmbeddedBrowserResourceProbe } from './embeddedBrowserViewLifecycle'

function createTabViewFixture(tryDispatchPendingOpenFile = () => Promise.resolve(false),
  recording: Pick<Parameters<typeof createEmbeddedBrowserView>[0], 'history' | 'historyMappedUrl'> = {}) {
  const tabId = 'test-tab'
  const emitTabState = vi.fn<Parameters<typeof createEmbeddedBrowserView>[0]['emitTabState']>()
  const view: Electron.WebContentsView = createEmbeddedBrowserView({
    ...recording,
    createIfMissingProbe: async () => false,
    currentUrls: new Map(),
    debugEnabled: true,
    emitTabState,
    getOwner: () => view.webContents,
    iconSourceUrls: new Map(),
    iconUrls: new Map(),
    credentialPreloadPath: '/fixture/browser-credential-preload.cjs',
    onDocumentNavigated: vi.fn(),
    onLibraryFileDropPayload: vi.fn(),
    onPageDragPayload: vi.fn(),
    onViewDestroyed: vi.fn(),
    onViewRenderProcessGone: vi.fn(),
    tabId,
    tryDispatchPendingOpenFile,
    views: new Map(),
  })
  const webContents = view.webContents as unknown as EventEmitter & {
    isLoading: ReturnType<typeof vi.fn<() => boolean>>
    isDestroyed: ReturnType<typeof vi.fn<() => boolean>>
  }
  return { emitTabState, tabId, view, webContents }
}

describe('Embedded browser loading projection', () => {
  it('arms buffered player selection once after the startup navigation settles and honors cancellation', () => {
    const { view, webContents } = createTabViewFixture()
    const loading = vi.fn().mockReturnValue(true)
    view.webContents.isLoadingMainFrame = loading
    const arm = vi.fn()
    afterBufferedCaptureNavigation(view.webContents, arm)
    webContents.emit('did-stop-loading')
    expect(arm).not.toHaveBeenCalled()
    webContents.emit('did-navigate', {}, 'https://page.example/', 200)
    loading.mockReturnValue(false)
    webContents.emit('did-stop-loading')
    expect(arm.mock.calls).toEqual([['https://page.example/']])

    afterBufferedCaptureNavigation(view.webContents, arm)()
    webContents.emit('did-stop-loading')
    expect(arm).toHaveBeenCalledTimes(1)
    afterBufferedCaptureNavigation(view.webContents, arm)
    webContents.emit('did-stop-loading')
    expect(arm.mock.calls).toEqual([['https://page.example/'], ['https://page.example/']])
  })

  it('updates loading on native events while title changes and deferred diagnostics keep their own state', async () => {
    const { emitTabState, tabId, view, webContents } = createTabViewFixture()
    webContents.emit('did-start-loading')
    webContents.emit('page-title-updated', {}, '新标题')
    expect(emitTabState).toHaveBeenNthCalledWith(1, tabId, view, expect.objectContaining({
      isLoading: true,
      state: 'loading',
    }))
    expect(emitTabState).toHaveBeenNthCalledWith(2, tabId, view, {
      details: 'page-title-updated',
      state: 'ready',
      title: '新标题',
      url: 'https://page.example/',
    })

    webContents.isLoading.mockReturnValue(false)
    webContents.emit('did-stop-loading')
    expect(emitTabState).toHaveBeenLastCalledWith(tabId, view, { isLoading: false })
    await vi.waitFor(() => {
      expect(emitTabState).toHaveBeenLastCalledWith(tabId, view, {
        details: 'did-stop-loading',
        meta: ['title=测试网页'],
        state: 'ready',
        url: 'https://page.example/',
      })
    })
  })

  it('ignores an overlapping stop and drops diagnostics from a stop superseded by another load', async () => {
    let finishDispatch!: (value: boolean) => void
    const pendingDispatch = new Promise<boolean>((resolve) => { finishDispatch = resolve })
    const { emitTabState, tabId, view, webContents } = createTabViewFixture(() => pendingDispatch)
    webContents.emit('did-start-loading')
    webContents.emit('did-stop-loading')
    expect(emitTabState).toHaveBeenCalledTimes(1)

    webContents.isLoading.mockReturnValue(false)
    webContents.emit('did-stop-loading')
    expect(emitTabState).toHaveBeenLastCalledWith(tabId, view, { isLoading: false })

    webContents.isLoading.mockReturnValue(true)
    webContents.emit('did-start-loading')
    finishDispatch(false)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(emitTabState).toHaveBeenCalledTimes(3)
    expect(emitTabState).toHaveBeenLastCalledWith(tabId, view, expect.objectContaining({ isLoading: true }))
  })

  it('drops a favicon arriving after Electron has released the closed view’s WebContents', async () => {
    const { view, webContents, emitTabState } = createTabViewFixture()
    webContents.emit('page-favicon-updated', {}, ['data:image/png;base64,Zg=='])
    webContents.isDestroyed.mockReturnValue(true)
    Object.defineProperty(view, 'webContents', { value: undefined })
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(emitTabState).not.toHaveBeenCalled()
  })

  it('clears loading after a main-frame failure or a renderer crash', () => {
    const { emitTabState, tabId, view, webContents } = createTabViewFixture()
    webContents.emit('did-start-loading')
    webContents.emit('did-fail-load', {}, -3, 'ABORTED', 'https://page.example/', true)
    expect(emitTabState).toHaveBeenCalledTimes(1)
    webContents.emit('did-fail-load', {}, -2, 'FAILED', 'https://frame.example/', false)
    expect(emitTabState).toHaveBeenCalledTimes(1)
    webContents.emit('did-fail-load', {}, -2, 'FAILED', 'https://page.example/', true)
    expect(emitTabState).toHaveBeenLastCalledWith(tabId, view, expect.objectContaining({ isLoading: false, state: 'error' }))

    webContents.emit('did-start-loading')
    webContents.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(emitTabState).toHaveBeenLastCalledWith(tabId, view, expect.objectContaining({ isLoading: false, state: 'error' }))
  })
})

describe('native visit selection', () => {
  it('follows committed main documents and SPA routes, including failed provisionals and mapped file reloads', () => {
    const history = { start: vi.fn(), commit: vi.fn(), title: vi.fn(), favicon: vi.fn() }
    let mapped: string | undefined
    let index = 0
    let title = 'First article'
    const { view, webContents } = createTabViewFixture(undefined, { history, historyMappedUrl: () => mapped })
    const frame = { url: '' }
    Object.assign(view.webContents, { getTitle: () => title, getURL: () => frame.url, mainFrame: frame,
      navigationHistory: { getActiveIndex: () => index } })
    const page = 'https://page.example/first'
    const commit = (url: string, status = 200) => {
      frame.url = url
      webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url })
      webContents.emit('did-navigate', {}, url, status)
    }
    const spa = (url: string, main = true) => {
      if (main) { index++; frame.url = url }
      webContents.emit('did-navigate-in-page', {}, url, main)
    }
    commit(page)
    webContents.emit('page-title-updated', {}, title)
    spa('https://frame.test/bad', false)
    expect(history.commit.mock.calls).toEqual([[page, true]])
    expect(history.title).toHaveBeenCalledWith(page, 'First article')
    spa(page + '?q=second')
    expect(history.commit).toHaveBeenLastCalledWith(page + '?q=second', true, '', true)
    title = 'Second article'
    webContents.emit('page-title-updated', {}, title)
    expect(history.title).toHaveBeenLastCalledWith(page + '?q=second', title)
    webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://download.test/file', true)
    webContents.emit('did-fail-load', {}, -2, 'ERR_FAILED', 'https://uncommitted.test/', true)
    spa(page + '?q=third')
    expect(history.commit).toHaveBeenLastCalledWith(page + '?q=third', true, '', true)
    frame.url = 'chrome-error://chromewebdata/'
    webContents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://unreachable.test/', true)
    spa('https://unreachable.test/#anchor')
    expect(history.commit).toHaveBeenLastCalledWith('https://unreachable.test/#anchor', false, '', true)
    commit(page + '/missing', 404)
    spa(page + '/missing?x=1')
    expect(history.commit).toHaveBeenLastCalledWith(page + '/missing?x=1', false, '', true)
    mapped = page + '/mapping'
    commit(mapped)
    expect(history.commit).toHaveBeenLastCalledWith(mapped, false)
    mapped = undefined
    const editor = page + '/mapping/edited'
    spa(editor)
    expect(history.commit).toHaveBeenLastCalledWith(editor, false, '', true)
    commit(editor)
    expect(history.commit).toHaveBeenLastCalledWith(editor, false)
    index++
    commit(page)
    expect(history.commit).toHaveBeenLastCalledWith(page, true)
  })
})

describe('Embedded browser document-start probe installer', () => {
  it('allows an in-place search when document-start registration fails but blocks a requested deep reload', async () => {
    const executeJavaScript = vi.fn().mockResolvedValue(undefined)
    const view = { webContents: {
      isDestroyed: () => false,
      debugger: { isAttached: () => true, sendCommand: vi.fn().mockRejectedValue(new Error('offline debugger')) },
      executeJavaScript,
    } } as unknown as Electron.WebContentsView
    const documents = { current: { consolePrefix: 'current:', script: 'current' }, next: { consolePrefix: 'next:', script: 'next' } }
    await expect(installEmbeddedBrowserResourceProbe('tab', view, documents)).resolves.toBe(true)
    await expect(installEmbeddedBrowserResourceProbe('tab', view, documents, true)).resolves.toBe(false)
    expect(executeJavaScript).toHaveBeenCalledTimes(2)
  })
  it('deep.frame-document-start', async () => {
    let documentScriptIndex = 0
    const sendCommand = vi.fn(async (command: string) => {
      if (command === 'Page.addScriptToEvaluateOnNewDocument') {
        documentScriptIndex += 1
        return { identifier: `document-script-${documentScriptIndex}` }
      }
      return {}
    })
    const mainFrameExecute = vi.fn().mockResolvedValue('installed')
    const childFrameExecute = vi.fn().mockResolvedValue('installed')
    const transientFrameExecute = vi.fn().mockRejectedValue(new Error('frame detached'))
    const executeJavaScript = vi.fn().mockResolvedValue('fallback')
    const webContents = {
      debugger: {
        attach: vi.fn(),
        isAttached: vi.fn().mockReturnValueOnce(false).mockReturnValue(true),
        sendCommand,
      },
      executeJavaScript,
      getURL: () => 'https://page.example/watch',
      isDestroyed: () => false,
      mainFrame: {
        executeJavaScript: mainFrameExecute,
        framesInSubtree: [
          { executeJavaScript: childFrameExecute },
          { executeJavaScript: transientFrameExecute },
        ],
      },
    }
    const view = { webContents } as unknown as Electron.WebContentsView
    const documents = {
      current: { consolePrefix: 'current:', script: 'current-script' },
      next: { consolePrefix: 'next:', script: 'next-script' },
    }

    await expect(installEmbeddedBrowserResourceProbe('tab-document', view, documents))
      .resolves.toBe(true)
    expect(webContents.debugger.attach).toHaveBeenCalledWith('1.3')
    expect(sendCommand.mock.calls.slice(0, 2)).toEqual([
      ['Page.enable'],
      ['Page.addScriptToEvaluateOnNewDocument', { source: 'next-script' }],
    ])
    expect(mainFrameExecute).toHaveBeenCalledWith('current-script', true)
    expect(childFrameExecute).toHaveBeenCalledWith('current-script', true)
    expect(transientFrameExecute).toHaveBeenCalledWith('current-script', true)
    expect(executeJavaScript).not.toHaveBeenCalled()

    await expect(installEmbeddedBrowserResourceProbe('tab-document', view, documents))
      .resolves.toBe(true)
    expect(sendCommand).toHaveBeenCalledTimes(2)
    const next = { consolePrefix: 'next-document-prefix', script: 'new-next-script' }
    await expect(installEmbeddedBrowserResourceProbe('tab-document', view, { current: documents.next, next }))
      .resolves.toBe(true)
    expect(sendCommand.mock.calls.slice(2)).toEqual([
      ['Page.removeScriptToEvaluateOnNewDocument', { identifier: 'document-script-1' }],
      ['Page.enable'],
      ['Page.addScriptToEvaluateOnNewDocument', { source: 'new-next-script' }],
    ])
    await expect(suspendEmbeddedBrowserResourceProbe(view)).resolves.toBe(true)
    expect(sendCommand).toHaveBeenLastCalledWith('Page.removeScriptToEvaluateOnNewDocument', { identifier: 'document-script-2' })
    expect(mainFrameExecute).toHaveBeenLastCalledWith(expect.stringContaining('configureCapture?.(false, false)'), true)
    expect(childFrameExecute).toHaveBeenLastCalledWith(expect.stringContaining('configureCapture?.(false, false)'), true)
  })
})
