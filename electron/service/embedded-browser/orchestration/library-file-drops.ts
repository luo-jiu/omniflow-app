import type { WebContentsView } from 'electron'
import { stat } from 'node:fs/promises'
import type {
  LibraryFileBrowserDropResult,
  LibraryFileBrowserDropPayload,
} from '@/features/file-transfer/model/file-transfer'
import { EmbeddedBrowserDroppedFileStore } from '../../embeddedBrowserDroppedFileStore'
import {
  cleanupEmbeddedBrowserOpenFile,
  cleanupEmbeddedBrowserOpenFileSync,
  stageEmbeddedBrowserOpenFile,
  EMBEDDED_BROWSER_LIBRARY_FILE_DROP_MAX_BYTES,
  dispatchEmbeddedBrowserFileDrop,
} from '../../embeddedBrowserOpenFile'
import { getFileTransferDownloadUrlBroker } from '../../fileTransferRuntime'

function normalizeLibraryFileDropPayload(
  payload: Record<string, unknown>,
): LibraryFileBrowserDropPayload | null {
  const claimId = String(payload.claimId || '').trim()
  const fileName = String(payload.fileName || '').trim()
  const mimeType = String(payload.mimeType || '').trim()
  const pageUrl = String(payload.pageUrl || '').trim()
  const frameCoordinateSupported = payload.frameCoordinateSupported === true
  const clientX = Number(payload.clientX)
  const clientY = Number(payload.clientY)
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(claimId) || !fileName || fileName.length > 255) {
    return null
  }
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return null
  }
  try {
    const parsedPageUrl = new URL(pageUrl)
    if (!['http:', 'https:'].includes(parsedPageUrl.protocol)) return null
  } catch {
    return null
  }
  return {
    claimId,
    clientX: Math.max(0, clientX),
    clientY: Math.max(0, clientY),
    fileName,
    frameCoordinateSupported,
    mimeType: mimeType || undefined,
    pageUrl,
  }
}

function hasEmbeddedBrowserDocument(view: WebContentsView, pageUrl: string) {
  const normalizeDocumentUrl = (value: string) => {
    try {
      const parsed = new URL(value)
      parsed.hash = ''
      return parsed.toString()
    } catch {
      return ''
    }
  }
  const normalizedPageUrl = normalizeDocumentUrl(pageUrl)
  if (!normalizedPageUrl) return false
  const mainFrame = view.webContents.mainFrame
  return [mainFrame, ...mainFrame.framesInSubtree]
    .some((frame) => normalizeDocumentUrl(frame.url) === normalizedPageUrl)
}

export function createLibraryDrops(
  getView: (tabId: string) => WebContentsView | null,
  isActiveTab: (tabId: string) => boolean,
  emit: (result: LibraryFileBrowserDropResult) => void,
) {
  const requestsByTab = new Map<string, Set<AbortController>>()
  const files = new EmbeddedBrowserDroppedFileStore({
    cleanupFile: cleanupEmbeddedBrowserOpenFile,
    cleanupFileSync: cleanupEmbeddedBrowserOpenFileSync,
  })

  function begin(tabId: string) {
    cancelEmbeddedBrowserLibraryFileDropRequests(tabId)
    const request = new AbortController()
    const requests = requestsByTab.get(tabId) || new Set<AbortController>()
    requests.add(request)
    requestsByTab.set(tabId, requests)
    return request
  }

  function isCurrent(tabId: string, request: AbortController) {
    return !request.signal.aborted
      && requestsByTab.get(tabId)?.has(request) === true
  }

  function finish(tabId: string, request: AbortController) {
    const requests = requestsByTab.get(tabId)
    if (!requests) return
    requests.delete(request)
    if (requests.size === 0) {
      requestsByTab.delete(tabId)
    }
  }

  function cancelEmbeddedBrowserLibraryFileDropRequests(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    const requests = requestsByTab.get(normalizedTabId)
    requestsByTab.delete(normalizedTabId)
    requests?.forEach((request) => request.abort())
  }

  function cleanupEmbeddedBrowserDroppedFilesForTab(tabId: string) {
    void files.releaseTab(String(tabId || '').trim())
  }

  async function handleLibraryFileDropPayload(tabId: string, rawPayload: Record<string, unknown>) {
    const normalizedTabId = String(tabId || '').trim()
    const payload = normalizeLibraryFileDropPayload(rawPayload)
    if (!normalizedTabId || !payload) return
    if (!isActiveTab(normalizedTabId)) return
    if (!payload.frameCoordinateSupported) {
      emit({
        error: '暂不支持拖入跨域 iframe，请使用网页主页面的上传区域',
        fileName: payload.fileName,
        status: 'failed',
        tabId: normalizedTabId,
      })
      return
    }
    const request = begin(normalizedTabId)
    emit({
      fileName: payload.fileName,
      status: 'preparing',
      tabId: normalizedTabId,
    })

    let stagedPath = ''
    let retained = false
    try {
      const broker = getFileTransferDownloadUrlBroker()
      if (!broker) throw new Error('文件传输服务不可用')
      const claim = await broker.waitForResolvedClaim(
        payload.claimId,
        payload.fileName,
        request.signal,
      )
      if (!isCurrent(normalizedTabId, request)) {
        throw new Error('网页已切换，文件未交付')
      }
      stagedPath = await stageEmbeddedBrowserOpenFile(
        claim.sourceUrl,
        claim.fileName,
        {},
        {
          maxBytes: EMBEDDED_BROWSER_LIBRARY_FILE_DROP_MAX_BYTES,
          signal: request.signal,
        },
      )
      const view = getView(normalizedTabId)
      if (
        !view
        || view.webContents.isDestroyed()
        || !hasEmbeddedBrowserDocument(view, payload.pageUrl)
        || !isCurrent(normalizedTabId, request)
      ) {
        throw new Error('网页已切换，文件未交付')
      }
      const stagedFile = await stat(stagedPath)
      if (!isCurrent(normalizedTabId, request)) {
        throw new Error('网页已切换，文件未交付')
      }
      files.retain(normalizedTabId, stagedPath, stagedFile.size)
      retained = true
      const delivered = await dispatchEmbeddedBrowserFileDrop(view, stagedPath, {
        x: payload.clientX,
        y: payload.clientY,
      })
      if (!delivered) throw new Error('当前网页位置没有接收这个文件')
      stagedPath = ''
      emit({
        fileName: claim.fileName,
        status: 'delivered',
        tabId: normalizedTabId,
      })
    } catch (error) {
      if (stagedPath) {
        if (retained) {
          const released = await files.release(normalizedTabId, stagedPath)
          if (!released) await cleanupEmbeddedBrowserOpenFile(stagedPath).catch(() => undefined)
        } else {
          await cleanupEmbeddedBrowserOpenFile(stagedPath).catch(() => undefined)
        }
      }
      if (isCurrent(normalizedTabId, request)) {
        emit({
          error: error instanceof Error ? error.message : String(error),
          fileName: payload.fileName,
          status: 'failed',
          tabId: normalizedTabId,
        })
      }
    } finally {
      finish(normalizedTabId, request)
    }
  }

  return {
    handleLibraryFileDropPayload, cancelEmbeddedBrowserLibraryFileDropRequests, cleanupEmbeddedBrowserDroppedFilesForTab,
    hasTab: (tabId: string) => requestsByTab.has(tabId) || files.hasTab(tabId),
    disposeSync() {
      for (const tabId of requestsByTab.keys()) cancelEmbeddedBrowserLibraryFileDropRequests(tabId)
      files.disposeSync()
    },
  }
}
