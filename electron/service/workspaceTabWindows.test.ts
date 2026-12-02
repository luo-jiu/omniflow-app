import { EventEmitter } from 'node:events'
import type { BrowserWindow, HandlerDetails } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WORKSPACE_WINDOW_STACK, WORKSPACE_WINDOW_CLOSED, WORKSPACE_WINDOW_CONTROL, WORKSPACE_WINDOW_PREPARE } from '../../src/shared/workspace-tab-window'
const mocks = vi.hoisted(() => ({
  on: vi.fn(), off: vi.fn(),
  getDisplayNearestPoint: vi.fn(() => ({ workArea: { x: 0, y: -920, width: 1440, height: 920 } })),
}))
vi.mock('electron', () => ({ ipcMain: mocks, screen: {
  getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 900, height: 700 } }), getDisplayNearestPoint: mocks.getDisplayNearestPoint,
} }))
vi.mock('../platform', () => ({ applyMainWindowPlatformBehavior: vi.fn(), getMainWindowPlatformOptions: () => ({}) }))
import { installWorkspaceTabWindows } from './workspaceTabWindows'

function fixtureWindow() {
  const frame = { url: 'file:///app/index.html#/libraries/3', detached: false, isDestroyed: () => false }
  const webContents = Object.assign(new EventEmitter(), {
    ipc: { on: mocks.on, off: mocks.off, handle: vi.fn() }, mainFrame: frame, send: vi.fn(), isDestroyed: () => false, getZoomFactor: vi.fn(() => 1), setZoomFactor: vi.fn(), setWindowOpenHandler: vi.fn(),
  })
  const base = new EventEmitter()
  let visible = false, closed = false, minimized = false, fullscreen = false, opacity = 1
  return Object.assign(base, {
    webContents, isDestroyed: () => closed, getBounds: () => ({ x: 0, y: 0, width: 800, height: 500 }),
    getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 500 }),
    isVisible: () => visible, isMinimized: () => minimized, isFullScreen: () => fullscreen,
    setFullScreen: (value: boolean) => { fullscreen = value; base.emit(value ? 'enter-full-screen' : 'leave-full-screen') },
    minimize: () => { minimized = true; base.emit('minimize') },
    restore: () => { minimized = false; base.emit('restore') },
    showInactive: () => { visible = true; base.emit('show') }, hide: () => { visible = false; base.emit('hide') },
    moveTop: vi.fn(),
    getOpacity: () => opacity, setOpacity: (value: number) => { opacity = value },
    setIgnoreMouseEvents: vi.fn(), setPosition: vi.fn(), focus: vi.fn(),
    destroy() { closed = true; base.emit('closed') },
  })
}
function setup() {
  const owner = fixtureWindow()
  const host = installWorkspaceTabWindows(owner as unknown as BrowserWindow, 'file:///app/index.html')
  const event = { sender: owner.webContents, senderFrame: owner.webContents.mainFrame, returnValue: undefined as string | null | undefined }
  const prepare = mocks.on.mock.calls.find(([channel]) => channel === WORKSPACE_WINDOW_PREPARE)![1]
  const control = mocks.on.mock.calls.find(([channel]) => channel === WORKSPACE_WINDOW_CONTROL)![1]
  const request = (name: string) => ({ url: 'about:blank', frameName: name, features: '' }) as HandlerDetails
  function add(id = 'child') {
    prepare(event, id)
    expect(host.handlePopup(request(event.returnValue!))?.action).toBe('allow')
    const child = fixtureWindow()
    owner.webContents.emit('did-create-window', child, { frameName: event.returnValue })
    return child
  }
  return { owner, event, host, prepare, control, request, add }
}
beforeEach(() => vi.clearAllMocks())
describe('workspace tab native window ownership', () => {
  it('opens at the primary content area size in native DIP, bounded by the tear-off display', () => {
    const { owner, event, prepare, host, request } = setup()
    owner.webContents.getZoomFactor.mockReturnValue(1.25)
    const dimensions = (width: number, height: number) => {
      prepare(event, 'child', { pointer: { x: 480.5, y: -0.25 }, contentSize: { width, height } })
      return host.handlePopup(request(event.returnValue!))?.overrideBrowserWindowOptions
    }
    expect(dimensions(1032, 600)).toMatchObject({ x: 75, y: -835, width: 1290, height: 750 })
    expect(mocks.getDisplayNearestPoint).toHaveBeenLastCalledWith({ x: 480, y: -1 })
    expect(dimensions(1600, 1100)).toMatchObject({ width: 1440, height: 920 })
    expect(dimensions(240, 180)).toMatchObject({ width: 400, height: 280 })
    mocks.getDisplayNearestPoint.mockReturnValueOnce({ workArea: { x: 0, y: 0, width: 350, height: 240 } })
    expect(dimensions(900, 640)).toMatchObject({ width: 350, height: 240, minWidth: 350, minHeight: 240 })
    expect(dimensions(0, NaN)).toMatchObject({ width: 800, height: 500 })
  })

  it('binds a one-shot blank popup permit to the app library and the main frame', () => {
    const { owner, host, event, prepare, request } = setup()
    const subframe = { ...event, senderFrame: { ...event.senderFrame } }
    prepare(subframe, 'child')
    expect(subframe.returnValue).toBeNull()
    expect(host.handlePopup(request('omniflow-workspace-forged'))).toBeNull()
    prepare(event, 'child')
    const ticket = event.returnValue!
    expect(host.handlePopup({ ...request(ticket), url: 'https://untrusted.invalid' })?.action).toBe('deny')
    expect(host.handlePopup(request(ticket))).toBeNull()
    owner.webContents.mainFrame.url = 'file:///other.html#/libraries/3'
    prepare(event, 'child')
    expect(event.returnValue).toBeNull()
  })
  it('moves only registered children, parks without hiding the input window, then revokes on relock', () => {
    const { owner, host, event, add, control } = setup()
    const child = add()
    control(event, 'main', 'move', {x: 10, y: 20})
    expect(owner.setPosition).not.toHaveBeenCalled()
    control(event, 'child', 'show-passive')
    expect(child.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
    control(event, 'child', 'park')
    expect(child.isVisible()).toBe(true)
    expect(child.getOpacity()).toBe(0)
    expect(host.getWindow('child')).toBeNull()
    expect(host.getLayoutWindow('child', 4)).toBeNull()
    control(event, 'child', 'show')
    expect(child.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    expect(host.getWindow('child')).toBe(child)
    control(event, 'child', 'move', { x: -23.2, y: 45.9 })
    expect(child.setPosition).toHaveBeenCalledWith(-23, 46)
    host.relockLibraries([4])
    expect(child.isDestroyed()).toBe(false)
    host.relockLibraries([3])
    expect(child.isDestroyed()).toBe(true)
    expect(owner.webContents.send).toHaveBeenCalledWith(WORKSPACE_WINDOW_CLOSED, 'child', 'invalidated')
  })
  it('allows a macOS carrier to span displays and passes signed desktop coordinates as native integers', () => {
    const { owner, host, event, control, prepare, request } = setup()
    prepare(event, 'child')
    const permit = request(event.returnValue!)
    const options = host.handlePopup(permit)?.overrideBrowserWindowOptions
    expect(options?.enableLargerThanScreen).toBe(process.platform === 'darwin' ? true : undefined)
    const child = fixtureWindow()
    owner.webContents.emit('did-create-window', child, permit)
    control(event, 'child', 'move', { x: -23.8, y: -0 })
    control(event, 'child', 'move', { x: -0.5, y: -310.2 })
    control(event, 'child', 'move', { x: Number.NaN, y: 51 })
    control(event, 'child', 'move', { x: 1, y: Number.POSITIVE_INFINITY })
    expect(child.setPosition.mock.calls).toEqual([[-24, 0], [0, -310]])
  })
  it('distinguishes a native close from forced disposal', () => {
    const { owner, add } = setup()
    add().destroy()
    expect(owner.webContents.send).toHaveBeenCalledWith(WORKSPACE_WINDOW_CLOSED, 'child', 'closed')
    add().webContents.emit('render-process-gone')
    expect(owner.webContents.send).toHaveBeenLastCalledWith(WORKSPACE_WINDOW_CLOSED, 'child', 'invalidated')
  })
  it('publishes eligible layers in native stacking order without stealing focus on a raise', () => {
    const { owner, add, event, control } = setup()
    owner.showInactive()
    const child = add()
    const stack = () => owner.webContents.send.mock.calls.filter(([channel]) => channel === WORKSPACE_WINDOW_STACK).at(-1)?.[1]
    control(event, 'child', 'show')
    expect(stack()).toEqual([{ id: 'child', visible: true, fullscreen: false }, { id: 'main', visible: true, fullscreen: false }])
    owner.hide()
    expect(stack()[1].visible).toBe(false)
    owner.showInactive()
    child.minimize()
    expect(stack()[0].visible).toBe(false)
    child.restore()
    control(event, 'main', 'raise')
    expect(stack().map((item: { id: string }) => item.id)).toEqual(['main', 'child'])
    expect(owner.focus).not.toHaveBeenCalled()
    child.setFullScreen(true)
    expect(stack()[1]).toEqual({ id: 'child', visible: true, fullscreen: true })
    child.setFullScreen(false)
    expect(stack()[1].fullscreen).toBe(false)
    control(event, 'child', 'park')
    expect(stack()[1].visible).toBe(false)
    control(event, 'child', 'show')
    expect(child.moveTop).toHaveBeenCalled()
    expect(stack()[0].id).toBe('child')
  })
  it('allows same-library hash changes and drops auxiliaries when the owning document changes', () => {
    const { owner, add } = setup()
    const child = add()
    owner.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: owner.webContents.mainFrame.url + '?selected=5' })
    expect(child.isDestroyed()).toBe(false)
    owner.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: owner.webContents.mainFrame.url })
    expect(child.isDestroyed()).toBe(true)
    owner.destroy()
    expect(mocks.off.mock.calls.map(([channel]) => channel)).toEqual([WORKSPACE_WINDOW_PREPARE, WORKSPACE_WINDOW_CONTROL])
  })
})
