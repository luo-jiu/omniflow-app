import path from 'node:path'
import { dialog, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { SubtitleToolRequest, SubtitleToolResult } from '../../src/shared/subtitle-tool'
import { runWorkspaceMediaTask } from '../service/embedded-browser/processing/workspace-media-tasks'
import { saveVideoSubtitle, validSubtitleToolRequest } from '../service/subtitleTool'
import { onWorkspaceDocumentRelease, ownsWorkspaceLibrary } from '../service/workspaceLibraryRoute'

async function chooseOutput(owner: BrowserWindow, request: SubtitleToolRequest, signal: AbortSignal) {
  const stem = path.parse(request.fileName).name.replace(/[:*?"<>|]/g, '_').trim() || 'video'
  const extract = request.operation === 'extract'
  const selection = dialog.showSaveDialog(owner, {
    defaultPath: extract ? stem + '.' + request.streamIndex + '.srt' : stem + '.sub.mkv',
    filters: [extract ? { name: 'SubRip', extensions: ['srt'] } : { name: 'Matroska', extensions: ['mkv'] }],
    properties: ['createDirectory', 'dontAddToRecent'], showsTagField: false,
  })
  // A lock or logout must not wait for the OS dialog to be dismissed.
  const cancelled = new Promise<null>(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))
  const selected = await Promise.race([selection, cancelled])
  return selected && !selected.canceled ? selected.filePath : null
}

export function registerSubtitleToolIpc(owner: BrowserWindow, isTrustedFrame: (event: IpcMainInvokeEvent) => boolean) {
  const contents = owner.webContents
  const trusted = (event: IpcMainInvokeEvent) => !owner.isDestroyed() && !contents.isDestroyed() && isTrustedFrame(event)
  let running: { id: string; controller: AbortController } | undefined
  contents.ipc.handle('media-tool:cancel-video-subtitle', (event, taskId: unknown) => {
    if (trusted(event) && running && running.id === taskId) running.controller.abort()
  })
  contents.ipc.handle('media-tool:save-video-subtitle', async (event, request: unknown): Promise<SubtitleToolResult> => {
    if (!trusted(event) || running || !validSubtitleToolRequest(request)
      || !ownsWorkspaceLibrary(contents, request.libraryId)) return { status: 'failed' }
    const controller = new AbortController()
    running = { id: request.taskId, controller }
    const unsubscribe = onWorkspaceDocumentRelease(contents, () => controller.abort())
    try {
      return await runWorkspaceMediaTask<SubtitleToolResult>(contents, async (taskSignal, taskId) => {
        const signal = AbortSignal.any([controller.signal, taskSignal])
        const output = await chooseOutput(owner, request, signal)
        if (signal.aborted || !output || !trusted(event)
          || !ownsWorkspaceLibrary(contents, request.libraryId)) return { status: 'cancelled' }
        try {
          return await saveVideoSubtitle(contents, request, output, signal, taskId)
        } catch {
          // Never forward native paths, command lines or signed URLs over IPC.
          return { status: signal.aborted ? 'cancelled' : 'failed' }
        }
      })
    } catch {
      return { status: controller.signal.aborted ? 'cancelled' : 'failed' }
    } finally {
      unsubscribe()
      running = undefined
    }
  })
}
