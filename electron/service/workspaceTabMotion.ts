import type { BrowserWindow, Point, Screen } from 'electron'

// AppKit can deliver two stale frame adjustments for one cross-display move.
// Bound recovery per requested point and allow the final event to drain on drop.
const MAX_FRAME_CORRECTIONS = 4
const DROP_SETTLE_MS = 100

function validPosition(x: number, y: number) {
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 1000000 && Math.abs(y) <= 1000000
}

export function workspaceDisplayPoint(point?: Point) {
  if (!point || !validPosition(point.x, point.y)) return undefined
  // Keep a fractional pointer just above or left of a seam on that display.
  return { x: Math.floor(point.x) || 0, y: Math.floor(point.y) || 0 }
}

export function createWorkspaceTabMotion(win: BrowserWindow, screen: Pick<Screen, 'getDisplayNearestPoint' | 'getDisplayMatching'>, platform = process.platform) {
  let desired: { x: number; y: number; queued: boolean; corrections: number } | null = null
  let settle: ReturnType<typeof setTimeout> | null = null

  function cancel() {
    desired = null
    if (settle) clearTimeout(settle)
    settle = null
  }

  function onMove() {
    const goal = desired
    if (!goal || goal.queued || goal.corrections >= MAX_FRAME_CORRECTIONS || win.isDestroyed()) return
    const [x, y] = win.getPosition()
    if (x === goal.x && y === goal.y) return
    goal.queued = true
    // Leave the native move notification before setting the frame again, but
    // correct it before the next event-loop turn can present the stale frame.
    queueMicrotask(() => {
      goal.queued = false
      if (desired !== goal || win.isDestroyed()) return
      const [actualX, actualY] = win.getPosition()
      if (actualX === goal.x && actualY === goal.y) return
      goal.corrections++
      win.setPosition(goal.x, goal.y)
    })
  }

  function move(x: number, y: number) {
    if (!validPosition(x, y)) return
    // Electron's native int converter rejects JavaScript -0 at either desktop axis.
    const left = Math.round(x) || 0
    const top = Math.round(y) || 0
    if (platform === 'darwin') {
      if (desired?.x === left && desired.y === top && !settle) return
      cancel()
      desired = { x: left, y: top, queued: false, corrections: 0 }
    }
    win.setPosition(left, top)
  }

  function finish(releasedAt?: Point) {
    if (!desired || settle) return
    const pointer = workspaceDisplayPoint(releasedAt)
    if (pointer && !win.isFullScreen()) {
      const { id, workArea: area } = screen.getDisplayNearestPoint(pointer)
      const [width, height] = win.getSize()
      const { x, y } = desired
      const owner = screen.getDisplayMatching({ x, y, width, height })
      const canGrab = y >= area.y && y < area.y + area.height
        && pointer.y >= area.y && pointer.y < area.y + area.height
        && pointer.x >= area.x && pointer.x < area.x + area.width
      if (owner.id !== id || !canGrab) {
        // An oversized window keeps its size with the leading edge and title bar accessible.
        move(Math.max(area.x, Math.min(x, area.x + area.width - width)),
          Math.max(area.y, Math.min(y, area.y + area.height - height)))
      }
    }
    onMove()
    settle = setTimeout(cancel, DROP_SETTLE_MS)
    settle.unref()
  }

  function dispose() {
    cancel()
    win.off('move', onMove)
    win.off('will-move', cancel)
    win.off('will-resize', cancel)
    win.off('hide', cancel)
    win.off('minimize', cancel)
    win.off('enter-full-screen', cancel)
    win.off('closed', dispose)
  }
  if (platform === 'darwin') {
    win.on('move', onMove)
    win.on('will-move', cancel)
    win.on('will-resize', cancel)
    win.on('hide', cancel)
    win.on('minimize', cancel)
    win.on('enter-full-screen', cancel)
    win.once('closed', dispose)
  }

  return { move, finish, cancel, dispose }
}
