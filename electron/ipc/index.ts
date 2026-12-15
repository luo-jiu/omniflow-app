// 统一注册 ipcMain通信

import { ipcMain, type BrowserWindow } from 'electron'
import { registerFileIpc } from './file'
// import { registerConfigIpc } from './config'
import { registerSystemIpc } from './system'
import { registerHttpIpc } from './http'
import { registerMediaToolIpc } from './mediaTool'
import { registerImagePreviewIpc } from './imagePreview'
import { registerFileTransferIpc } from './fileTransfer'
import { registerAIServiceIpc } from './aiService'
import { registerAgentIpc } from './agent'
import { registerQQMusicLyricsIpc } from './qqMusicLyrics'
import { registerLibraryAccessLockIpc } from '../service/libraryAccessLockIpc'
import type { AppLocale } from '../../src/shared/i18n/locale'

export default function registerIpcHandlers(options: {
  getMainWindow: (sender?: Electron.WebContents) => BrowserWindow | null
  getWindows?: () => BrowserWindow[]
  onLibraryRelock?: (ids: readonly number[]) => void
  getLocale?: (window: BrowserWindow) => AppLocale
  appDocumentUrl: string
}) {
  registerFileIpc(ipcMain)
  // registerConfigIpc(ipcMain)
  registerSystemIpc(ipcMain)
  const libraryAccess = registerLibraryAccessLockIpc(options.getMainWindow, __OMNIFLOW_API_BASE_URL__, options.onLibraryRelock, options.getWindows, {
    getLocale: options.getLocale, appDocumentUrl: options.appDocumentUrl,
  })
  void libraryAccess.startCliBroker().catch(() => console.warn('[library-access] CLI authorization socket unavailable'))
  registerHttpIpc(ipcMain, libraryAccess, options)
  registerMediaToolIpc(ipcMain, options.getMainWindow)
  registerImagePreviewIpc(ipcMain)
  registerFileTransferIpc()
  registerAIServiceIpc(ipcMain, options)
  registerAgentIpc(ipcMain, options)
  registerQQMusicLyricsIpc(ipcMain, options)
  return { revokeLibraryUnlocks: libraryAccess.clear, stopCliBroker: libraryAccess.stopCliBroker, libraryUnlockProof: libraryAccess.proofFor }
}
