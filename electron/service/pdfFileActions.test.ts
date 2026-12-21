import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { registerPdfFileActions } from './pdfFileActions'
import { openLocalFilePreview, releaseWindowPreviews } from './local-file-preview'

const host = vi.hoisted(() => ({
  getPath: vi.fn(),
  handle: vi.fn(),
  showSaveDialog: vi.fn(),
  openPath: vi.fn(),
  download: vi.fn(),
}))
vi.mock('electron', () => ({
  app: { getPath: host.getPath },
  dialog: { showSaveDialog: host.showSaveDialog },
  ipcMain: { handle: host.handle },
  shell: { openPath: host.openPath },
}))
vi.mock('./fileTransfer', () => ({ downloadUrlToFile: host.download }))

const PDF = Buffer.from('%PDF-1.4\n%%EOF\n')
const DATA = `data:application/pdf;base64,${PDF.toString('base64')}`
const HTTP = 'http://object-storage.test/library/file.pdf?signature=not-for-logs'

type Handler = (event: IpcMainInvokeEvent, action: unknown, source: unknown, fileName?: unknown) => Promise<'ok' | 'cancel'>
let temporaryRoot: string
const appUrl = 'http://localhost:8849/'
let senderFrame: { url: string; detached: boolean; isDestroyed: () => boolean }
let win: BrowserWindow
let event: IpcMainInvokeEvent
let handle: Handler

beforeEach(async () => {
  vi.resetAllMocks()
  temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'pdf-actions-test-'))
  host.getPath.mockReturnValue(temporaryRoot)
  host.openPath.mockResolvedValue('')
  host.download.mockImplementation(async (_url: string, destination: string) => writeFile(destination, PDF))
  senderFrame = { url: `${appUrl}#/libraries/3`, detached: false, isDestroyed: () => false }
  const sender = Object.assign(new EventEmitter(), { mainFrame: senderFrame, isDestroyed: () => false })
  win = { webContents: sender, isDestroyed: () => false } as unknown as BrowserWindow
  event = { sender, senderFrame } as unknown as IpcMainInvokeEvent
  registerPdfFileActions({ getMainWindow: () => win, appDocumentUrl: appUrl })
  expect(host.handle.mock.calls[0]?.[0]).toBe('pdf:file-action')
  handle = host.handle.mock.calls[0][1] as Handler
})

afterEach(async () => {
  releaseWindowPreviews(event.sender)
  await rm(temporaryRoot, { recursive: true, force: true })
})

describe('PDF desktop actions', () => {
  it('saves a local preview from the registered file and rejects a revoked URL', async () => {
    const source = path.join(temporaryRoot, 'local.pdf')
    const target = path.join(temporaryRoot, 'export.pdf')
    await writeFile(source, PDF)
    const { url } = await openLocalFilePreview(event.sender, source)
    host.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target })
    await expect(handle(event, 'save', url)).resolves.toBe('ok')
    expect(await readFile(target)).toEqual(PDF)
    releaseWindowPreviews(event.sender)
    await expect(handle(event, 'open', url)).rejects.toThrow('无法在系统阅读器打开 PDF')
    expect(host.download).not.toHaveBeenCalled()
    expect(host.openPath).not.toHaveBeenCalled()
  })
  it('opens a private copy under a PDF name and reaps old copies', async () => {
    const previewRoot = path.join(temporaryRoot, 'omniflow-pdf-preview')
    const staleDirectory = path.join(previewRoot, 'pdf-stale')
    await mkdir(staleDirectory, { recursive: true })
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000)
    await utimes(staleDirectory, old, old)

    await expect(handle(event, 'open', DATA, '报告')).resolves.toBe('ok')
    const openedPath = host.openPath.mock.calls[0][0]
    expect(path.basename(openedPath)).toBe('报告.pdf')
    expect(path.dirname(path.dirname(openedPath))).toBe(previewRoot)
    await expect(readFile(openedPath)).resolves.toEqual(PDF)
    expect(await readdir(previewRoot)).toEqual([path.basename(path.dirname(openedPath))])
  })

  it('rejects popups, subframes and different app documents', async () => {
    const popup = { ...event, sender: Object.assign(new EventEmitter(), { mainFrame: senderFrame }) } as unknown as IpcMainInvokeEvent
    const child = { ...event, senderFrame: { ...senderFrame } } as unknown as IpcMainInvokeEvent
    await expect(handle(popup, 'open', DATA)).rejects.toThrow('来源无效')
    await expect(handle(child, 'open', DATA)).rejects.toThrow('来源无效')
    senderFrame.url = `${appUrl}other.html#/libraries/3`
    await expect(handle(event, 'open', DATA)).rejects.toThrow('来源无效')
    expect(host.openPath).not.toHaveBeenCalled()
    expect(host.getPath).not.toHaveBeenCalled()
  })

  it('reclaims staging when the OS refuses to open the PDF', async () => {
    host.openPath.mockResolvedValue('failure')
    await expect(handle(event, 'open', HTTP, '报告.pdf')).rejects.toThrow('无法在系统阅读器打开 PDF')
    expect(host.download).toHaveBeenCalledWith(HTTP, expect.any(String), {}, 0, Infinity, expect.any(AbortSignal))
    await expect(readdir(path.join(temporaryRoot, 'omniflow-pdf-preview'))).resolves.toEqual([])
  })

  it('cancels a desktop save before downloading or creating output', async () => {
    host.showSaveDialog.mockResolvedValue({ canceled: true })
    await expect(handle(event, 'save', HTTP, '报告.pdf')).resolves.toBe('cancel')
    expect(host.showSaveDialog).toHaveBeenCalledWith(win, expect.objectContaining({ defaultPath: '报告.pdf' }))
    expect(host.download).not.toHaveBeenCalled()
    expect(await readdir(temporaryRoot)).toEqual([])
  })

  it('stages validated payloads and preserves the old file when validation fails', async () => {
    const target = path.join(temporaryRoot, '报告.pdf')
    await writeFile(target, 'old')
    host.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target })
    host.download.mockImplementationOnce(async (_url: string, destination: string) => writeFile(destination, '<html>Expired</html>'))
    await expect(handle(event, 'save', HTTP, '报告.pdf')).rejects.toThrow(/^无法保存 PDF$/)
    await expect(readFile(target, 'utf8')).resolves.toBe('old')

    await expect(handle(event, 'save', HTTP, '报告.pdf')).resolves.toBe('ok')
    await expect(readFile(target)).resolves.toEqual(PDF)
    expect(await readdir(temporaryRoot)).toEqual(['报告.pdf'])
    expect(host.openPath).not.toHaveBeenCalled()
  })
})
