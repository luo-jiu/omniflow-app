import { EventEmitter } from 'node:events'
import type { BrowserWindow, WebContents, WebContentsView } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { EmbeddedBrowserTabOwners } from './embeddedBrowserTabOwners'
import { EmbeddedBrowserViewHosts } from './embeddedBrowserViewHosts'

function surface() {
  const children: WebContentsView[] = []
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    contentView: {
      children,
      addChildView: (view: WebContentsView) => children.push(view),
      removeChildView: (view: WebContentsView) => children.splice(children.indexOf(view), 1),
    },
  })
  return { window: window as unknown as BrowserWindow, children }
}

function page() {
  return { setBounds: vi.fn(), webContents: { isDestroyed: () => false } } as unknown as WebContentsView
}

describe('native browser surfaces', () => {
  it('moves the same live view between independently sized windows without detaching their other active tabs', () => {
    const hosts = new EmbeddedBrowserViewHosts(vi.fn())
    const main = surface()
    const child = surface()
    const a = page()
    const b = page()
    const small = { x: 0, y: 75, width: 520, height: 400 }
    const big = { x: 280, y: 75, width: 720, height: 490 }
    hosts.setBounds(main.window, big)
    hosts.setBounds(child.window, small)
    hosts.show(main.window, 'A', a)
    hosts.show(child.window, 'A', a)
    hosts.show(main.window, 'B', b)
    expect(main.children).toEqual([b])
    expect(child.children).toEqual([a])
    expect(a.setBounds).toHaveBeenLastCalledWith(small)
    expect(b.setBounds).toHaveBeenLastCalledWith(big)

    hosts.show(main.window, 'A', a)
    hosts.deactivate(child.window)
    expect(child.children).toEqual([])
    expect(main.children).toEqual([a])
    expect(a.setBounds).toHaveBeenLastCalledWith(big)
    expect(hosts.host('B')).toBeUndefined()
  })

  it('forgets only the closed window, including a blank selected page', () => {
    const hosts = new EmbeddedBrowserViewHosts(vi.fn())
    const main = surface()
    const child = surface()
    hosts.show(main.window, 'A', page())
    hosts.show(child.window, 'B', null)
    expect(hosts.host('B')).toBe(child.window)
    expect(hosts.activeTab(child.window)).toBeNull()
    child.window.emit('closed')
    expect(hosts.host('B')).toBeUndefined()
    expect(hosts.activeTab(main.window)).toBe('A')
  })
})

describe('browser tab owner', () => {
  it('rejects another workspace claiming a tab and limits navigation or crash cleanup to the sender', async () => {
    const root = (library: number) => Object.assign(new EventEmitter(), {
      getURL: () => 'file:///app/index.html#/libraries/' + library,
    }) as unknown as WebContents
    const one = root(3)
    const two = root(4)
    const close = vi.fn(async (tabId: string) => owners.forget(tabId))
    const owners: EmbeddedBrowserTabOwners = new EmbeddedBrowserTabOwners(close)
    expect(owners.claim(one, 'a')).toBe(true)
    expect(owners.claim(two, 'a')).toBe(false)
    expect(owners.claim(two, 'b')).toBe(true)
    one.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: one.getURL() + '?tab=files' })
    expect(close).not.toHaveBeenCalled()
    one.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: two.getURL() })
    expect(close.mock.calls).toEqual([['a']])
    expect(owners.get('b')).toBe(two)
    two.emit('render-process-gone')
    expect(close.mock.calls).toEqual([['a'], ['b']])
  })
})
