import type { BrowserWindow } from 'electron'

function getChromiumPageZoomShortcutAction(input: Electron.Input): 'zoom-in' | 'zoom-out' | 'reset' | null {
  if (input.type !== 'keyDown' || !(input.meta || input.control)) {
    return null
  }

  const key = (input.key || '').toLowerCase()
  const code = input.code || ''
  if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') {
    return 'zoom-in'
  }
  if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') {
    return 'zoom-out'
  }
  if (key === '0' || code === 'Digit0' || code === 'Numpad0') {
    return 'reset'
  }
  return null
}

export function handleViewerZoomShortcut(
  input: Electron.Input, target: BrowserWindow, owner: BrowserWindow, workspaceWindowId?: string,
) {
  const action = getChromiumPageZoomShortcutAction(input)
  if (!action) return false
  target.webContents.setZoomFactor(1)
  owner.webContents.send('app:viewer-zoom-shortcut', workspaceWindowId ? { action, workspaceWindowId } : { action })
  return true
}
