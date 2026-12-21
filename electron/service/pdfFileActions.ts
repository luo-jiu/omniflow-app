import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { normalizeDownloadFileName } from '../../src/features/file-transfer/model/download-file-name'
import { downloadUrlToFile } from './fileTransfer'
import { isLocalFileUrl } from '../../src/shared/local-file-preview'
import { stageLocalPreview } from './local-file-preview'

const PDF_DATA_PREFIX = 'data:application/pdf;base64,'
// Only inline data URLs need an IPC payload bound. Disk-backed previews stream.
const MAX_INLINE_PDF_BYTES = 32 * 1024 * 1024
const OPEN_FILE_TTL_MS = 24 * 60 * 60 * 1000
const OPEN_FILE_PREFIX = 'pdf-'

function documentIdentity(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl)
    url.hash = ''
    return url.href
  } catch {
    return null
  }
}

function getPdfFileName(fileName: unknown) {
  const name = normalizeDownloadFileName(typeof fileName === 'string' ? fileName : '文档')
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`
}

function getPdfSource(value: unknown): string {
  if (typeof value === 'string') {
    if (isLocalFileUrl(value)) return value
    if (value.startsWith(PDF_DATA_PREFIX)) {
      if (value.length > PDF_DATA_PREFIX.length + Math.ceil(MAX_INLINE_PDF_BYTES / 3) * 4) {
        throw new Error('Inline PDF payload too large')
      }
      return value
    }
    try {
      const url = new URL(value)
      if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return value
    } catch {
      // Report a generic error without exposing the document URL.
    }
  }
  throw new Error('PDF 来源无效')
}

async function writePdf(input: string, destination: string, signal: AbortSignal, owner: Electron.WebContents) {
  if (isLocalFileUrl(input)) {
    await stageLocalPreview(owner, input, 'pdf', destination, signal)
  } else if (input.startsWith(PDF_DATA_PREFIX)) {
    const bytes = Buffer.from(input.slice(PDF_DATA_PREFIX.length), 'base64')
    if (bytes.length > MAX_INLINE_PDF_BYTES) throw new Error('Inline PDF payload too large')
    await writeFile(destination, bytes, { mode: 0o600, signal })
  } else {
    await downloadUrlToFile(input, destination, {}, 0, Number.POSITIVE_INFINITY, signal)
  }
  const file = await open(destination, 'r')
  try {
    // PDF readers allow a short prefix before the header.
    const header = Buffer.alloc(1024)
    const { bytesRead } = await file.read(header, 0, header.length, 0)
    if (!header.subarray(0, bytesRead).includes('%PDF-')) throw new Error('文件不是有效的 PDF')
  } finally {
    await file.close()
  }
}

async function pruneOpenedPdfs(root: string) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const cutoff = Date.now() - OPEN_FILE_TTL_MS
  await Promise.all(entries.filter(entry => entry.isDirectory() && entry.name.startsWith(OPEN_FILE_PREFIX)).map(async entry => {
    const candidate = path.join(root, entry.name)
    const stats = await lstat(candidate).catch(() => null)
    if (stats?.isDirectory() && stats.mtimeMs < cutoff) {
      await rm(candidate, { recursive: true, force: true }).catch(() => undefined)
    }
  }))
}

export function registerPdfFileActions(options: {
  getMainWindow: (sender?: Electron.WebContents) => BrowserWindow | null
  appDocumentUrl: string
}) {
  const trustedDocument = documentIdentity(options.appDocumentUrl)
  let active = false

  function getTrustedWindow(event: IpcMainInvokeEvent) {
    const win = options.getMainWindow(event.sender)
    const frame = event.senderFrame
    if (!win || win.isDestroyed() || event.sender !== win.webContents || !frame
      || frame !== event.sender.mainFrame || frame.detached || frame.isDestroyed()
      || !trustedDocument || documentIdentity(frame.url) !== trustedDocument) {
      return null
    }
    return win
  }

  ipcMain.handle('pdf:file-action', async (event, action: unknown, source: unknown, fileName: unknown): Promise<'ok' | 'cancel'> => {
    const win = getTrustedWindow(event)
    if (!win) throw new Error('PDF 操作来源无效')
    if (action !== 'open' && action !== 'save') throw new Error('PDF 操作无效')
    const input = getPdfSource(source)
    const name = getPdfFileName(fileName)
    if (active) return 'cancel'
    active = true
    const abort = new AbortController()
    const cancel = () => abort.abort()
    event.sender.once('destroyed', cancel)
    let stagingDirectory: string | undefined
    let retain = false
    try {
      if (action === 'save') {
        const selection = await dialog.showSaveDialog(win, {
          defaultPath: name,
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
          showsTagField: false,
        })
        if (selection.canceled || !selection.filePath || getTrustedWindow(event) !== win) return 'cancel'
        // Stage beside the selected file so the final replacement is on this filesystem.
        stagingDirectory = await mkdtemp(path.join(path.dirname(selection.filePath), '.omniflow-pdf-'))
        const stagedFile = path.join(stagingDirectory, 'document.pdf')
        await writePdf(input, stagedFile, abort.signal, event.sender)
        if (getTrustedWindow(event) !== win) return 'cancel'
        await rename(stagedFile, selection.filePath)
      } else {
        const root = path.join(app.getPath('temp'), 'omniflow-pdf-preview')
        await mkdir(root, { recursive: true, mode: 0o700 })
        await pruneOpenedPdfs(root)
        stagingDirectory = await mkdtemp(path.join(root, OPEN_FILE_PREFIX))
        const stagedFile = path.join(stagingDirectory, name)
        await writePdf(input, stagedFile, abort.signal, event.sender)
        if (getTrustedWindow(event) !== win) return 'cancel'
        const openError = await shell.openPath(stagedFile)
        if (openError) throw new Error('系统阅读器无法打开 PDF')
        retain = true
      }
      return 'ok'
    } catch {
      if (abort.signal.aborted) return 'cancel'
      throw new Error(action === 'open' ? '无法在系统阅读器打开 PDF' : '无法保存 PDF')
    } finally {
      event.sender.removeListener('destroyed', cancel)
      if (stagingDirectory && !retain) {
        await rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined)
      }
      active = false
    }
  })
}
