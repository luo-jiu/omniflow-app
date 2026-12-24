import type { BrowserWindow } from 'electron'

import {
  applyMacOSMainWindowBehavior,
  getMacOSMainWindowOptions,
} from './macos/mainWindow'
import type { MainWindowPlatformOptions } from './types'
import {
  applyWindowsMainWindowBehavior,
  getWindowsMainWindowOptions,
} from './windows/mainWindow'

const DEFAULT_MAIN_WINDOW_OPTIONS: MainWindowPlatformOptions = {
  titleBarStyle: 'default',
}

export function getMainWindowPlatformOptions(
  platform: NodeJS.Platform = process.platform,
  toolbarInset = 0,
): MainWindowPlatformOptions {
  if (platform === 'darwin') {
    return getMacOSMainWindowOptions(toolbarInset)
  }
  if (platform === 'win32') {
    return getWindowsMainWindowOptions()
  }
  return DEFAULT_MAIN_WINDOW_OPTIONS
}

export function applyMainWindowPlatformBehavior(
  win: BrowserWindow,
  platform: NodeJS.Platform = process.platform,
  toolbarInset = 0,
) {
  if (platform === 'darwin') {
    applyMacOSMainWindowBehavior(win, toolbarInset)
    return
  }
  if (platform === 'win32') {
    applyWindowsMainWindowBehavior(win)
  }
}

// Updating a live window must not re-register platform lifecycle listeners.
export function updateMainWindowToolbarInset(win: BrowserWindow, toolbarInset: number) {
  if (process.platform === 'darwin' && !win.isDestroyed()) applyMacOSMainWindowBehavior(win, toolbarInset)
}
