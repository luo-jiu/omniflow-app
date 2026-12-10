import { EventEmitter } from 'node:events'
import path from 'node:path'
import { app, BrowserWindow, nativeTheme, systemPreferences } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { installSystemApplicationIcon } from './applicationIcon'

vi.mock('electron', () => ({
  app: Object.assign(new EventEmitter(), { isPackaged: false, dock: { setIcon: vi.fn() } }),
  BrowserWindow: { getAllWindows: vi.fn() },
  nativeImage: { createFromPath: (source: string) => ({ source, isEmpty: () => false }) },
  nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: true, shouldUseDarkColorsForSystemIntegratedUI: false }),
  systemPreferences: { subscribeNotification: vi.fn(), unsubscribeNotification: vi.fn(), getUserDefault: vi.fn() },
}))

const icon = (name: string) => expect.objectContaining({ source: path.join('root', 'build', 'icons', name) })

afterEach(() => {
  app.emit('will-quit')
  vi.clearAllMocks()
})

it('tracks macOS defaults even while the application uses a forced dark appearance', () => {
  vi.mocked(systemPreferences.getUserDefault).mockReturnValue('')
  vi.mocked(systemPreferences.subscribeNotification).mockReturnValue(12)
  installSystemApplicationIcon('root', 'darwin')
  expect(app.dock!.setIcon).toHaveBeenLastCalledWith(icon('icon.png'))
  const [notification, changed] = vi.mocked(systemPreferences.subscribeNotification).mock.calls[0]
  expect(notification).toBe('AppleInterfaceThemeChangedNotification')
  vi.mocked(systemPreferences.getUserDefault).mockReturnValue('Dark')
  changed('AppleInterfaceThemeChangedNotification', {}, '')
  expect(app.dock!.setIcon).toHaveBeenLastCalledWith(icon('icon-dark.png'))
  app.emit('will-quit')
  expect(systemPreferences.unsubscribeNotification).toHaveBeenCalledWith(12)
})

it('uses the Windows system color for existing windows and windows opened after a theme change', () => {
  const win = { isDestroyed: () => false, setIcon: vi.fn() }
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([win as unknown as BrowserWindow])
  installSystemApplicationIcon('root', 'win32')
  expect(win.setIcon).toHaveBeenLastCalledWith(icon('icon.png'))
  Object.assign(nativeTheme, { shouldUseDarkColorsForSystemIntegratedUI: true })
  nativeTheme.emit('updated')
  expect(win.setIcon).toHaveBeenLastCalledWith(icon('icon-dark.png'))
  const child = { isDestroyed: () => false, setIcon: vi.fn() }
  app.emit('browser-window-created', {}, child)
  expect(child.setIcon).toHaveBeenCalledWith(icon('icon-dark.png'))
})
