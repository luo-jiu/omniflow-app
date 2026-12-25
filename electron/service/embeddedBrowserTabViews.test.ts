import { EventEmitter } from 'node:events'
import type { BrowserWindow, WebContents, WebContentsView } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser/orchestration/embedded-browser-capture-runtime'
import { createEmbeddedBrowserTabViews } from './embeddedBrowserTabViews'
import { createEmbeddedBrowserNavigation } from './embeddedBrowserNavigation'
import { createEmbeddedBrowserView } from './embeddedBrowserViewLifecycle'
import { cleanupEmbeddedBrowserOpenFile, stageEmbeddedBrowserOpenFile } from './embeddedBrowserOpenFile'

const log = vi.hoisted(() => [] as string[])
const readCount = vi.hoisted(() => vi.fn<() => Promise<number>>())
vi.mock('electron', () => ({}))
vi.mock('./embeddedBrowserHistoryStore', () => ({ BrowserHistoryStore: class {} }))
vi.mock('./embeddedBrowserHistory', () => ({
  EmbeddedBrowserHistory: class {
    createRecorder() { return { hasSession: () => true } }
  },
}))
vi.mock('./embeddedBrowserMemorySaver', () => ({
  EmbeddedBrowserMemorySaver: class {
    resumeState() {}
    visibilityChanged() {}
    track() {}
    deferNavigation() { return false }
    forget() { log.push('forget') }
  },
}))
vi.mock('./embeddedBrowserMedia', () => ({
  EmbeddedBrowserMedia: class {
    bind() {}
    release() { log.push('media') }
  },
}))
vi.mock('./embeddedBrowserViewLifecycle', () => ({ createEmbeddedBrowserView: vi.fn() }))
vi.mock('./embeddedBrowserService', () => ({ matchesLastEmbeddedBrowserDownload: () => false, setLastEmbeddedBrowserDownload: vi.fn() }))
vi.mock('./embeddedBrowserGoogleSignIn', () => ({ bindGoogleSignInRefusal: vi.fn() }))
vi.mock('../platform/openInChrome', () => ({ openEmbeddedBrowserSiteInChrome: vi.fn() }))
vi.mock('./embeddedBrowserPageResume', () => ({ restoreIdlePage: vi.fn() }))
vi.mock('./embeddedBrowserInputShortcuts', () => ({}))
vi.mock('./embeddedBrowserPageDragService', () => ({ clearEmbeddedBrowserPageDragSources: vi.fn() }))
vi.mock('./embeddedBrowserCredentialPage', () => ({ bindEmbeddedBrowserCredentialPage: vi.fn() }))
vi.mock('./embedded-browser/capture/adapters/player-attribution', () => ({ bindPlayerAttribution: vi.fn() }))
vi.mock('./embedded-browser/capture/adapters/service-worker-timing', () => ({ bindServiceWorkerTiming: vi.fn() }))
vi.mock('./embedded-browser/processing/workspace-media-tasks', () => ({}))
vi.mock('./browserSiteCertificate', () => ({ BrowserSiteCertificates: class {} }))
vi.mock('./browserSiteSecurity', () => ({ bindBrowserSiteSecurity: () => ({ readCookieCount: readCount }) }))
vi.mock('./browserAddressPopup', () => ({}))
vi.mock('./embeddedBrowserOpenFile', () => ({ stageEmbeddedBrowserOpenFile: vi.fn(), cleanupEmbeddedBrowserOpenFile: vi.fn() }))

const page = 'https://page.invalid/'
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { resolve, promise }
}

function workspace() {
  const frame = { url: 'https://workspace.invalid/#/libraries/7' }
  const sender = Object.assign(new EventEmitter(), {
    mainFrame: frame, getURL: () => frame.url, isDestroyed: () => false, send: vi.fn(),
  }) as unknown as WebContents
  const children: WebContentsView[] = []
  const window = Object.assign(new EventEmitter(), {
    webContents: sender, isDestroyed: () => false,
    contentView: {
      children, addChildView: (view: WebContentsView) => children.push(view),
      removeChildView: (view: WebContentsView) => children.splice(children.indexOf(view), 1),
    },
  }) as unknown as BrowserWindow
  const load = vi.fn()
  vi.mocked(createEmbeddedBrowserView).mockImplementation(({ tabId, views }) => {
    let url = ''
    const view = {
      setBounds: vi.fn(),
      webContents: {
        getURL: () => url, getTitle: () => '', isDestroyed: () => false, isLoading: () => false,
        canGoBack: () => false, canGoForward: () => false,
        loadURL: async (next: string) => { url = next; load(next) },
        close: () => log.push('guest'),
      },
    } as unknown as WebContentsView
    views.set(tabId, view)
    return view
  })
  const spool = deferred<void>()
  const runtime = { registerView: () => ({}), closeTab: () => log.push('capture') } as unknown as EmbeddedBrowserCaptureRuntime
  const tabs = createEmbeddedBrowserTabViews({
    getMainWindow: () => window, credentialPreloadPath: '', debugEnabled: false,
  }, {
    getCaptureRuntime: () => runtime, canRelease: () => true, isProbeSuspended: () => false, installProbe: async () => true,
    cancelFileDrop: vi.fn(), onFileDrop: vi.fn(), onDocumentNavigated: vi.fn(), onViewDestroyed: vi.fn(), onViewRenderProcessGone: vi.fn(),
  }, {
    begin() {
      log.push('begin')
      return { transferCleanupPromise: Promise.resolve(), hlsCleanupPromise: Promise.resolve() }
    },
    forgetPlayer: () => log.push('player'),
    closePreview: () => log.push('preview'),
    clearSpool: () => { log.push('spool'); return spool.promise },
  })
  const handoff = vi.fn(async () => false)
  const navigation = createEmbeddedBrowserNavigation(tabs.navigation, {
    getSnapshot: () => null, setMode: vi.fn(), startBufferedPlayer: vi.fn(), installProbe: async () => true,
  }, vi.fn(), handoff)
  return { sender, children, tabs, navigation, frame, handoff, load, spool }
}

describe('embedded browser tabs and navigation', () => {
  beforeEach(() => {
    vi.stubGlobal('__OMNIFLOW_API_BASE_URL__', 'https://backend.invalid/')
    vi.clearAllMocks()
    log.length = 0
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('checks the sender and library and parks the exact guest across workspace changes', async () => {
    const stranger = workspace().sender
    const { sender, frame, tabs, children, navigation, load } = workspace()
    await navigation.handleNavigate(stranger, 'tab', page)
    await navigation.handleNavigate(sender, 'tab', page, { windowId: 'main', libraryId: 8 })
    expect(createEmbeddedBrowserView).not.toHaveBeenCalled()
    await navigation.handleNavigate(sender, 'tab', page)
    const guest = children[0]
    expect(guest).toBeDefined()
    const switchTo = (id: number) => {
      frame.url = 'https://workspace.invalid/#/libraries/' + id
      sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: frame.url })
      sender.emit('did-navigate-in-page', {}, frame.url, true)
    }
    switchTo(8)
    expect(children).toHaveLength(0)
    expect(tabs.sendTabEvent('tab', 'ignored', null)).toBe(false)
    await navigation.handleNavigate(sender, 'tab', page + 'other')
    switchTo(7)
    navigation.handleActivateTab(sender, 'tab')
    expect(children[0]).toBe(guest)
    expect(load.mock.calls).toEqual([[page]])
  })

  it('drops a stale download check and a cookie count read from an old host revision', async () => {
    const { sender, tabs, navigation, handoff, load } = workspace()
    const previous = deferred<boolean>()
    handoff.mockReturnValueOnce(previous.promise)
    const opening = navigation.handleOpenTab(sender, 'tab', page + 'old')
    expect(handoff).toHaveBeenCalledOnce()
    await navigation.handleNavigate(sender, 'tab', page + 'new')
    previous.resolve(false)
    await opening
    expect(load.mock.calls).toEqual([[page + 'new']])

    const count = deferred<number>()
    readCount.mockReturnValueOnce(count.promise)
    const pending = tabs.readSiteCookieCount(sender, 'tab')
    expect(readCount).toHaveBeenCalledOnce()
    tabs.handleDeactivate(sender)
    navigation.handleActivateTab(sender, 'tab')
    count.resolve(12)
    await expect(pending).resolves.toBeNull()
  })

  it('closes the guest before waiting for spool cleanup and releases a late copy after reuse', async () => {
    const { sender, tabs, navigation, load, spool } = workspace()
    const copy = deferred<string>()
    vi.mocked(stageEmbeddedBrowserOpenFile).mockReturnValueOnce(copy.promise)
    vi.mocked(cleanupEmbeddedBrowserOpenFile).mockResolvedValue(true)
    const opening = navigation.handleOpenMappedFile(sender, 'tab', page, 'fixture', 'A')
    const closing = tabs.handleCloseTab(sender, 'tab')
    expect(log).toEqual(['forget', 'media', 'begin', 'player', 'preview', 'capture', 'guest', 'spool'])
    await navigation.handleNavigate(sender, 'tab', page + 'new')
    copy.resolve('late-A')
    await opening
    expect(load.mock.calls).toEqual([[page + 'new']])
    expect(vi.mocked(cleanupEmbeddedBrowserOpenFile).mock.calls).toEqual([['late-A']])
    spool.resolve()
    await closing
    expect(tabs.navigation.tabOwners.get('tab')).toBe(sender)
  })
})
