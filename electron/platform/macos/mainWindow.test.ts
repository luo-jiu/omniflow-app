import type { BrowserWindow } from 'electron'
import { release } from 'node:os'
import { expect, it, vi } from 'vitest'

import { applyMacOSMainWindowBehavior, getMacOSMainWindowOptions } from './mainWindow'

vi.mock('node:os', () => ({ release: vi.fn() }))

it.each([
  ['24.6.0', 11],
  ['25.0.0', 12],
  ['26.2.1', 12],
])('aligns native traffic lights when running Darwin %s', (darwinRelease, y) => {
  vi.mocked(release).mockReturnValue(darwinRelease)
  const setWindowButtonPosition = vi.fn()
  const position = { x: 14, y }

  expect(getMacOSMainWindowOptions().trafficLightPosition).toEqual(position)
  applyMacOSMainWindowBehavior({ setWindowButtonPosition } as unknown as BrowserWindow)
  expect(setWindowButtonPosition).toHaveBeenCalledWith(position)
})
