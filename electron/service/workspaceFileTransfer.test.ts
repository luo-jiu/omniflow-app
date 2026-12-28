import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { FILE_TRANSFER, type FileTransferPayload, type TransferEvent, type TransferRail } from '../../src/shared/workspace-file-transfer'
import { forgetFileTransferLayer, raiseFileTransferLayer, registerFileTransferChild, registerWorkspaceFileTransfer } from './workspaceFileTransfer'

const cleanups: Array<() => void> = []
afterEach(() => { while (cleanups.length) cleanups.pop()?.(); vi.useRealTimers() })
function native(x: number, zoom = 1) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const frame = { detached: false }
  const add = (name: string, fn: (...args: unknown[]) => unknown) => handlers.set(name, fn)
  const events = new EventEmitter()
  const contents = { on: events.on.bind(events), removeListener: events.removeListener.bind(events), ipc: { handle: add, on: add }, send: vi.fn(), mainFrame: frame, isDestroyed: () => false, getZoomFactor: () => zoom }
  const win = { webContents: contents, getContentBounds: () => ({ x, y: 0, width: 400, height: 300 }),
    isVisible: () => true, getOpacity: () => 1, isDestroyed: () => false, isMinimized: () => false, focus: vi.fn(), moveTop: vi.fn() }
  return { win, events, native: win as unknown as BrowserWindow,
    request: (type: string, ...args: unknown[]) => handlers.get(FILE_TRANSFER + ':' + type)!({ sender: contents, senderFrame: frame }, ...args) }
}
function full(x: number, libraryId = 3, scope = 'A', zoom = 1) {
  const host = native(x, zoom)
  const children = new Map<string, BrowserWindow>()
  const raised = vi.fn((id: string) => raiseFileTransferLayer(id === 'main' ? host.native : children.get(id)!))
  const dispose = registerWorkspaceFileTransfer(host.native, () => libraryId, id => children.get(id), raised)
  raiseFileTransferLayer(host.native)
  cleanups.push(dispose)
  const rail: TransferRail = { libraryId, scope, windowId: 'main', x: 10, y: 20, width: 150, height: 30 }
  host.request('rail', [rail])
  return { ...host, rail, children, raised }
}
const pointer = { point: { x: 530, y: 35 }, carrier: null, label: 'sample', blocked: null }
const payload = { libraryId: 3 } as FileTransferPayload

describe('file tab handoff between registered workspaces', () => {
  it('previews before release and commits only after the destination acknowledges the one-use offer', async () => {
    const a = full(0), b = full(500)
    expect(a.request('preview', pointer)).toBe('peer')
    expect(b.win.webContents.send).toHaveBeenLastCalledWith(FILE_TRANSFER, expect.objectContaining({ type: 'preview', label: 'sample' }))
    const result = a.request('drop', pointer, payload)
    const event = b.win.webContents.send.mock.lastCall![1] as Extract<TransferEvent, { type: 'receive' }>
    expect(event.type).toBe('receive')
    a.request('ack', event.ticket, true)
    expect(b.win.focus).not.toHaveBeenCalled()
    b.request('ack', event.ticket, true)
    expect(await result).toEqual({ received: event.ticket })
    a.request('complete', event.ticket, true)
    expect(b.win.webContents.send.mock.lastCall![1]).toEqual({ type: 'settled', ticket: event.ticket, keep: true })
    expect(b.win.focus).toHaveBeenCalledOnce()
  })
  it.each([[4, 'A'], [3, 'B']] as const)('keeps files and titles private across different scopes', async (libraryId, scope) => {
    const a = full(0), behind = full(500), b = full(500, libraryId, scope)
    expect(a.request('preview', pointer)).toBe('peer')
    expect(b.win.webContents.send).toHaveBeenLastCalledWith(FILE_TRANSFER, expect.objectContaining({ type: 'preview', label: '', blocked: expect.any(String) }))
    expect(await a.request('drop', pointer, payload)).toBe('rejected')
    expect(b.win.webContents.send.mock.calls.some(call => call[1].type === 'receive')).toBe(false)
    expect(behind.win.webContents.send).not.toHaveBeenCalled()
    expect(b.win.moveTop).not.toHaveBeenCalled()
    expect(b.raised).not.toHaveBeenCalled()
    expect(b.win.focus).not.toHaveBeenCalled()
  })
  it('rejects dirty content, missing confirmation and navigated recipients', async () => {
    const a = full(0), b = full(500)
    const dirty = { ...pointer, blocked: '未保存' }
    expect(a.request('preview', dirty)).toBe('peer')
    expect(b.win.moveTop).not.toHaveBeenCalled()
    expect(await a.request('drop', dirty, null)).toBe('rejected')
    const stale = a.request('drop', pointer, payload)
    b.request('rail', null)
    expect(await stale).toBe('rejected')
    b.request('rail', [b.rail])
    vi.useFakeTimers()
    const lost = a.request('drop', pointer, payload)
    await vi.advanceTimersByTimeAsync(2100)
    expect(await lost).toBe('rejected')
  })
  it('withdraws a destination that mounted before a late reply or failed source release', async () => {
    const a = full(0), b = full(500)
    vi.useFakeTimers()
    const delayed = a.request('drop', pointer, payload)
    const ticket = b.win.webContents.send.mock.lastCall![1].ticket
    await vi.advanceTimersByTimeAsync(2001)
    expect(await delayed).toBe('rejected')
    expect(b.win.webContents.send.mock.lastCall![1]).toEqual({ type: 'settled', ticket, keep: false })
    b.request('ack', ticket, true)
    expect(b.win.focus).not.toHaveBeenCalled()

    const retry = a.request('drop', pointer, payload)
    const second = b.win.webContents.send.mock.lastCall![1].ticket
    b.request('ack', second, true)
    expect(await retry).toEqual({ received: second })
    a.request('complete', second, false)
    expect(b.win.webContents.send.mock.lastCall![1]).toEqual({ type: 'settled', ticket: second, keep: false })
  })
  it('retains the last confirmed copy if the original renderer vanishes after receipt', async () => {
    const a = full(0), b = full(500)
    const pending = a.request('drop', pointer, payload)
    const ticket = b.win.webContents.send.mock.lastCall![1].ticket
    b.request('ack', ticket, true)
    expect(await pending).toEqual({ received: ticket })
    a.events.emit('render-process-gone')
    expect(b.win.webContents.send.mock.lastCall![1]).toEqual({ type: 'settled', ticket, keep: true })
  })
  it('finds the full local strip through a covering peer body and ignores points outside the strip', () => {
    const a = full(0), b = full(0)
    b.request('rail', [{ ...b.rail, y: 100 }])
    const preview = (x: number, y: number) => a.request('preview', { ...pointer, point: { x, y } })
    expect(preview(10, 20)).toBe('local')
    expect(preview(159, 49)).toBe('local')
    expect(preview(9, 35)).toBe('outside')
    expect(preview(160, 35)).toBe('outside')
    expect(preview(50, 19)).toBe('outside')
    expect(preview(50, 50)).toBe('outside')
    expect(b.win.webContents.send).not.toHaveBeenCalled()
    expect(a.win.moveTop).not.toHaveBeenCalled()
  })
  it('raises a covered peer on entry only, without focusing, then respects its new stacking order', () => {
    const target = full(0), source = full(0)
    source.request('rail', [{ ...source.rail, y: 100 }])
    const over = (y: number) => source.request('preview', { ...pointer, point: { x: 50, y } })
    expect(over(20)).toBe('peer')
    expect(over(49)).toBe('peer')
    expect(target.win.moveTop).toHaveBeenCalledOnce()
    expect(target.raised).toHaveBeenCalledWith('main')
    expect(target.raised).toHaveBeenCalledOnce()
    expect(target.win.focus).not.toHaveBeenCalled()
    source.request('rail', [source.rail])
    expect(over(35)).toBe('peer')
    expect(over(50)).toBe('outside')
    expect(target.win.webContents.send.mock.lastCall![1]).toEqual({ type: 'clear' })
    expect(over(35)).toBe('peer')
    expect(target.win.moveTop).toHaveBeenCalledTimes(2)
    expect(target.win.focus).not.toHaveBeenCalled()
  })
  it('skips hidden, minimized, transparent, unavailable and relinquished layers', () => {
    const a = full(0), target = full(500), hidden = full(500), minimized = full(500), parked = full(500)
    const unavailable = full(500), empty = full(500), gone = full(500), destroyed = full(500)
    hidden.win.isVisible = () => false
    minimized.win.isMinimized = () => true
    parked.win.getOpacity = () => 0
    unavailable.win.webContents.isDestroyed = () => true
    empty.request('rail', [{ ...empty.rail, height: 0 }])
    gone.request('rail', null)
    destroyed.win.isDestroyed = () => true
    expect(a.request('preview', pointer)).toBe('peer')
    expect(target.win.moveTop).toHaveBeenCalledOnce()
    for (const host of [hidden, minimized, parked, unavailable, empty, gone, destroyed]) {
      expect(host.win.moveTop).not.toHaveBeenCalled()
      expect(host.win.webContents.send).not.toHaveBeenCalled()
    }
  })
  it('clears a crashed source preview, cancels its pending handoff and ignores a late acknowledgement', async () => {
    const a = full(0), b = full(500)
    a.request('preview', pointer)
    a.events.emit('render-process-gone')
    expect(b.win.webContents.send.mock.lastCall![1].type).toBe('clear')
    a.request('rail', [a.rail])
    const pending = a.request('drop', pointer, payload)
    const ticket = b.win.webContents.send.mock.lastCall![1].ticket
    a.events.emit('render-process-gone')
    a.request('rail', [a.rail])
    b.request('ack', ticket, true)
    expect(await pending).toBe('rejected')
    expect(b.win.focus).not.toHaveBeenCalled()
  })
  it('does not deliver to a different window revealed between the release probe and commit', async () => {
    const a = full(0), b = full(500), c = full(500)
    a.request('preview', pointer)
    raiseFileTransferLayer(b.native)
    expect(await a.request('drop', pointer, payload)).toBe('rejected')
    expect(b.win.webContents.send).not.toHaveBeenCalled()
    expect(c.win.webContents.send.mock.lastCall![1].type).toBe('clear')
  })
  it('routes to the frontmost peer auxiliary in its own zoom, ignoring only the moving carrier', async () => {
    const a = full(0), b = full(500)
    const target = native(500, 2), carrier = native(500)
    a.children.set('floating', carrier.native)
    b.children.set('child', target.native)
    registerFileTransferChild(carrier.native, a.native, 'floating')
    registerFileTransferChild(target.native, b.native, 'child')
    raiseFileTransferLayer(target.native)
    raiseFileTransferLayer(carrier.native)
    cleanups.push(() => { forgetFileTransferLayer(target.native); forgetFileTransferLayer(carrier.native) })
    b.request('rail', [b.rail, { ...b.rail, windowId: 'child' }])
    const over = { ...pointer, point: { x: 570, y: 70 }, carrier: 'floating' }
    // The zoomed auxiliary's body covers the primary's rail at this point.
    expect(a.request('preview', pointer)).toBe('peer')
    expect(b.win.webContents.send.mock.lastCall![1]).toMatchObject({ windowId: 'main', x: 30 })
    a.request('rail', [a.rail, { ...a.rail, windowId: 'floating', y: 60 }])
    raiseFileTransferLayer(carrier.native)
    expect(a.request('preview', { ...over, carrier: null })).toBe('local')
    expect(a.request('preview', over)).toBe('peer')
    expect(b.win.webContents.send.mock.lastCall![1]).toMatchObject({ windowId: 'child', x: 35 })
    expect(target.win.moveTop).toHaveBeenCalledOnce()
    expect(b.raised).toHaveBeenLastCalledWith('child')
    expect(target.win.focus).not.toHaveBeenCalled()
    const result = a.request('drop', over, payload)
    const ticket = b.win.webContents.send.mock.lastCall![1].ticket
    b.request('ack', ticket, true)
    expect(await result).toEqual({ received: ticket })
    a.request('complete', ticket, true)
    expect(target.win.focus).toHaveBeenCalledOnce()
    expect(b.win.focus).not.toHaveBeenCalled()
  })
})
