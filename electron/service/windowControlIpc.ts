import { app, BrowserWindow, ipcMain, nativeTheme } from 'electron'

type WindowControlIpcOptions = {
  getMainWindow: (sender?: Electron.WebContents) => BrowserWindow | null
}

const WINDOW_ACTIVATE_TOPMOST_DURATION_MS = 240

export function registerWindowControlIpcHandlers(options: WindowControlIpcOptions) {
  ipcMain.handle('window-get-full-screen', (event) => {
    const win = options.getMainWindow(event.sender)
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return false
    return win.isFullScreen()
  })

  ipcMain.on('window-minimize', (event) => {
    const targetWindow = BrowserWindow.fromWebContents(event.sender) ?? options.getMainWindow(event.sender)
    targetWindow?.minimize()
  })

  ipcMain.on('window-maximize', (event) => {
    const targetWindow = BrowserWindow.fromWebContents(event.sender) ?? options.getMainWindow(event.sender)
    if (!targetWindow || targetWindow.isDestroyed()) {
      return
    }

    if (targetWindow.isMaximized()) {
      targetWindow.unmaximize()
    } else {
      targetWindow.maximize()
    }
  })

  ipcMain.on('window-close', (event) => {
    const targetWindow = BrowserWindow.fromWebContents(event.sender) ?? options.getMainWindow(event.sender)
    targetWindow?.close()
  })

  ipcMain.on('window-set-theme-source', (event, source: 'light' | 'dark' | 'system') => {
    if (event.sender === options.getMainWindow(event.sender)?.webContents && event.senderFrame === event.sender.mainFrame && ['light', 'dark', 'system'].includes(source)) {
      nativeTheme.themeSource = source
    }
  })

  ipcMain.handle('window-activate', (event, temporaryOnTop: boolean = false) => {
    const targetWindow = BrowserWindow.fromWebContents(event.sender) ?? options.getMainWindow(event.sender)
    if (!targetWindow || targetWindow.isDestroyed()) {
      return false
    }

    if (targetWindow.isMinimized()) {
      targetWindow.restore()
    }
    if (!targetWindow.isVisible()) {
      targetWindow.show()
    }

    if (process.platform === 'darwin') {
      app.focus({ steal: true })
    } else {
      app.focus()
    }

    if (typeof targetWindow.moveTop === 'function') {
      targetWindow.moveTop()
    }
    targetWindow.focus()

    if (temporaryOnTop && !targetWindow.isAlwaysOnTop()) {
      targetWindow.setAlwaysOnTop(true, 'screen-saver')
      setTimeout(() => {
        if (!targetWindow.isDestroyed()) {
          targetWindow.setAlwaysOnTop(false)
        }
      }, WINDOW_ACTIVATE_TOPMOST_DURATION_MS)
    }
    return true
  })
}
