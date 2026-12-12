import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { EmbeddedBrowserMedia } from './embeddedBrowserMedia'

function surface() {
  const frame = { detached: false, send: vi.fn() }
  const contents = Object.assign(new EventEmitter(), { mainFrame: frame, ipc: new EventEmitter(), isDestroyed: () => false })
  return { contents, frame, web: contents as unknown as WebContents }
}

function fixture() {
  let account = 'account-a'
  const service = new EmbeddedBrowserMedia(() => account)
  const owner = surface()
  const page = surface()
  const isCurrent = vi.fn(() => true)
  service.bind('tab', 3, owner.web, page.web, isCurrent)
  const event = { senderFrame: page.frame }
  const state = {
    playerId: 'media', kind: 'video', title: 'Film', isPlaying: true, currentTime: 8, duration: 45, seekStart: 0, seekEnd: 45,
    artwork: 'https://example.test/folder/cover.jpg', hasNextTrack: true,
  }
  const report = (data: unknown, documentId = 'doc') => page.contents.ipc.emit('browser-media:update', event, documentId, data)
  page.contents.ipc.emit('browser-media:ready', event, 'doc')
  report(state)
  return { owner, page, service, event, state, report, isCurrent, setAccount: (next: string) => { account = next } }
}

describe('workspace browser playback', () => {
  it('routes controls to the original document in a retained library and clamps seeks', () => {
    const { service, owner, page, setAccount } = fixture()
    const [target] = service.list(owner.web)
    expect(target).toMatchObject({ tabId: 'tab', libraryId: 3, title: 'Film' })
    expect(service.command(owner.web, target, { type: 'seek', time: 90 })).toBe(true)
    expect(page.frame.send).toHaveBeenCalledWith('browser-media:command', 'doc', 'media', { type: 'seek', time: 45 })
    expect(service.command(owner.web, target, { type: 'previous' })).toBe(false)
    expect(service.command(surface().web, target, { type: 'pause' })).toBe(false)
    expect(service.command(owner.web, { ...target, libraryId: 4 }, { type: 'pause' })).toBe(false)
    setAccount('account-b')
    expect(service.list(owner.web)).toEqual([])
    expect(service.command(owner.web, target, { type: 'pause' })).toBe(false)
  })

  it('rejects late messages from a navigated, replaced or detached document', () => {
    const { service, owner, page, event, state, report } = fixture()
    const [target] = service.list(owner.web)
    page.contents.emit('did-navigate')
    report(state)
    expect(service.list(owner.web)).toEqual([])
    page.contents.ipc.emit('browser-media:ready', event, 'new')
    report({ ...state, title: 'New' }, 'new')
    expect(service.command(owner.web, target, { type: 'pause' })).toBe(false)
    page.contents.ipc.emit('browser-media:update', { senderFrame: {} }, 'new', null)
    expect(service.list(owner.web)[0]?.title).toBe('New')
    page.frame.detached = true
    expect(service.list(owner.web)).toEqual([])
    const other = surface()
    service.bind('tab', 3, owner.web, other.web, () => true)
    page.contents.emit('destroyed')
    other.contents.ipc.emit('browser-media:ready', { senderFrame: other.frame }, 'third')
    other.contents.ipc.emit('browser-media:update', { senderFrame: other.frame }, 'third', state)
    expect(service.list(owner.web)[0]?.documentId).toBe('third')
  })

  it('clears closed and crashed tabs and filters page-supplied artwork', () => {
    const { service, owner, page, state, event, report } = fixture()
    report({ ...state, artwork: 'file:///tmp/local.png' })
    expect(service.list(owner.web)[0]?.artwork).toBeUndefined()
    report({ ...state, artwork: 'data:image/svg+xml;base64,AAAA' })
    expect(service.list(owner.web)[0]?.artwork).toBeUndefined()
    page.contents.emit('render-process-gone')
    expect(owner.frame.send).toHaveBeenLastCalledWith('browser-media:changed', [])
    page.contents.ipc.emit('browser-media:ready', event, 'fresh')
    report(state, 'fresh')
    expect(service.list(owner.web)).toHaveLength(1)
    service.release('tab')
    report(state, 'fresh')
    expect(service.list(owner.web)).toEqual([])
    expect(owner.frame.send).toHaveBeenLastCalledWith('browser-media:changed', [])
  })
})
