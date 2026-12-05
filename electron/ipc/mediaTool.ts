import { app, shell, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { createFfmpegRuntime } from '../service/ffmpegRuntime'
import { resolveStagedMediaOutput } from '../service/stagedFilePolicy'
import { bufferedImportJobs } from '../service/embedded-browser/processing/buffered-import-jobs'
import { consumeWorkspaceMediaStart, releaseWorkspaceMediaStart, reserveWorkspaceMediaStart, runWorkspaceMediaTask } from '../service/embedded-browser/processing/workspace-media-tasks'
import { mediaStartInput, type WorkspaceMediaStart } from '../service/embedded-browser/contracts/media-selection'
import { ownsWorkspaceLibrary } from '../service/workspaceLibraryRoute'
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
    const filePath = await bufferedImportJobs.resolveOutput(event.sender, outputPath) ?? await resolveStagedMediaOutput(app.getPath('temp'), outputPath)
    if (!filePath) return false
    shell.showItemInFolder(filePath)
    return true
  })
  ipcMain.handle('media-tool:reserve-start', (event, intent: WorkspaceMediaStart) => {
    requireWorkspace(event)
    return reserveWorkspaceMediaStart(event.sender, intent)
  })
  ipcMain.handle('media-tool:release-start', (event, id: string) => {
    requireWorkspace(event)
    releaseWorkspaceMediaStart(event.sender, id)
  })
  ipcMain.handle('media-tool:process-file', async (
    event,
    payload: MediaToolProcessFileRequest & { libraryId?: number; startId?: string },
  ) => {
    requireWorkspace(event)
    const { inputFileName, inputUrl, operation, outputDirectoryPath } = payload
    const reserved = consumeWorkspaceMediaStart(event.sender, payload.startId, operation, [mediaStartInput({ source: 'library', name: inputFileName || '' })])
    if (payload.libraryId !== undefined && !(reserved ? reserved === payload.libraryId : ownsWorkspaceLibrary(event.sender, payload.libraryId))) throw new Error('INVALID_MEDIA_OWNER')
    return runWorkspaceMediaTask(event.sender, (signal, taskId) => processMediaToolFile({ inputFileName, inputUrl, operation, outputDirectoryPath }, signal, taskId), undefined, reserved)
  })
}
