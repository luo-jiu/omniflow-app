import type { BrowserWindow } from 'electron'
import { release } from 'node:os'

import type { MainWindowPlatformOptions } from '../types'

function getTrafficLightPosition(toolbarInset: number) {
  // Darwin 25 (macOS 26) introduces larger native circles with different button metrics.
  const top = Number.parseInt(release(), 10) >= 25 ? 12 : 11
  return { x: 14, y: top + toolbarInset }
}

export function getMacOSMainWindowOptions(toolbarInset = 0): MainWindowPlatformOptions {
  return {
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: getTrafficLightPosition(toolbarInset),
    vibrancy: 'sidebar',
    visualEffectState: 'active',
  }
}

export function applyMacOSMainWindowBehavior(win: BrowserWindow, toolbarInset = 0) {
  win.setWindowButtonPosition(getTrafficLightPosition(toolbarInset))
}
