import { readFile, readdir, rm } from 'node:fs/promises'
import path from 'node:path'

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const { testTempRoot, getSession } = vi.hoisted(() => ({
  getSession: vi.fn(),
  testTempRoot: `${String(process.env.TMPDIR || process.env.TEMP || process.env.TMP || '/tmp')
    .replace(/[\\/]$/, '')}/omniflow-page-drag-test-${process.pid}`,
}))

vi.mock('electron', () => ({
  app: {
    getPath: () => testTempRoot,
  },
}))
vi.mock('./embeddedBrowserService', () => ({ getEmbeddedBrowserSession: getSession }))

import { createPageDrag } from './embedded-browser/orchestration/page-drag'
import {
  clearEmbeddedBrowserPageDragSources,
  recordEmbeddedBrowserPageDragSource,
  stageEmbeddedBrowserPageDrag,
} from './embeddedBrowserPageDragService'

type FetchCall = {
  input: string
  init?: RequestInit
}

function createOptions(
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>,
  fetchCapturedResource?: (input: { resourceId: string; tabId: string }) => Promise<{
    resource: { mimeType?: string; name?: string; url: string }
    response: Response
  }>,
) {
  return {
    browserSession: {
      fetch: fetchImpl || (() => Promise.reject(new Error('unexpected HTTP fetch'))),
    } as Electron.Session,
    fetchCapturedResource,
    readPageBlob: () => Promise.reject(new Error('unexpected blob read')),
  }
}

async function listStagingDirectories() {
  const stagingRoot = path.join(testTempRoot, 'omniflow-import-staging')
  const entries = await readdir(stagingRoot, { withFileTypes: true }).catch(() => [])
  return entries.filter((entry) => entry.isDirectory() && entry.name.startsWith('page-drag-'))
}

afterEach(async () => {
  vi.useRealTimers()
  getSession.mockReset()
  clearEmbeddedBrowserPageDragSources()
  await rm(path.join(testTempRoot, 'omniflow-import-staging'), { recursive: true, force: true })
})

afterAll(async () => {
  await rm(testTempRoot, { recursive: true, force: true })
})

describe('embeddedBrowserPageDragService', () => {
  it('recovers only a fresh exact drag from the owning workspace active tab, once', async () => {
    const sender = {} as Electron.WebContents
    const sourceUrl = 'https://cdn.example.test/photo.jpg?size=2'
    const request = { requireCapturedSourceUrl: sourceUrl }
    const activeTab = vi.fn<() => string | undefined>()
    const stage = createPageDrag(activeTab, (owner, id) => owner === sender && id === 'active', () => null, () => null)
    const fetch = vi.fn(async () => new Response('image', { headers: { 'Content-Type': 'image/jpeg' } }))
    getSession.mockReturnValue({ fetch })
    recordEmbeddedBrowserPageDragSource('active', {
      sessionId: 'captured', sourceUrl, sourceKind: 'image', suggestedFileName: 'from-tab.jpg',
    })

    await expect(stage(sender, request)).resolves.toEqual([])
    activeTab.mockReturnValue('active')
    await expect(stage({} as Electron.WebContents, request)).rejects.toThrow()
    await expect(stage(sender, { ...request, tabId: 'active' })).rejects.toThrow()
    await expect(stage(sender, { ...request, sessionId: 'captured' })).rejects.toThrow()
    await expect(stage(sender, { ...request, fallbackResources: [{ sourceUrl }] })).rejects.toThrow()
    await expect(stage(sender, { requireCapturedSourceUrl: sourceUrl + '3' })).resolves.toEqual([])
    expect(getSession).not.toHaveBeenCalled()
    expect(await listStagingDirectories()).toEqual([])

    const [file] = await stage(sender, request)
    expect(file.fileName).toBe('from-tab.jpg')
    expect(await readFile(file.filePath, 'utf8')).toBe('image')
    await expect(stage(sender, request)).resolves.toEqual([])
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledWith(sourceUrl, expect.objectContaining({ credentials: 'include' }))
  })

  it('does not open a session on an expired source or another tab, even with fallback metadata', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const sourceUrl = 'https://cdn.example.test/photo.jpg'
    const request = { tabId: 'active', requireCapturedSourceUrl: sourceUrl, fallbackResources: [{ sourceUrl }] }
    const fetch = vi.fn(async () => new Response('unexpected'))
    recordEmbeddedBrowserPageDragSource('active', { sessionId: 'expired', sourceUrl, sourceKind: 'image' })
    vi.setSystemTime(Date.now() + 30_001)
    recordEmbeddedBrowserPageDragSource('other', { sessionId: 'fresh', sourceUrl, sourceKind: 'image' })
    await expect(stageEmbeddedBrowserPageDrag(request, createOptions(fetch))).resolves.toEqual([])
    expect(fetch).not.toHaveBeenCalled()
    expect(await listStagingDirectories()).toEqual([])
  })

  it('propagates a captured authority denial without a second browser request', async () => {
    const sourceUrl = 'https://cdn.example.test/photo.jpg'
    recordEmbeddedBrowserPageDragSource('active', {
      sessionId: 'denied', sourceUrl, sourceKind: 'image', resourceId: 'captured-resource',
    })
    const fetch = vi.fn(async () => new Response('unexpected'))
    const fetchCaptured = vi.fn().mockRejectedValue(new Error('denied'))
    await expect(stageEmbeddedBrowserPageDrag({
      tabId: 'active', requireCapturedSourceUrl: sourceUrl,
    }, createOptions(fetch, fetchCaptured))).rejects.toThrow('denied')
    expect(fetchCaptured).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
    expect(await listStagingDirectories()).toEqual([])
  })

  it('stages an inline resource with a normalized cross-platform file name', async () => {
    const [staged] = await stageEmbeddedBrowserPageDrag({
      fallbackResources: [{
        sourceKind: 'image',
        sourceUrl: 'data:image/png;base64,aGVsbG8=',
        suggestedFileName: 'CON',
      }],
    }, createOptions())

    expect(staged.fileName).toBe('_CON.png')
    expect(staged.mimeType).toBe('image/png')
    expect(staged.size).toBe(5)
    expect(await readFile(staged.filePath, 'utf8')).toBe('hello')
  })

  it('uses the captured browser request context when staging an HTTP resource', async () => {
    const calls: FetchCall[] = []
    const sourceUrl = 'https://cdn.example.test/image?id=1'
    recordEmbeddedBrowserPageDragSource('tab-1', {
      pageUrl: 'https://www.example.test/gallery',
      sessionId: 'drag-session-1',
      sourceKind: 'image',
      sourceUrl,
      tabId: 'tab-1',
    }, {
      referer: 'https://www.example.test/gallery',
      requestHeaders: {
        Cookie: 'private-cookie',
        'X-Image-Token': 'image-token',
      },
    })

    const [staged] = await stageEmbeddedBrowserPageDrag({
      sessionId: 'drag-session-1',
      tabId: 'tab-1',
    }, createOptions(async (input, init) => {
      calls.push({ input, init })
      return new Response('image-body', {
        headers: {
          'Content-Disposition': "attachment; filename*=UTF-8''cover.png",
          'Content-Type': 'image/png',
        },
      })
    }))

    expect(calls).toHaveLength(1)
    expect(calls[0].input).toBe(sourceUrl)
    expect(calls[0].init?.credentials).toBe('include')
    expect(calls[0].init?.referrer).toBe('https://www.example.test/gallery')
    expect(new Headers(calls[0].init?.headers).get('x-image-token')).toBe('image-token')
    expect(new Headers(calls[0].init?.headers).has('cookie')).toBe(false)
    expect(staged.fileName).toBe('cover.png')
    expect(await readFile(staged.filePath, 'utf8')).toBe('image-body')
  })

  it('uses the main-owned resource authority when a captured drag source is available', async () => {
    recordEmbeddedBrowserPageDragSource('tab-1', {
      pageUrl: 'https://www.example.test/gallery',
      resourceId: 'resource-opaque',
      sessionId: 'drag-session-authority',
      sourceKind: 'media',
      sourceUrl: 'https://renderer.example/untrusted.mp4',
      tabId: 'tab-1',
    })

    const browserFetch = vi.fn(async () => new Response('wrong-body'))
    const authorityFetch = vi.fn(async () => ({
      resource: {
        mimeType: 'video/mp4',
        name: 'episode.mp4',
        url: 'https://media.example/episode.mp4',
      },
      response: new Response('authority-body', {
        headers: { 'Content-Type': 'video/mp4' },
      }),
    }))
    const [staged] = await stageEmbeddedBrowserPageDrag({
      sessionId: 'drag-session-authority',
      tabId: 'tab-1',
    }, createOptions(browserFetch, authorityFetch))

    expect(authorityFetch).toHaveBeenCalledWith({
      resourceId: 'resource-opaque',
      signal: expect.any(AbortSignal),
      tabId: 'tab-1',
    })
    expect(browserFetch).not.toHaveBeenCalled()
    expect(staged.fileName).toBe('episode.mp4')
    expect(staged.sourceUrl).toBe('https://media.example/episode.mp4')
    expect(await readFile(staged.filePath, 'utf8')).toBe('authority-body')
  })

  it('aborts a stalled request and removes earlier files in the same drop', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => new Promise(() => {}))
    const pending = stageEmbeddedBrowserPageDrag({
      fallbackResources: [
        { sourceKind: 'image', sourceUrl: 'data:image/png;base64,aGVsbG8=' },
        { sourceKind: 'image', sourceUrl: 'https://cdn.example.test/stalled.png' },
      ],
    }, createOptions(fetch))
    const failure = expect(pending).rejects.toThrow('timed out')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    await vi.advanceTimersByTimeAsync(30_000)
    await failure
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(await listStagingDirectories()).toHaveLength(0)
  })

  it('bounds the wait for an unresponsive blob frame', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const readPageBlob = vi.fn(() => new Promise<never>(() => {}))
    const pending = stageEmbeddedBrowserPageDrag({
      tabId: 'tab-1',
      fallbackResources: [{ sourceKind: 'image', sourceUrl: 'blob:https://cdn.example.test/image' }],
    }, { ...createOptions(), readPageBlob })
    const failure = expect(pending).rejects.toThrow('timed out')
    await vi.waitFor(() => expect(readPageBlob).toHaveBeenCalledOnce())
    await vi.advanceTimersByTimeAsync(30_000)
    await failure
    expect(await listStagingDirectories()).toHaveLength(0)
  })

  it('resets the idle timeout on body progress and cancels a stalled partial stream', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const cancel = vi.fn()
    let stream!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) { stream = controller },
      cancel,
    })
    const fetch = vi.fn(async () => new Response(body))
    const pending = stageEmbeddedBrowserPageDrag({
      fallbackResources: [{ sourceKind: 'image', sourceUrl: 'https://cdn.example.test/slow.png' }],
    }, createOptions(fetch))
    const failure = expect(pending).rejects.toThrow('timed out')
    await vi.waitFor(() => expect(body.locked).toBe(true))
    await vi.advanceTimersByTimeAsync(20_000)
    stream.enqueue(new Uint8Array([1, 2]))
    await new Promise(resolve => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(cancel).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10_000)
    await failure
    expect(cancel).toHaveBeenCalledOnce()
    expect(await listStagingDirectories()).toHaveLength(0)
  })

  it('rejects HTML returned for an image drag and removes the partial staging directory', async () => {
    await expect(stageEmbeddedBrowserPageDrag({
      fallbackResources: [{
        sourceKind: 'image',
        sourceUrl: 'https://www.example.test/image-proxy',
      }],
    }, createOptions(async () => new Response('<html></html>', {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })))).rejects.toThrow('拖拽图片返回了非图片内容：text/html')

    expect(await listStagingDirectories()).toHaveLength(0)
  })
})
