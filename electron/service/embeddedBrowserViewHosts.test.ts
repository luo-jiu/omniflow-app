import { EventEmitter } from 'node:events'
import type { BrowserWindow, WebContents, WebContentsView } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { EmbeddedBrowserTabOwners } from './embeddedBrowserTabOwners'
import { EmbeddedBrowserViewHosts } from './embeddedBrowserViewHosts'

vi.mock('electron', () => ({
  View: class {
    children: unknown[] = []
    setBackgroundBlur = vi.fn()
    setBounds = vi.fn()
    setBorderRadius = vi.fn()
    addChildView(view: unknown) { this.children.push(view) }
    removeChildView(view: unknown) { this.children.splice(this.children.indexOf(view), 1) }
  },
}))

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
  it('clips only the outer bottom corners without moving or shortening the webpage', () => {
    const main = surface(), child = surface(), view = page()
    const hosts = new EmbeddedBrowserViewHosts(vi.fn())
    const bounds = { x: 296, y: 87, width: 600, height: 420 }
    hosts.setBounds(main.window, bounds, 14)
    hosts.show(main.window, 'A', view)
    const [viewport] = main.children
    const [mask] = viewport.children
    expect(viewport.setBounds).toHaveBeenCalledWith(bounds)
    expect(mask.setBackgroundBlur).toHaveBeenCalledWith(0)
    expect(mask.setBorderRadius).toHaveBeenCalledWith(14)
    expect(mask.setBounds).toHaveBeenCalledWith({ x: 0, y: -14, width: 600, height: 434 })
    expect(mask.children).toEqual([view])
    expect(view.setBounds).toHaveBeenCalledWith({ x: 0, y: 14, width: 600, height: 420 })
    hosts.setBounds(main.window, { ...bounds, width: 330 }, 14, true)
    expect(mask.setBounds).toHaveBeenLastCalledWith({ x: 0, y: -14, width: 344, height: 434 })
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 14, width: 330, height: 420 })
    expect(mask.setBorderRadius).toHaveBeenCalledOnce()
    hosts.setBounds(child.window, bounds)
    hosts.show(child.window, 'A', view)
    expect(main.children).toEqual([])
    expect(mask.children).toEqual([])
    expect(child.children).toEqual([view])
    expect(view.setBounds).toHaveBeenLastCalledWith(bounds)
    hosts.setBounds(child.window, bounds, 14)
    const [clip] = child.children[0].children
    expect(clip.children).toEqual([view])
    hosts.setBounds(child.window, bounds)
    expect(clip.setBorderRadius).toHaveBeenLastCalledWith(0)
    expect(clip.setBounds).toHaveBeenLastCalledWith({ ...bounds, x: 0, y: 0 })
    expect(view.setBounds).toHaveBeenLastCalledWith({ ...bounds, x: 0, y: 0 })
    hosts.deactivate(child.window)
    expect(child.children).toEqual([])
    expect(clip.children).toEqual([])
  })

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

  it('notifies only after a live tab is mounted and again when the same view changes windows', () => {
    const main = surface(), child = surface(), view = page()
    const selected = vi.fn((id: string) => {
      const window = hosts.host(id)!
      expect(hosts.activeTab(window)).toBe(id)
      expect(window.contentView.children).toContain(view)
    })
    const hosts = new EmbeddedBrowserViewHosts(vi.fn(), selected)
    hosts.show(main.window, 'A', null)
    expect(selected).not.toHaveBeenCalled()
    hosts.show(main.window, 'A', view)
    const before = hosts.revision(main.window)
    hosts.show(main.window, 'A', view)
    expect(selected).toHaveBeenCalledTimes(1)
    hosts.show(child.window, 'A', view)
    expect(hosts.revision(main.window)).not.toBe(before)
    hosts.show(main.window, 'A', view)
    expect(selected).toHaveBeenCalledTimes(3)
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
  function workspace(id: number) {
    let url = 'file:///app/index.html#/libraries/' + id
    const sender = Object.assign(new EventEmitter(), { getURL: () => url, isDestroyed: () => false }) as unknown as WebContents
    return {
      sender,
      go(next: number, sameDocument = true) {
        const target = 'file:///app/index.html#/libraries/' + next
        sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: sameDocument, url: target })
        url = target
        sender.emit(sameDocument ? 'did-navigate-in-page' : 'did-navigate', {}, target, true)
      },
    }
  }

  it('parks the original tab on a library switch, protects it from other libraries and reuses it on return', async () => {
    const a = workspace(3), b = workspace(4)
    const close = vi.fn(async (id: string) => owners.forget(id)), park = vi.fn()
    const owners: EmbeddedBrowserTabOwners = new EmbeddedBrowserTabOwners(close, park)
    expect(owners.claim(a.sender, 'a')).toBe(true)
    expect(owners.claim(b.sender, 'a')).toBe(false)
    owners.reserveTaskStart(a.sender, 'a', 'download-A')
    a.go(4)
    expect(park).toHaveBeenCalledWith('a')
    expect(close).not.toHaveBeenCalled()
    expect(owners.origin('a')).toEqual({ sender: a.sender, libraryId: 3 })
    expect(owners.get('a')).toBeUndefined()
    expect(owners.claim(a.sender, 'a')).toBe(false)
    expect(owners.takeTaskStart(b.sender, 'a', 'download-A')).toBe(false)
    expect(owners.takeTaskStart(a.sender, 'a', 'download-A')).toBe(true)
    expect(owners.takeTaskStart(a.sender, 'a', 'download-A')).toBe(false)
    expect(owners.claim(a.sender, 'b')).toBe(true)
    a.go(3)
    expect(owners.get('a')).toBe(a.sender)
    expect(owners.get('b')).toBeUndefined()
    await owners.closeAll(a.sender, 4)
    expect(close.mock.calls).toEqual([['b']])
    expect(owners.get('a')).toBe(a.sender)
    a.sender.emit('render-process-gone')
    expect(close.mock.calls).toEqual([['b'], ['a']])
  })

  it('closes both parked and foreground pages on workspace document replacement', () => {
    const a = workspace(3), b = workspace(4)
    const close = vi.fn(async (id: string) => owners.forget(id))
    const owners: EmbeddedBrowserTabOwners = new EmbeddedBrowserTabOwners(close, vi.fn())
    owners.claim(a.sender, 'a3')
    owners.claim(b.sender, 'b4')
    a.go(4)
    owners.claim(a.sender, 'a4')
    a.go(3, false)
    expect(close.mock.calls).toEqual([['a3'], ['a4']])
    expect(owners.get('b4')).toBe(b.sender)
  })
})
