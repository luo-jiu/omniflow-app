import { EventEmitter } from 'node:events'
import type { BrowserWindow, Display, Rectangle } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWorkspaceTabMotion } from './workspaceTabMotion'

const upper = { id: 2, workArea: { x: -575, y: -1415, width: 2560, height: 1415 } } as Display
const lower = { id: 1, workArea: { x: 0, y: 38, width: 1512, height: 944 } } as Display

function setup(size = [880, 620], platform: NodeJS.Platform = 'darwin') {
  let point = [0, 0]
  const screen = {
    getDisplayNearestPoint: vi.fn(({ y }: { y: number }) => y < 0 ? upper : lower),
    getDisplayMatching: vi.fn((bounds: Rectangle) => bounds.y + bounds.height / 2 < 0 ? upper : lower),
  }
  const win = Object.assign(new EventEmitter(), {
    getPosition: () => point,
    getSize: () => size,
    isFullScreen: () => false,
    isDestroyed: () => false,
    setPosition: vi.fn((x: number, y: number) => { point = [x, y] }),
  })
  const motion = createWorkspaceTabMotion(win as unknown as BrowserWindow, screen, platform)
  function systemMove(x: number, y: number) {
    point = [x, y]
    win.emit('move')
  }
  return { motion, win, systemMove, screen }
}

afterEach(() => vi.useRealTimers())

describe('macOS tab window motion', () => {
  it('places a risky floating drop on the pointer display and settles that location', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { motion, win, systemMove, screen } = setup()
    motion.move(270, -56)
    systemMove(270, -1496)
    motion.finish({ x: 300, y: -0.25 })
    expect(screen.getDisplayNearestPoint).toHaveBeenCalledWith({ x: 300, y: -1 })
    expect(screen.getDisplayMatching).toHaveBeenCalledWith({ x: 270, y: -56, width: 880, height: 620 })
    systemMove(270, -56)
    await Promise.resolve()
    expect(win.getPosition()).toEqual([270, -620])
    vi.runAllTimers()
    motion.move(270, -55)
    motion.finish({ x: 300, y: 1 })
    expect(win.getPosition()).toEqual([270, lower.workArea.y])
    motion.dispose()
  })

  it('preserves a reachable spanning window and native rollback to its original position', () => {
    const { motion, win, screen } = setup()
    motion.move(270, -380)
    motion.finish({ x: 300, y: -324 })
    expect(win.setPosition.mock.calls).toEqual([[270, -380]])
    motion.move(270, -56)
    motion.finish()
    expect(screen.getDisplayNearestPoint).toHaveBeenCalledTimes(1)
    expect(win.getPosition()).toEqual([270, -56])
    motion.dispose()
  })

  it('keeps the leading edge reachable on a smaller display and leaves other platforms alone', () => {
    const { motion, win } = setup([1800, 1100])
    motion.move(-180, -42)
    motion.finish({ x: 10, y: 14 })
    expect(win.getPosition()).toEqual([lower.workArea.x, lower.workArea.y])
    motion.dispose()
    const other = setup([880, 620], 'win32')
    other.motion.move(270, -56)
    other.motion.finish({ x: 300, y: -1 })
    expect(other.screen.getDisplayNearestPoint).not.toHaveBeenCalled()
    expect(other.win.getPosition()).toEqual([270, -56])
  })

  it('coalesces stale screen adjustments and only reapplies the latest requested frame', async () => {
    const { motion, win, systemMove } = setup()
    motion.move(932, -304)
    systemMove(1105, -1440)
    systemMove(1405, -1747)
    motion.move(932, -305)
    await Promise.resolve()
    expect(win.setPosition).toHaveBeenCalledTimes(2)
    systemMove(1105, -1440)
    systemMove(1405, -1747)
    await Promise.resolve()
    expect(win.setPosition).toHaveBeenCalledTimes(3)
    expect(win.getPosition()).toEqual([932, -305])
    motion.move(932, -305)
    expect(win.setPosition).toHaveBeenCalledTimes(3)
  })

  it('settles the last drop and relinquishes geometry to ordinary window actions', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { motion, win, systemMove } = setup()
    motion.move(-14, -0.25)
    motion.finish()
    systemMove(932, -300)
    await Promise.resolve()
    expect(win.getPosition()).toEqual([-14, 0])
    vi.runAllTimers()
    systemMove(12, 14)
    await Promise.resolve()
    expect(win.getPosition()).toEqual([12, 14])
    for (const event of ['will-move', 'will-resize', 'hide', 'minimize', 'enter-full-screen', 'closed']) {
      motion.move(932, -304)
      systemMove(12, 15)
      win.emit(event)
      await Promise.resolve()
      expect(win.getPosition()).toEqual([12, 15])
    }
    expect(win.listenerCount('move')).toBe(0)
  })

  it('bounds retries for one request and cancels queued work when parked', async () => {
    const { motion, win, systemMove } = setup()
    motion.move(932, -304)
    for (let i = 0; i < 12; i++) {
      systemMove(1405, -1747)
      await Promise.resolve()
    }
    expect(win.setPosition).toHaveBeenCalledTimes(5)
    motion.move(932, -305)
    systemMove(1405, -1747)
    motion.cancel()
    await Promise.resolve()
    expect(win.getPosition()).toEqual([1405, -1747])
  })
})
