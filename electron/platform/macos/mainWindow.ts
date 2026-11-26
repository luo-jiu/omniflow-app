import type { BrowserWindow } from 'electron'
import { release } from 'node:os'

import type { MainWindowPlatformOptions } from '../types'

function getTrafficLightPosition() {
  // Darwin 25 (macOS 26) introduces larger native circles with different button metrics.
  return { x: 14, y: Number.parseInt(release(), 10) >= 25 ? 12 : 11 }
}

export function getMacOSMainWindowOptions(): MainWindowPlatformOptions {
  return {
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: getTrafficLightPosition(),
    vibrancy: 'sidebar',
    visualEffectState: 'active',
  }
}

export function applyMacOSMainWindowBehavior(win: BrowserWindow) {
  win.setWindowButtonPosition(getTrafficLightPosition())
}
