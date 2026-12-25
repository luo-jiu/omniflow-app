import type { WebContentsView } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cleanupEmbeddedBrowserOpenFile as cleanup,
  cleanupEmbeddedBrowserOpenFileSync as cleanupSync,
  injectEmbeddedBrowserOpenFile as inject,
} from './embeddedBrowserOpenFile'
import { EmbeddedBrowserOpenFileFlow } from './embeddedBrowserOpenFileFlow'

vi.mock('./embeddedBrowserOpenFile', () => ({
  cleanupEmbeddedBrowserOpenFile: vi.fn(),
  cleanupEmbeddedBrowserOpenFileSync: vi.fn(),
  injectEmbeddedBrowserOpenFile: vi.fn(),
}))

const page = 'https://example.invalid/tool/'

function view(url = page, destroyed = false) {
  return { webContents: { isDestroyed: () => destroyed, getURL: () => url } } as WebContentsView
}

function holdInjection() {
  let finish!: (result: boolean) => void
  vi.mocked(inject).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  return () => finish(true)
}

describe('EmbeddedBrowserOpenFileFlow', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(cleanup).mockResolvedValue(true)
    vi.mocked(inject).mockResolvedValue(true)
  })

  it('releases a late staging result without replacing the newer request', async () => {
    const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
    const first = files.resetTab('tab')
    const next = files.resetTab('tab')
    expect(files.hasTab('tab')).toBe(false)
    expect(files.bind('tab', next, page, 'B')).toBe(true)
    expect(files.bind('tab', first, page + 'old', 'A')).toBe(false)
    expect(files.pendingPageUrl('tab')).toBe(page)
    expect(files.hasTab('tab')).toBe(true)

    const current = view()
    expect(await files.tryDispatch('tab', current)).toBe(true)
    expect(inject).toHaveBeenCalledWith(current, 'B')
    expect(files.pendingPageUrl('tab')).toBeUndefined()
    expect(files.hasTab('tab')).toBe(true)
    expect(await files.tryDispatch('tab', current)).toBe(false)
    expect(inject).toHaveBeenCalledTimes(1)
    files.resetTab('tab')
    files.resetTab('tab')
    expect(files.hasTab('tab')).toBe(false)
    expect(vi.mocked(cleanup).mock.calls).toEqual([['A'], ['B']])
  })

  it('invalidates before releasing, even if cleanup rejects and the same tab ID is reused', () => {
    const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
    const first = files.resetTab('tab')
    files.bind('tab', first, page, 'pending')
    let versionAtRelease: number | undefined
    vi.mocked(cleanup).mockImplementationOnce(async () => {
      versionAtRelease = files.version('tab')
      throw new Error('cleanup failed')
    })
    const closed = files.resetTab('tab')
    expect(versionAtRelease).toBe(closed)
    expect(files.hasTab('tab')).toBe(false)
    const reused = files.resetTab('tab')
    files.bind('tab', reused, page, 'new')
    expect(files.bind('tab', first, page, 'late')).toBe(false)
    files.disposeSync()
    expect(vi.mocked(cleanup).mock.calls).toEqual([['pending'], ['late']])
    expect(vi.mocked(cleanupSync).mock.calls).toEqual([['new']])
  })

  it('keeps pending files for their target page and retries failed injections on later events', async () => {
    const files = new EmbeddedBrowserOpenFileFlow(id => id === 'tab' ? page + 'child' : undefined)
    files.bind('tab', files.resetTab('tab'), page, 'A')
    for (const unavailable of [view(page, true), view('invalid'), view('https://other.invalid/tool/'), view('https://example.invalid/toolbox')]) {
      expect(await files.tryDispatch('tab', unavailable)).toBe(false)
    }
    expect(inject).not.toHaveBeenCalled()
    vi.mocked(inject).mockRejectedValueOnce(new Error('injection failed')).mockResolvedValueOnce(false)
    expect(await files.tryDispatch('tab', view())).toBe(false)
    expect(await files.tryDispatch('tab', view())).toBe(false)
    expect(files.pendingPageUrl('tab')).toBe(page)
    expect(await files.tryDispatch('tab', view(''))).toBe(true)
    expect(inject).toHaveBeenCalledTimes(3)
    expect(cleanup).not.toHaveBeenCalled()
  })

  it.each(['A', 'B'])('keeps B as the only attachment when %s finishes injecting first', async (first) => {
    const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
    const finishA = holdInjection()
    const finishB = holdInjection()
    files.bind('tab', files.resetTab('tab'), page, 'A')
    const a = files.tryDispatch('tab', view())
    files.bind('tab', files.resetTab('tab'), page, 'B')
    const b = files.tryDispatch('tab', view())

    if (first === 'A') {
      finishA()
      expect(await a).toBe(false)
      expect(files.pendingPageUrl('tab')).toBe(page)
      finishB()
      expect(await b).toBe(true)
    } else {
      finishB()
      expect(await b).toBe(true)
      finishA()
      expect(await a).toBe(false)
    }
    expect(files.hasTab('tab')).toBe(true)
    expect(files.pendingPageUrl('tab')).toBeUndefined()
    files.disposeSync()
    expect(vi.mocked(cleanup).mock.calls).toEqual([['A']])
    expect(vi.mocked(cleanupSync).mock.calls).toEqual([['B']])
  })

  it('does not revive a closed tab or consume a file waiting on a reused tab', async () => {
    for (const reuse of [false, true]) {
      const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
      const finishA = holdInjection()
      files.bind('tab', files.resetTab('tab'), page, 'A')
      const a = files.tryDispatch('tab', view())
      files.resetTab('tab')
      if (reuse) files.bind('tab', files.resetTab('tab'), page, 'B')
      finishA()
      expect(await a).toBe(false)
      expect(files.hasTab('tab')).toBe(reuse)
      expect(files.pendingPageUrl('tab')).toBe(reuse ? page : undefined)
      files.disposeSync()
    }
    expect(vi.mocked(cleanup).mock.calls).toEqual([['A'], ['A']])
    expect(vi.mocked(cleanupSync).mock.calls).toEqual([['B']])
  })

  it('only promotes one injection when multiple load events race on the same request', async () => {
    const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
    const finish = holdInjection()
    files.bind('tab', files.resetTab('tab'), page, 'A')
    const current = view()
    const first = files.tryDispatch('tab', current)
    expect(await files.tryDispatch('tab', current)).toBe(true)
    finish()
    expect(await first).toBe(false)
    files.disposeSync()
    expect(vi.mocked(cleanupSync).mock.calls).toEqual([['A']])
    expect(cleanup).not.toHaveBeenCalled()
  })

  it('ignores an injection that finishes after synchronous shutdown', async () => {
    const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
    const finish = holdInjection()
    files.bind('tab', files.resetTab('tab'), page, 'A')
    const pending = files.tryDispatch('tab', view())
    files.disposeSync()
    finish()
    expect(await pending).toBe(false)
    expect(files.hasTab('tab')).toBe(false)
    files.disposeSync()
    expect(vi.mocked(cleanupSync).mock.calls).toEqual([['A']])
    expect(cleanup).not.toHaveBeenCalled()
  })

  it('invalidates outstanding versions permanently and releases late staging results at shutdown', () => {
    const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
    const version = files.resetTab('tab')
    files.disposeSync()
    expect(files.bind('tab', version, page, 'late')).toBe(false)
    expect(files.version('tab')).not.toBe(version)
    expect(files.resetTab('tab')).toBeUndefined()
    expect(files.bind('tab', version, page, 'late-again')).toBe(false)
    expect(files.hasTab('tab')).toBe(false)
    expect(vi.mocked(cleanup).mock.calls).toEqual([['late'], ['late-again']])
  })

  it('synchronously releases pending then attached paths once at shutdown despite failures', async () => {
    const files = new EmbeddedBrowserOpenFileFlow(() => undefined)
    files.bind('first', files.resetTab('first'), page, 'attached')
    await files.tryDispatch('first', view())
    files.bind('second', files.resetTab('second'), page, 'pending')
    files.bind('third', files.resetTab('third'), page, 'pending')
    vi.mocked(cleanupSync).mockImplementationOnce(() => { throw new Error('busy') })
    files.disposeSync()
    files.disposeSync()
    for (const tab of ['first', 'second', 'third']) expect(files.hasTab(tab)).toBe(false)
    expect(vi.mocked(cleanupSync).mock.calls).toEqual([['pending'], ['attached']])
    expect(cleanup).not.toHaveBeenCalled()
  })
})
