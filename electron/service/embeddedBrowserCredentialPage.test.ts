import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { bindEmbeddedBrowserCredentialPage, switchEmbeddedBrowserAccount } from './embeddedBrowserCredentialPage'
import {
  cacheEmbeddedBrowserCredential, forgetEmbeddedBrowserCredentials, getEmbeddedBrowserPasswordsForOrigin,
} from './embeddedBrowserPasswordService'

vi.mock('./embeddedBrowserPasswordService', () => ({
  cacheEmbeddedBrowserCredential: vi.fn(),
  credentialOrigin: (url: string) => new URL(url).origin,
  decryptEmbeddedBrowserPasswordForAutoFill: (id: string) => `fixture-value-${id}`,
  forgetEmbeddedBrowserCredentials: vi.fn(),
  getEmbeddedBrowserPasswordsForOrigin: vi.fn(),
}))

const origin = 'http://localhost:4123'
const tabId = 'fixture-tab'
const accounts = ['first', 'second'].map(id => ({
  createdAt: 1, domain: 'localhost', id, pageUrl: origin, updatedAt: 2, username: `fixture-${id}`,
}))

function createBoundPage() {
  const frame = { detached: false, origin, send: vi.fn(), url: `${origin}/login` }
  const ipc = Object.assign(new EventEmitter(), { handle: vi.fn() })
  const contents = Object.assign(new EventEmitter(), {
    getURL: () => frame.url, ipc, mainFrame: frame,
  })
  const onCaptured = vi.fn()
  const onFilled = vi.fn()
  const webContents = contents as unknown as WebContents
  bindEmbeddedBrowserCredentialPage(webContents, tabId, () => true, onCaptured, onFilled)
  const event = { senderFrame: frame }
  const resolve = (doc: string, id?: string) =>
    ipc.handle.mock.calls.find(([channel]) => channel === 'browser-credentials:resolve')![1](event, doc, id)
  const send = (name: string, ...args: unknown[]) => ipc.emit(`browser-credentials:${name}`, event, ...args)
  const select = (accountId: string, doc: string) => switchEmbeddedBrowserAccount(webContents, accountId, doc)
  return { contents, frame, onCaptured, onFilled, resolve, select, send }
}

beforeEach(() => {
  vi.mocked(getEmbeddedBrowserPasswordsForOrigin).mockReturnValue(accounts)
})
afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('browser document credentials', () => {
  it('offers a submitted account for confirmation across the normal sign-in redirect', () => {
    const page = createBoundPage()
    const credentialRequestId = randomUUID()
    vi.mocked(cacheEmbeddedBrowserCredential).mockReturnValue({ credentialRequestId, update: false })
    page.send('capture', ' fixture-first ', 'fixture-value')
    expect(cacheEmbeddedBrowserCredential).toHaveBeenCalledWith({
      domain: 'localhost', pageUrl: origin, password: 'fixture-value', tabId, username: 'fixture-first',
    })
    expect(page.onCaptured).toHaveBeenCalledWith({
      credentialRequestId, domain: 'localhost', pageUrl: origin, tabId, update: false, username: 'fixture-first',
    })
    page.frame.url = `${origin}/welcome`
    page.contents.emit('did-navigate', {}, page.frame.url)
    expect(forgetEmbeddedBrowserCredentials).not.toHaveBeenCalled()
    page.contents.emit('destroyed')
    expect(forgetEmbeddedBrowserCredentials).toHaveBeenCalledWith(tabId)
  })

  it('notifies after automatic fill and finishes an account switch only on its fill receipt', async () => {
    const page = createBoundPage()
    const doc = randomUUID()
    expect(page.resolve(doc)).toMatchObject({ id: 'first', username: 'fixture-first' })
    expect(page.onFilled).not.toHaveBeenCalled()
    page.send('filled', doc, 'first')
    expect(page.onFilled).toHaveBeenCalledWith({
      alternatives: accounts.map(({ id, username }) => ({ id, username })),
      documentId: doc, domain: 'localhost', filledUsername: 'fixture-first', tabId,
    })
    const switched = page.select('second', doc)
    const [channel, sentDocument, selected, request] = page.frame.send.mock.lastCall!
    expect([channel, sentDocument, selected]).toEqual(['browser-credentials:select', doc, 'second'])
    expect(page.resolve(doc, 'second')).toMatchObject({ id: 'second', username: 'fixture-second' })
    page.send('filled', doc, 'second', request)
    await expect(switched).resolves.toEqual({ username: 'fixture-second' })
    expect(page.onFilled).toHaveBeenCalledTimes(1)
  })

  it('cancels an in-flight switch on navigation and ignores its late receipt in the next document', async () => {
    const page = createBoundPage()
    const firstDoc = randomUUID()
    page.resolve(firstDoc)
    const firstSwitch = page.select('second', firstDoc)
    const firstRequest = page.frame.send.mock.lastCall![3]
    page.frame.url = `${origin}/login-again`
    page.contents.emit('did-navigate', {}, page.frame.url)
    await expect(firstSwitch).resolves.toBeNull()
    await expect(page.select('second', firstDoc)).resolves.toBeNull()

    const secondDoc = randomUUID()
    page.resolve(secondDoc)
    const secondSwitch = page.select('second', secondDoc)
    const secondRequest = page.frame.send.mock.lastCall![3]
    page.send('filled', firstDoc, 'second', firstRequest)
    page.send('unfilled', secondDoc, secondRequest)
    await expect(secondSwitch).resolves.toBeNull()
    expect(page.onFilled).not.toHaveBeenCalled()
  })

  it('releases timed-out and closed switches so another attempt can complete', async () => {
    vi.useFakeTimers()
    const page = createBoundPage()
    const doc = randomUUID()
    page.resolve(doc)
    const noReceipt = page.select('second', doc)
    await expect(page.select('first', doc)).resolves.toBeNull()
    await vi.runOnlyPendingTimersAsync()
    await expect(noReceipt).resolves.toBeNull()
    const pendingAtClose = page.select('second', doc)
    expect(page.frame.send).toHaveBeenCalledTimes(2)
    page.contents.emit('destroyed')
    await expect(pendingAtClose).resolves.toBeNull()
    await expect(page.select('second', doc)).resolves.toBeNull()
    expect(forgetEmbeddedBrowserCredentials).toHaveBeenCalledWith(tabId)
    expect(vi.getTimerCount()).toBe(0)
  })
})
