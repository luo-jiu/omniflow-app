import { app, session, type DownloadItem, type Session, type WebContents } from 'electron'
import fs from 'node:fs/promises'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { runtimeLogger } from '../runtimeLogger'
import { defaultProcessingTaskRegistry } from './embedded-browser/processing/task-registry'
import {
  NativeDownloadSession,
  type NativeDownloadSessionPayload,
} from './embedded-browser/processing/native-download-session'

export type EmbeddedBrowserDownloadPayload = NativeDownloadSessionPayload

export const EMBEDDED_BROWSER_PARTITION = 'persist:omniflow-embedded-browser'
const EMBEDDED_BROWSER_DOWNLOAD_DIRNAME = 'embedded-browser-downloads'
const EMBEDDED_BROWSER_DOWNLOAD_STALE_AFTER_MS = 24 * 60 * 60 * 1000

let embeddedBrowserSessionInstance: Session | null = null
let embeddedBrowserDownloadBridgeInitialized = false
const activeDownloads = new Map<string, EmbeddedBrowserDownloadPayload>()
const lastDownloadUrls = new WeakMap<WebContents, string[]>()

export function listActiveEmbeddedBrowserDownloads() {
  return [...activeDownloads.values()]
}

export async function cancelEmbeddedBrowserDownload(downloadId: string) {
  if (!activeDownloads.has(downloadId)) return false
  return (await defaultProcessingTaskRegistry.cancel({ kind: 'native-download', requestId: downloadId })) > 0
}

export function matchesLastEmbeddedBrowserDownload(contents: WebContents, url: string) {
  return lastDownloadUrls.get(contents)?.includes(url) ?? false
}

export function setLastEmbeddedBrowserDownload(contents: WebContents, urls?: string[]) {
  if (urls?.length) lastDownloadUrls.set(contents, urls)
  else lastDownloadUrls.delete(contents)
}

export function getEmbeddedBrowserDownloadStagingRoot() {
  return path.join(app.getPath('userData'), EMBEDDED_BROWSER_DOWNLOAD_DIRNAME)
}

export async function cleanupStaleEmbeddedBrowserDownloadFiles(options: {
  now?: number
  rootPath?: string
  staleAfterMs?: number
} = {}) {
  const configuredRootPath = String(options.rootPath || '').trim()
  const rootPath = path.resolve(configuredRootPath || getEmbeddedBrowserDownloadStagingRoot())
  const staleAfterMs = Number(options.staleAfterMs)
  const cutoff = (Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now())
    - (Number.isFinite(staleAfterMs) && staleAfterMs > 0
      ? staleAfterMs
      : EMBEDDED_BROWSER_DOWNLOAD_STALE_AFTER_MS)
  const entries = await fs.readdir(rootPath, { withFileTypes: true }).catch(() => [])
  let cleaned = 0
  await Promise.all(entries.map(async (entry) => {
    if (!entry.isFile() && !entry.isSymbolicLink()) {
      return
    }
    const filePath = path.join(rootPath, entry.name)
    const metadata = await fs.stat(filePath).catch(() => null)
    if (!metadata || metadata.mtimeMs > cutoff) {
      return
    }
    await fs.rm(filePath, { force: true })
    cleaned += 1
  }))
  return cleaned
}

function ensureEmbeddedBrowserDownloadRoot() {
  const root = getEmbeddedBrowserDownloadStagingRoot()
  if (!existsSync(root)) {
    mkdirSync(root, { recursive: true })
  }
  return root
}

function buildDownloadId() {
  return `embedded-browser-download-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function buildStagedDownloadName(fileName: string) {
  const safeName = String(fileName || 'download')
    .replace(/[/\\]/g, '_')
    .trim() || 'download'
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`
}

export function getEmbeddedBrowserSession() {
  if (!embeddedBrowserSessionInstance) {
    embeddedBrowserSessionInstance = session.fromPartition(EMBEDDED_BROWSER_PARTITION)
  }
  return embeddedBrowserSessionInstance
}

export async function cleanupEmbeddedBrowserDownloadFile(tempPath?: string): Promise<boolean> {
  const normalizedPath = path.resolve(String(tempPath || '').trim())
  if (!normalizedPath) {
    return false
  }

  const downloadRoot = path.resolve(getEmbeddedBrowserDownloadStagingRoot())
  if (normalizedPath !== downloadRoot && !normalizedPath.startsWith(`${downloadRoot}${path.sep}`)) {
    return false
  }

  await fs.rm(normalizedPath, { force: true })
  return true
}

export function initializeEmbeddedBrowserDownloadBridge(options: {
  emitDownload: (payload: EmbeddedBrowserDownloadPayload, downloadUrls?: string[]) => void
  resolveTabIdByWebContents: (webContents: WebContents) => string | null
}) {
  if (embeddedBrowserDownloadBridgeInitialized) {
    return
  }
  embeddedBrowserDownloadBridgeInitialized = true

  const handleWillDownload = (_event: Electron.Event, item: DownloadItem, webContents: WebContents) => {
    const tabId = options.resolveTabIdByWebContents(webContents) || undefined
    if (!tabId) {
      return
    }
    const downloadId = buildDownloadId()
    const fileName = item.getFilename() || 'download'
    const url = item.getURL() || ''
    const pageUrl = webContents.getURL() || undefined
    let tempPath: string
    try {
      tempPath = path.join(ensureEmbeddedBrowserDownloadRoot(), buildStagedDownloadName(fileName))
    } catch {
      const totalBytes = item.getTotalBytes()
      _event.preventDefault()
      options.emitDownload({
        downloadId, fileName, pageUrl, tabId, url, receivedBytes: 0,
        totalBytes, state: 'failed', error: '无法创建下载暂存目录',
      })
      return
    }
    const downloadUrls = [...new Set([url, ...item.getURLChain()])]
    setLastEmbeddedBrowserDownload(webContents, downloadUrls)
    let registration: ReturnType<typeof defaultProcessingTaskRegistry.register> | undefined
    const downloadSession = new NativeDownloadSession({
      cleanup: async (stagedPath) => {
        await cleanupEmbeddedBrowserDownloadFile(stagedPath)
      },
      downloadId,
      emit: payload => {
        if (payload.state === 'started' || payload.state === 'progress') {
          activeDownloads.set(downloadId, payload)
        } else {
          activeDownloads.delete(downloadId)
        }
        if (payload.state === 'completed') options.emitDownload(payload, downloadUrls)
        else options.emitDownload(payload)
      },
      fileName,
      item,
      onSettled: () => registration?.release(),
      pageUrl,
      tabId,
      tempPath,
      url,
    })
    try {
      registration = defaultProcessingTaskRegistry.register({
        cancel: () => downloadSession.cancel(),
        kind: 'native-download',
        settled: downloadSession.settled,
        // The source tab is display metadata. A browser transfer lives until it
        // finishes, its own download ID is cancelled, or the app shuts down.
        requestId: downloadId,
      })
      downloadSession.start()
    } catch (error) {
      registration?.release()
      _event.preventDefault()
      void cleanupEmbeddedBrowserDownloadFile(tempPath).catch(() => undefined)
      options.emitDownload({
        downloadId, fileName, pageUrl, tabId, url, receivedBytes: 0, totalBytes: 0,
        state: 'failed', error: '未能启动下载任务',
      })
      runtimeLogger.warn('embedded browser native download session failed to start', {
        error: error instanceof Error ? error.message : String(error),
        tabId,
      })
    }
  }

  const handledSessions = new Set<Session>()
  const candidateSessions = [session.defaultSession, getEmbeddedBrowserSession()].filter(Boolean)
  candidateSessions.forEach((candidate) => {
    if (handledSessions.has(candidate)) {
      return
    }
    handledSessions.add(candidate)
    candidate.on('will-download', handleWillDownload)
  })
}
