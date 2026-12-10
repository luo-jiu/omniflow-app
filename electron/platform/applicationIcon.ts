import { app, BrowserWindow, nativeImage, nativeTheme, systemPreferences, type Event, type NativeImage } from 'electron'
import path from 'node:path'

export function installSystemApplicationIcon(appRoot: string, platform = process.platform) {
  const directory = app.isPackaged
    ? path.join(process.resourcesPath, 'icons')
    : path.join(appRoot, 'build', 'icons')
  let currentPath: string | undefined
  let currentIcon: NativeImage | undefined

  const applyWindowIcon = (win: BrowserWindow) => {
    if (currentIcon && !win.isDestroyed()) win.setIcon(currentIcon)
  }
  const sync = () => {
    // The app's appearance preference can override nativeTheme.shouldUseDarkColors.
    const dark = platform === 'darwin'
      ? systemPreferences.getUserDefault('AppleInterfaceStyle', 'string') === 'Dark'
      : platform === 'win32' && nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
    const nextPath = path.join(directory, dark ? 'icon-dark.png' : 'icon.png')
    if (nextPath === currentPath) return
    const image = nativeImage.createFromPath(nextPath)
    if (image.isEmpty()) return
    currentPath = nextPath
    currentIcon = image
    if (platform === 'darwin') app.dock?.setIcon(image)
    else BrowserWindow.getAllWindows().forEach(applyWindowIcon)
  }

  if (platform === 'darwin') {
    const subscription = systemPreferences.subscribeNotification('AppleInterfaceThemeChangedNotification', sync)
    app.once('will-quit', () => systemPreferences.unsubscribeNotification(subscription))
  } else {
    const onWindowCreated = (_event: Event, win: BrowserWindow) => applyWindowIcon(win)
    app.on('browser-window-created', onWindowCreated)
    if (platform === 'win32') nativeTheme.on('updated', sync)
    app.once('will-quit', () => {
      app.off('browser-window-created', onWindowCreated)
      if (platform === 'win32') nativeTheme.off('updated', sync)
    })
  }
  sync()
}
