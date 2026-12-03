import { app, shell, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { createFfmpegRuntime } from '../service/ffmpegRuntime'
import { resolveStagedMediaOutput } from '../service/stagedFilePolicy'
import {
  processMediaToolFile,
  type MediaToolProcessFileRequest,
} from '../service/mediaToolFfmpegService'

export function registerMediaToolIpc(ipcMain: IpcMain, getOwner: (sender: WebContents) => BrowserWindow | null) {
  const runtime = createFfmpegRuntime()
  function requireWorkspace(event: IpcMainInvokeEvent) {
    const owner = getOwner(event.sender)
    if (!owner || owner.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame || event.senderFrame?.detached) {
      throw new Error('Invalid media tool window')
    }
  }
  ipcMain.handle('media-tool:ffmpeg-status', event => {
    requireWorkspace(event)
    return runtime.status()
  })
  ipcMain.handle('media-tool:install-ffmpeg', event => {
    requireWorkspace(event)
    return runtime.install()
  })
  ipcMain.handle('media-tool:ffmpeg-download-page', event => {
    requireWorkspace(event)
    return shell.openExternal('https://ffmpeg.org/download.html')
  })
  ipcMain.handle('media-tool:reveal-staged-output', async (event, outputPath: string) => {
    requireWorkspace(event)
    const filePath = await resolveStagedMediaOutput(app.getPath('temp'), outputPath)
    if (!filePath) return false
    shell.showItemInFolder(filePath)
    return true
  })
  ipcMain.handle('media-tool:process-file', async (
    event,
    payload: MediaToolProcessFileRequest,
  ) => {
    requireWorkspace(event)
    const { inputFileName, inputUrl, operation, outputDirectoryPath } = payload
    return processMediaToolFile({ inputFileName, inputUrl, operation, outputDirectoryPath })
  })
}
