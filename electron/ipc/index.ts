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

export default function registerIpcHandlers(options: { getMainWindow: (sender?: Electron.WebContents) => BrowserWindow | null; getWindows?: () => BrowserWindow[]; onLibraryRelock?: (ids: readonly number[]) => void }) {
  registerFileIpc(ipcMain)
  // registerConfigIpc(ipcMain)
  registerSystemIpc(ipcMain)
  const libraryAccess = registerLibraryAccessLockIpc(options.getMainWindow, __OMNIFLOW_API_BASE_URL__, options.onLibraryRelock, options.getWindows)
  registerHttpIpc(ipcMain, libraryAccess)
  registerMediaToolIpc(ipcMain, options.getMainWindow)
  registerImagePreviewIpc(ipcMain)
  registerFileTransferIpc()
  registerAIServiceIpc(ipcMain, options)
  registerAgentIpc(ipcMain, options)
  registerQQMusicLyricsIpc(ipcMain, options)
  return { revokeLibraryUnlocks: libraryAccess.clear, libraryUnlockProof: libraryAccess.proofFor }
}
