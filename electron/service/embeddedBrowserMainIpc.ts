import type { EmbeddedBrowserMedia } from './embeddedBrowserMedia'
import type { CapturedMediaPreviewBridge } from './embedded-browser/processing/captured-media-preview'
import type { HlsPreviewBridge } from './embedded-browser/contracts/hls-preview'
import type { HlsSelectionInspection } from './embedded-browser/contracts/hls'
import type { BrowserWorkspaceHost } from '../../src/shared/browser-workspace-host'
import { ipcMain } from 'electron'
import { recommendedTransferBufferMiB, setBrowserTransferBufferMiB } from './embedded-browser/processing/transfer-buffer-policy'
import { consumeWorkspaceMediaStart } from './embedded-browser/processing/workspace-media-tasks'
import { mediaStartInput } from './embedded-browser/contracts/media-selection'
import { CAPTURE_FEATURES, type BufferedLibraryBridge, type CaptureFeature } from './embedded-browser/contracts/captured-resource'
import type {
  EmbeddedBrowserBounds,
  EmbeddedBrowserCapturedResourceMergePayload,
  EmbeddedBrowserCapturedResourceMergeResponse,
  EmbeddedBrowserCapturedResourceSavePayload,
  EmbeddedBrowserCapturedResourceTranscodePayload,
  EmbeddedBrowserFaviconResolvePayload,
  EmbeddedBrowserHlsDownloadPayload,
  EmbeddedBrowserHlsSelectionPayload,
  EmbeddedBrowserHlsRecordingDiscardPayload,
  EmbeddedBrowserHlsRecordingStartPayload,
  EmbeddedBrowserHlsRecordingStopPayload,
  EmbeddedBrowserHlsTrackMergePayload,
  EmbeddedBrowserHlsPlanDownloadPayload,
  EmbeddedBrowserHlsPlanRetryPayload,
  EmbeddedBrowserHlsTaskEventPayload,
  EmbeddedBrowserMpdDownloadPayload,
  EmbeddedBrowserMpdPlanDownloadPayload,
  EmbeddedBrowserDirectFileDownloadPayload,
  EmbeddedBrowserCapturedResourceDownloadPayload,
  EmbeddedBrowserDashRecordingDiscardPayload,
  EmbeddedBrowserDashRecordingStartPayload,
  EmbeddedBrowserDashRecordingStopPayload,
  EmbeddedBrowserDashTaskEventPayload,
} from './embeddedBrowserMainTypes'
import type {
  EmbeddedBrowserCookie,
  EmbeddedBrowserCookieFilter,
} from './embeddedBrowserCookieService'
import type {
  EmbeddedBrowserCaptureRuleSet,
} from './embedded-browser/contracts/capture-settings'
import type {
  EmbeddedBrowserExternalToolDispatchRequest,
  EmbeddedBrowserExternalToolReceipt,
  EmbeddedBrowserExternalToolKey,
  EmbeddedBrowserExternalToolOption,
  EmbeddedBrowserExternalToolSettings,
} from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import type { EmbeddedBrowserSavedPasswordEntry } from './embeddedBrowserPasswordTypes'
import type { EmbeddedBrowserCatchToolkitStatePayload } from './embeddedBrowserCatchToolkitPageBridge'
import type { EmbeddedBrowserExtractedResourcePayload } from './embeddedBrowserResourcePageBridge'
import type {
  EmbeddedBrowserStagePageDragRequest,
  EmbeddedBrowserStagedPageDragFile,
} from '@/features/file-transfer/model/browser-drag-transfer'

import type { EmbeddedBrowserHistory } from './embeddedBrowserHistory'

type EmbeddedBrowserMainIpcHandlers = {
  media: Pick<EmbeddedBrowserMedia, 'list' | 'command'>
  processMediaSelection: (sender: Electron.WebContents, request: import('./embedded-browser/contracts/media-selection').WorkspaceMediaSelectionRequest) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>
  readSiteSecurity: (sender: Electron.WebContents, tabId: string) => import('../../src/shared/browser-site-security').BrowserSiteSecurity | null
  readSiteCookieCount: (sender: Electron.WebContents, tabId: string) => Promise<{ origin: string; count: number } | null>
  history: Pick<EmbeddedBrowserHistory, 'suggest' | 'removeSuggestion' | 'list' | 'remove' | 'previewClear' | 'clear'>
  getOwner: (sender: Electron.WebContents) => Electron.WebContents | null
  ownsTab: (sender: Electron.WebContents, tabId: string) => boolean
  ownsLibraryTab: (sender: Electron.WebContents, tabId: string, libraryId: number) => boolean
  listActiveDownloads: (sender: Electron.WebContents) => unknown
  stageCaptureStream: (sender: Electron.WebContents, id: string) => boolean
  sendCaptureStreamPart: (sender: Electron.WebContents, ticket: import('./embedded-browser/contracts/capture-upload').CaptureStreamTicket) => Promise<unknown>
  keepCaptureUploadQueued: (sender: Electron.WebContents, id: string) => boolean
  sendCaptureUploadParts: (sender: Electron.WebContents, batch: import('./embedded-browser/contracts/capture-upload').CaptureUploadBatch) => Promise<unknown>
  cancelDownload: (sender: Electron.WebContents, downloadId: string) => Promise<boolean>
  setMemorySaver: (sender: Electron.WebContents, settings: unknown, visibleTabs: unknown) => void
  getPagePrivateBytes: (sender: Electron.WebContents, tabId: string) => Promise<number | null>
  activateTab: (sender: Electron.WebContents, tabId: string | null, host?: BrowserWorkspaceHost) => void | Promise<void>
  cleanupDownloadFile: (sender: Electron.WebContents, tempPath: string) => Promise<boolean>
  acknowledgeDownloadHandoff: (sender: Electron.WebContents, downloadId: string) => Promise<boolean>
  clearCapturedResources: (tabId: string) => unknown
  openCapturedMediaPreview: CapturedMediaPreviewBridge['openCapturedMediaPreview']
  closeCapturedMediaPreview: CapturedMediaPreviewBridge['closeCapturedMediaPreview']
  probeCapturedVideoSize: (tabId: string, resourceId: string, requestId: string) => Promise<{ width: number; height: number } | null>
  cancelResourcePreview: (tabId: string, requestId: string) => Promise<number>
  inspectResource: (
    tabId: string,
    resourceId: string,
    encoding: 'base64' | 'utf8',
    previewRequestId?: string,
  ) => Promise<unknown>
  clearBrowserCache: (tabId: string) => Promise<boolean>
  clearCatchMediaCache: (tabId: string) => Promise<boolean>
  reserveTaskStart: (sender: Electron.WebContents, tabId: string, requestId: string) => void
  takeTaskStart: (sender: Electron.WebContents, tabId: string, requestId: unknown) => boolean
  closeLibrary: (sender: Electron.WebContents, libraryId: number) => Promise<number>
  closeAll: (sender: Electron.WebContents) => void | Promise<void>
  closeTab: (sender: Electron.WebContents, tabId: string) => void | Promise<void>
  deactivate: (sender: Electron.WebContents, host?: BrowserWorkspaceHost) => void | Promise<void>
  openHlsPreview: HlsPreviewBridge['openHlsPreview']
  readHlsPreview: HlsPreviewBridge['readHlsPreview']
  closeHlsPreview: HlsPreviewBridge['closeHlsPreview']
  inspectHlsSelection: (tabId: string, payload: EmbeddedBrowserHlsSelectionPayload) => Promise<HlsSelectionInspection>
  downloadHlsManifest: (
    tabId: string,
    payload: EmbeddedBrowserHlsDownloadPayload,
  ) => Promise<unknown>
  startHlsRecording: (
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingStartPayload,
  ) => Promise<unknown>
  stopHlsRecording: (
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingStopPayload,
  ) => Promise<unknown>
  discardHlsRecording: (
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingDiscardPayload,
  ) => Promise<unknown>
  startDashRecording: (
    tabId: string,
    payload: EmbeddedBrowserDashRecordingStartPayload,
  ) => Promise<unknown>
  stopDashRecording: (
    tabId: string,
    payload: EmbeddedBrowserDashRecordingStopPayload,
  ) => Promise<unknown>
  discardDashRecording: (
    tabId: string,
    payload: EmbeddedBrowserDashRecordingDiscardPayload,
  ) => Promise<unknown>
  downloadHlsTracks: (
    tabId: string,
    payload: EmbeddedBrowserHlsTrackMergePayload,
  ) => Promise<unknown>
  downloadHlsPlan: (
    tabId: string,
    payload: EmbeddedBrowserHlsPlanDownloadPayload,
  ) => Promise<unknown>
  retryHlsPlanFailed: (
    tabId: string,
    payload: EmbeddedBrowserHlsPlanRetryPayload,
  ) => Promise<unknown>
  downloadMpdManifest: (
    tabId: string,
    payload: EmbeddedBrowserMpdDownloadPayload,
  ) => Promise<unknown>
  downloadMpdPlan: (
    tabId: string,
    payload: EmbeddedBrowserMpdPlanDownloadPayload,
  ) => Promise<unknown>
  downloadDirectFile: (
    tabId: string,
    payload: EmbeddedBrowserDirectFileDownloadPayload,
  ) => Promise<unknown>
  downloadCapturedResource: (
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceDownloadPayload,
  ) => Promise<unknown>
  exportResource: (tabId: string, resourceKey: string) => Promise<boolean>
  getCatchToolkitState: (tabId: string) => Promise<unknown>
  goBack: (tabId: string) => Promise<void>
  goForward: (tabId: string) => Promise<void>
  listCapturedResources: (tabId: string) => unknown
  listDownloadHandoff: (sender: Electron.WebContents) => Promise<unknown>
  listHlsTaskSnapshots: (tabId: string) => EmbeddedBrowserHlsTaskEventPayload[]
  listDashTaskSnapshots: (tabId: string) => EmbeddedBrowserDashTaskEventPayload[]
  inspectCaptureTempFiles: BufferedLibraryBridge['inspectCaptureTempFiles']
  clearCaptureTempFiles: BufferedLibraryBridge['clearCaptureTempFiles']
  openLegacyCaptureTempFolder: BufferedLibraryBridge['openLegacyCaptureTempFolder']
  openLegacyCaptureWorkFolder: BufferedLibraryBridge['openLegacyCaptureWorkFolder']
  releaseBufferedImportForCleanup: (sender: Electron.WebContents, directory: string) => boolean
  stageBufferedLibraryExport: BufferedLibraryBridge['stageBufferedLibraryExport']
  finishBufferedLibraryExport: BufferedLibraryBridge['finishBufferedLibraryExport']
  mergeMseResources: (
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceMergePayload,
  ) => Promise<unknown>
  navigate: (sender: Electron.WebContents, tabId: string, url: string, host?: BrowserWorkspaceHost) => Promise<void>
  openMappedFile: (
    sender: Electron.WebContents,
    tabId: string,
    pageUrl: string,
    sourceUrl: string,
    fileName: string,
    host?: BrowserWorkspaceHost,
  ) => Promise<void>
  openResource: (tabId: string, resourceKey: string) => Promise<boolean>
  openTab: (sender: Electron.WebContents, tabId: string, url?: string, host?: BrowserWorkspaceHost) => Promise<void>
  readResource: (tabId: string, resourceKey: string) => Promise<EmbeddedBrowserExtractedResourcePayload | null>
  reload: (tabId: string) => Promise<void>
  resetPageStorage: (tabId: string) => Promise<boolean>
  resolveFavicon: (payload: EmbeddedBrowserFaviconResolvePayload) => Promise<unknown>
  pickCatchMediaPlayer: (tabId: string, picking?: boolean) => Promise<boolean>
  restartCatchMediaCapture: (tabId: string) => Promise<boolean>
  saveResource: (
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceSavePayload,
  ) => Promise<unknown>
  setBounds: (sender: Electron.WebContents, bounds: EmbeddedBrowserBounds, host?: BrowserWorkspaceHost) => void | Promise<void>
  stagePageDrag: (sender: Electron.WebContents, input: EmbeddedBrowserStagePageDragRequest) => Promise<EmbeddedBrowserStagedPageDragFile[]>
  setCaptureFeature: (tabId: string, feature: CaptureFeature, enabled: boolean) => Promise<unknown>
  reloadWithDeepSearch: (tabId: string, url: string) => Promise<unknown>
  startCapturedResources: (tabId: string) => unknown
  startDeepResourceCapture: (tabId: string) => Promise<unknown>
  stopCapturedResources: (tabId: string) => unknown
  transcodeResource: (
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceTranscodePayload,
    acceptedLibrary?: number,
  ) => Promise<unknown>
  updateCatchToolkitState: (
    tabId: string,
    payload: Partial<EmbeddedBrowserCatchToolkitStatePayload>,
  ) => Promise<unknown>
  getCookies: (filter?: EmbeddedBrowserCookieFilter) => Promise<EmbeddedBrowserCookie[]>
  removeCookie: (id: string) => Promise<void>
  removeCookiesByDomain: (domain: string, ids: string[]) => Promise<void>
  removeAllCookies: () => Promise<void>
  getResourceCaptureRules: () => Promise<EmbeddedBrowserCaptureRuleSet>
  updateResourceCaptureRules: (ruleSet: EmbeddedBrowserCaptureRuleSet) => Promise<EmbeddedBrowserCaptureRuleSet>
  resetResourceCaptureRules: () => Promise<EmbeddedBrowserCaptureRuleSet>
  getExternalToolSettings: () => Promise<EmbeddedBrowserExternalToolSettings>
  updateExternalToolSettings: (settings: EmbeddedBrowserExternalToolSettings) => Promise<EmbeddedBrowserExternalToolSettings>
  resetExternalToolSettings: () => Promise<EmbeddedBrowserExternalToolSettings>
  listEnabledExternalTools: () => Promise<EmbeddedBrowserExternalToolOption[]>
  dispatchExternalTool: (
    toolKey: EmbeddedBrowserExternalToolKey,
    payload: EmbeddedBrowserExternalToolDispatchRequest,
  ) => Promise<EmbeddedBrowserExternalToolReceipt>
  listPasswords: () => EmbeddedBrowserSavedPasswordEntry[]
  getDecryptedPassword: (id: string, sender: Electron.WebContents) => Promise<string>
  saveCapturedCredential: (credentialRequestId: string, sender: Electron.WebContents) => Promise<EmbeddedBrowserSavedPasswordEntry>
  deleteSitePasswords: (domain: string, ids: string[]) => void
  deletePassword: (id: string) => boolean
  deleteAllPasswords: () => void
  blacklistDomain: (domain: string) => void
  listBlacklistedDomains: () => string[]
  removeBlacklistedDomain: (domain: string) => void
  isBlacklistedDomain: (domain: string) => boolean
  autoFillPassword: (tabId: string, passwordId: string, documentId: string) => Promise<{ username: string } | null>
}

export function registerEmbeddedBrowserMainIpcHandlers(handlers: EmbeddedBrowserMainIpcHandlers) {
  const isWorkspaceOwner = (event: Electron.IpcMainInvokeEvent) => (
    event.sender != null && event.senderFrame != null && !event.senderFrame.detached
    && event.senderFrame === event.sender.mainFrame && handlers.getOwner(event.sender) === event.sender
  )
  type IpcHandler = Parameters<typeof ipcMain.handle>[1]
  function workspaceRequest(channel: string, handler: IpcHandler) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isWorkspaceOwner(event)) throw new Error('无效的浏览器工作区')
      return handler(event, ...args)
    })
  }

  function tabRequest(channel: string, handler: IpcHandler) {
    workspaceRequest(channel, (event, tabId, ...args) => {
      if (!handlers.ownsTab(event.sender, tabId)) throw new Error('网页不属于当前工作区')
      return handler(event, tabId, ...args)
    })
  }

  // Starting a task may need async destination staging after its click. A reservation
  // is single-use and applies only to a start, never to other commands for a parked tab.
  function taskStartRequest(channel: string, handler: IpcHandler) {
    workspaceRequest(channel, (event, tabId, payload) => {
      const reserved = handlers.takeTaskStart(event.sender, tabId, payload?.captureSave?.downloadId ?? payload?.requestId)
      if (!reserved && !handlers.ownsTab(event.sender, tabId)) throw new Error('网页不属于当前工作区')
      return handler(event, tabId, payload)
    })
  }
  tabRequest('embedded-browser:task:reserve-start', (event, tabId, requestId) => handlers.reserveTaskStart(event.sender, tabId, requestId))
  workspaceRequest('embedded-browser:task:release-start', (event, tabId, requestId) => { handlers.takeTaskStart(event.sender, tabId, requestId) })

  workspaceRequest('embedded-browser:memory-saver:set', (event, settings, visible) => handlers.setMemorySaver(event.sender, settings, visible))
  workspaceRequest('embedded-browser:transfer-buffer:recommended', () => recommendedTransferBufferMiB)
  workspaceRequest('embedded-browser:transfer-buffer:set', (_event, limitMiB) => setBrowserTransferBufferMiB(limitMiB))
  tabRequest('embedded-browser:page-private-bytes', (event, tabId) => handlers.getPagePrivateBytes(event.sender, tabId))
  workspaceRequest('browser-media:list', event => handlers.media.list(event.sender))
  workspaceRequest('browser-media:command', (event, target, command) => handlers.media.command(event.sender, target, command))
  tabRequest('embedded-browser:site-security:read', (event, tabId) => handlers.readSiteSecurity(event.sender, tabId))
  tabRequest('embedded-browser:site-security:cookie-count', (event, tabId) => handlers.readSiteCookieCount(event.sender, tabId))
  workspaceRequest('embedded-browser:history:suggest', (event, query) => handlers.history.suggest(event.sender, query))
  workspaceRequest('embedded-browser:history:remove-suggestion', (event, token) => handlers.history.removeSuggestion(event.sender, token))
  workspaceRequest('embedded-browser:history:list', (event, input) => handlers.history.list(event.sender, input))
  workspaceRequest('embedded-browser:history:remove', (event, id) => handlers.history.remove(event.sender, id))
  workspaceRequest('embedded-browser:history:preview-clear', (event, range) => handlers.history.previewClear(event.sender, range))
  workspaceRequest('embedded-browser:history:clear', (event, token) => handlers.history.clear(event.sender, token))

  ipcMain.handle('embedded-browser:open-tab', async (event, tabId: string, url?: string, host?: BrowserWorkspaceHost) => (
    isWorkspaceOwner(event) && handlers.openTab(event.sender, tabId, url, host)
  ))

  ipcMain.handle('embedded-browser:activate-tab', (event, tabId: string | null, host?: BrowserWorkspaceHost) => (
    isWorkspaceOwner(event) && handlers.activateTab(event.sender, tabId, host)
  ))

  ipcMain.handle('embedded-browser:navigate', async (event, tabId: string, url: string, host?: BrowserWorkspaceHost) => (
    isWorkspaceOwner(event) && handlers.navigate(event.sender, tabId, url, host)
  ))

  workspaceRequest('embedded-browser:resolve-favicon', async (_event, payload: EmbeddedBrowserFaviconResolvePayload) => (
    handlers.resolveFavicon(payload)
  ))

  ipcMain.handle(
    'embedded-browser:open-mapped-file',
    async (event, tabId: string, pageUrl: string, sourceUrl: string, fileName: string, host?: BrowserWorkspaceHost) => (
      isWorkspaceOwner(event) && handlers.openMappedFile(event.sender, tabId, pageUrl, sourceUrl, fileName, host)
    ),
  )

  tabRequest('embedded-browser:reload', async (_event, tabId: string) => handlers.reload(tabId))
  tabRequest('embedded-browser:clear-cache-reload', async (_event, tabId: string) => handlers.clearBrowserCache(tabId))
  tabRequest('embedded-browser:reset-page-storage', async (_event, tabId: string) => handlers.resetPageStorage(tabId))
  tabRequest('embedded-browser:go-back', async (_event, tabId: string) => handlers.goBack(tabId))
  tabRequest('embedded-browser:go-forward', async (_event, tabId: string) => handlers.goForward(tabId))

  tabRequest('embedded-browser:resource:list', (_event, tabId: string) => handlers.listCapturedResources(tabId))
  tabRequest(
    'embedded-browser:resource:list-hls-task-snapshots',
    (_event, tabId: string) => handlers.listHlsTaskSnapshots(tabId),
  )
  tabRequest('embedded-browser:resource:set-feature', (_event, tabId: string, feature: CaptureFeature, enabled: boolean) => {
    if (!CAPTURE_FEATURES.includes(feature) || typeof enabled !== 'boolean') return null
    return handlers.setCaptureFeature(tabId, feature, enabled)
  })
  tabRequest('embedded-browser:resource:start', (_event, tabId: string) => handlers.startCapturedResources(tabId))
  tabRequest('embedded-browser:resource:reload-deep-search', (_event, tabId: string, url: string) => (
    typeof url === 'string' ? handlers.reloadWithDeepSearch(tabId, url) : 'unavailable'
  ))
  tabRequest('embedded-browser:resource:stop', (_event, tabId: string) => handlers.stopCapturedResources(tabId))
  tabRequest('embedded-browser:resource:clear', (_event, tabId: string) => handlers.clearCapturedResources(tabId))
  tabRequest(
    'embedded-browser:resource:inspect',
    async (_event, tabId: string, resourceId: string, encoding: 'base64' | 'utf8', previewRequestId?: string) => (
      handlers.inspectResource(tabId, resourceId, encoding, previewRequestId)
    ),
  )

  tabRequest('embedded-browser:resource:probe-video-size', (_event, tabId, id, requestId) => handlers.probeCapturedVideoSize(tabId, id, requestId))
  tabRequest('embedded-browser:resource:open-media-preview', (_event, tabId, id) => handlers.openCapturedMediaPreview(tabId, id))
  tabRequest('embedded-browser:resource:close-media-preview', (_event, tabId, id) => handlers.closeCapturedMediaPreview(tabId, id))
  tabRequest('embedded-browser:resource:cancel-preview', (_event, tabId, requestId) => handlers.cancelResourcePreview(tabId, requestId))
  tabRequest('embedded-browser:resource:open', async (_event, tabId: string, resourceId: string) => (
    handlers.openResource(tabId, resourceId)
  ))
  tabRequest('embedded-browser:resource:export', async (_event, tabId: string, resourceId: string) => (
    handlers.exportResource(tabId, resourceId)
  ))
  tabRequest('embedded-browser:resource:read', async (_event, tabId: string, resourceId: string) => (
    handlers.readResource(tabId, resourceId)
  ))
  tabRequest('embedded-browser:resource:catch-toolkit:get-state', async (_event, tabId: string) => (
    handlers.getCatchToolkitState(tabId)
  ))
  tabRequest(
    'embedded-browser:resource:catch-toolkit:update-state',
    async (_event, tabId: string, payload: Partial<EmbeddedBrowserCatchToolkitStatePayload>) => (
      handlers.updateCatchToolkitState(tabId, payload)
    ),
  )
  tabRequest('embedded-browser:resource:catch-toolkit:clear-cache', async (_event, tabId: string) => (
    handlers.clearCatchMediaCache(tabId)
  ))
  tabRequest('embedded-browser:resource:catch-toolkit:pick-player', async (_event, tabId: string, picking = true) => (
    typeof picking === 'boolean' && handlers.pickCatchMediaPlayer(tabId, picking)
  ))
  tabRequest('embedded-browser:resource:catch-toolkit:restart', async (_event, tabId: string) => (
    handlers.restartCatchMediaCapture(tabId)
  ))
  workspaceRequest('embedded-browser:workspace:process-media', (event, request) => handlers.processMediaSelection(event.sender, request))
  workspaceRequest('embedded-browser:capture-temp:inspect', () => handlers.inspectCaptureTempFiles())
  workspaceRequest('embedded-browser:capture-temp:clear', () => handlers.clearCaptureTempFiles())
  workspaceRequest('embedded-browser:capture-temp:open-legacy-import', () => handlers.openLegacyCaptureTempFolder())
  workspaceRequest('embedded-browser:capture-temp:open-legacy-work', () => handlers.openLegacyCaptureWorkFolder())
  workspaceRequest('embedded-browser:capture-temp:release', (event, directory) => handlers.releaseBufferedImportForCleanup(event.sender, directory))
  tabRequest('embedded-browser:resource:stage-buffered-import', (_event, tabId, selection) =>
    handlers.stageBufferedLibraryExport(tabId, selection))
  tabRequest('embedded-browser:resource:finish-buffered-import', (_event, tabId, receiptId, imported) =>
    handlers.finishBufferedLibraryExport(tabId, receiptId, imported === true))
  function authorizeMediaStart(event: Electron.IpcMainInvokeEvent, tabId: string, id: string | undefined, action: string, inputs: string[]) {
    const libraryId = consumeWorkspaceMediaStart(event.sender, id, action, inputs.map(resourceId => mediaStartInput({ source: 'capture', tabId, resourceId })))
    if (!(libraryId ? handlers.ownsLibraryTab(event.sender, tabId, libraryId) : handlers.ownsTab(event.sender, tabId))) throw new Error('INVALID_MEDIA_OWNER')
    return libraryId
  }
  workspaceRequest(
    'embedded-browser:resource:merge-mse',
    async (event, tabId: string, payload: EmbeddedBrowserCapturedResourceMergePayload) => {
      authorizeMediaStart(event, tabId, payload?.startId, 'merge', payload?.networkTrackIds ?? [payload?.audioResourceId, payload?.videoResourceId])
      return handlers.mergeMseResources(tabId, payload)
    },
  )
  tabRequest(
    'embedded-browser:resource:save',
    async (_event, tabId: string, payload: EmbeddedBrowserCapturedResourceSavePayload) => (
      handlers.saveResource(tabId, payload)
    ),
  )
  workspaceRequest(
    'embedded-browser:resource:transcode',
    async (event, tabId: string, payload: EmbeddedBrowserCapturedResourceTranscodePayload) => {
      const libraryId = authorizeMediaStart(event, tabId, payload?.startId, 'transcode', [payload?.resourceId ?? ''])
      return handlers.transcodeResource(tabId, payload, libraryId)
    },
  )
  tabRequest('embedded-browser:hls-preview:open', (_event, tabId, resourceId) => handlers.openHlsPreview(tabId, resourceId))
  tabRequest('embedded-browser:hls-preview:read', (_event, tabId, request) => handlers.readHlsPreview(tabId, request))
  tabRequest('embedded-browser:hls-preview:close', (_event, tabId, sessionId, requestId) => handlers.closeHlsPreview(tabId, sessionId, requestId))
  tabRequest(
    'embedded-browser:resource:inspect-hls-selection',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsSelectionPayload) => handlers.inspectHlsSelection(tabId, payload),
  )
  taskStartRequest(
    'embedded-browser:resource:download-hls',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsDownloadPayload) => (
      handlers.downloadHlsManifest(tabId, payload)
    ),
  )
  taskStartRequest(
    'embedded-browser:resource:start-hls-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsRecordingStartPayload) => (
      handlers.startHlsRecording(tabId, payload)
    ),
  )
  tabRequest(
    'embedded-browser:resource:stop-hls-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsRecordingStopPayload) => (
      handlers.stopHlsRecording(tabId, payload)
    ),
  )
  tabRequest(
    'embedded-browser:resource:discard-hls-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsRecordingDiscardPayload) => (
      handlers.discardHlsRecording(tabId, payload)
    ),
  )
  taskStartRequest(
    'embedded-browser:resource:start-dash-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserDashRecordingStartPayload) => (
      handlers.startDashRecording(tabId, payload)
    ),
  )
  tabRequest(
    'embedded-browser:resource:stop-dash-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserDashRecordingStopPayload) => (
      handlers.stopDashRecording(tabId, payload)
    ),
  )
  tabRequest(
    'embedded-browser:resource:discard-dash-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserDashRecordingDiscardPayload) => (
      handlers.discardDashRecording(tabId, payload)
    ),
  )
  tabRequest(
    'embedded-browser:resource:download-hls-tracks',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsTrackMergePayload) => (
      handlers.downloadHlsTracks(tabId, payload)
    ),
  )
  taskStartRequest(
    'embedded-browser:resource:download-hls-plan',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsPlanDownloadPayload) => (
      handlers.downloadHlsPlan(tabId, payload)
    ),
  )
  tabRequest(
    'embedded-browser:resource:retry-hls-plan-failed',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsPlanRetryPayload) => (
      handlers.retryHlsPlanFailed(tabId, payload)
    ),
  )
  taskStartRequest(
    'embedded-browser:resource:download-mpd',
    async (_event, tabId: string, payload: EmbeddedBrowserMpdDownloadPayload) => (
      handlers.downloadMpdManifest(tabId, payload)
    ),
  )
  taskStartRequest(
    'embedded-browser:resource:download-mpd-plan',
    async (_event, tabId: string, payload: EmbeddedBrowserMpdPlanDownloadPayload) => (
      handlers.downloadMpdPlan(tabId, payload)
    ),
  )
  tabRequest(
    'embedded-browser:resource:list-dash-task-snapshots',
    async (_event, tabId: string) => handlers.listDashTaskSnapshots(tabId),
  )
  tabRequest(
    'embedded-browser:resource:download-direct-file',
    async (_event, tabId: string, payload: EmbeddedBrowserDirectFileDownloadPayload) => (
      handlers.downloadDirectFile(tabId, payload)
    ),
  )
  taskStartRequest(
    'embedded-browser:resource:download-captured',
    async (_event, tabId: string, payload: EmbeddedBrowserCapturedResourceDownloadPayload) => (
      handlers.downloadCapturedResource(tabId, payload)
    ),
  )
  tabRequest('embedded-browser:resource:start-deep-capture', async (_event, tabId: string) => (
    handlers.startDeepResourceCapture(tabId)
  ))
  ipcMain.handle('embedded-browser:set-bounds', (event, bounds: EmbeddedBrowserBounds, host?: BrowserWorkspaceHost) => (
    isWorkspaceOwner(event) && handlers.setBounds(event.sender, bounds, host)
  ))
  workspaceRequest(
    'embedded-browser:page-drag:stage',
    async (event, input: EmbeddedBrowserStagePageDragRequest) => handlers.stagePageDrag(event.sender, input),
  )
  ipcMain.handle('embedded-browser:close-tab', (event, tabId: string) => (
    isWorkspaceOwner(event) && handlers.closeTab(event.sender, tabId)
  ))
  ipcMain.handle('embedded-browser:download:list-active', event => (
    isWorkspaceOwner(event) ? handlers.listActiveDownloads(event.sender) : []
  ))
  workspaceRequest('embedded-browser:download:stage-stream', (event, id: string) => handlers.stageCaptureStream(event.sender, id))
  workspaceRequest('embedded-browser:download:stream-part', (event, ticket) => handlers.sendCaptureStreamPart(event.sender, ticket))
  workspaceRequest('embedded-browser:download:upload-queued', (event, id: string) => handlers.keepCaptureUploadQueued(event.sender, id))
  workspaceRequest('embedded-browser:download:upload-parts', (event, batch) => handlers.sendCaptureUploadParts(event.sender, batch))
  ipcMain.handle('embedded-browser:download:cancel', (event, downloadId: string) => (
    isWorkspaceOwner(event) && typeof downloadId === 'string' && downloadId.length > 0 && downloadId.length <= 200
      ? handlers.cancelDownload(event.sender, downloadId) : false
  ))
  ipcMain.handle('embedded-browser:download-handoff:list', async event => (
    isWorkspaceOwner(event) ? handlers.listDownloadHandoff(event.sender) : []
  ))
  ipcMain.handle('embedded-browser:download-handoff:acknowledge', async (event, downloadId: string) => (
    isWorkspaceOwner(event) && handlers.acknowledgeDownloadHandoff(event.sender, downloadId)
  ))
  ipcMain.handle('embedded-browser:cleanup-download-file', async (event, tempPath: string) => (
    isWorkspaceOwner(event) && handlers.cleanupDownloadFile(event.sender, tempPath)
  ))
  ipcMain.handle('embedded-browser:deactivate', (event, host?: BrowserWorkspaceHost) => isWorkspaceOwner(event) && handlers.deactivate(event.sender, host))
  workspaceRequest('embedded-browser:close-library', (event, libraryId: number) => {
    if (!Number.isSafeInteger(libraryId) || libraryId <= 0) throw new Error('Invalid library')
    return handlers.closeLibrary(event.sender, libraryId)
  })
  ipcMain.handle('embedded-browser:close-all', (event) => isWorkspaceOwner(event) && handlers.closeAll(event.sender))

  workspaceRequest('embedded-browser:cookie:get', async (_event, filter?: EmbeddedBrowserCookieFilter) => (
    handlers.getCookies(filter)
  ))
  workspaceRequest('embedded-browser:cookie:remove', async (_event, id: string) => (
    handlers.removeCookie(id)
  ))
  workspaceRequest('embedded-browser:cookie:remove-domain', async (_event, domain: string, ids: string[]) => (
    handlers.removeCookiesByDomain(domain, ids)
  ))
  workspaceRequest('embedded-browser:cookie:remove-all', async () => (
    handlers.removeAllCookies()
  ))
  workspaceRequest('embedded-browser:resource-capture-rules:get', async () => (
    handlers.getResourceCaptureRules()
  ))
  workspaceRequest('embedded-browser:resource-capture-rules:update', async (_event, ruleSet: EmbeddedBrowserCaptureRuleSet) => (
    handlers.updateResourceCaptureRules(ruleSet)
  ))
  workspaceRequest('embedded-browser:resource-capture-rules:reset', async () => (
    handlers.resetResourceCaptureRules()
  ))
  workspaceRequest('embedded-browser:external-tools:get', async () => (
    handlers.getExternalToolSettings()
  ))
  workspaceRequest('embedded-browser:external-tools:update', async (_event, settings: EmbeddedBrowserExternalToolSettings) => (
    handlers.updateExternalToolSettings(settings)
  ))
  workspaceRequest('embedded-browser:external-tools:reset', async () => (
    handlers.resetExternalToolSettings()
  ))
  workspaceRequest('embedded-browser:external-tools:list-enabled', async () => (
    handlers.listEnabledExternalTools()
  ))
  workspaceRequest(
    'embedded-browser:external-tools:dispatch',
    async (event, toolKey: EmbeddedBrowserExternalToolKey, payload: EmbeddedBrowserExternalToolDispatchRequest) => {
      if (!handlers.ownsTab(event.sender, payload?.tabId)) throw new Error('网页不属于当前工作区')
      return handlers.dispatchExternalTool(toolKey, payload)
    },
  )

  workspaceRequest('embedded-browser:password:list', () => (
    handlers.listPasswords()
  ))
  workspaceRequest('embedded-browser:password:get-decrypted', async (event, id: string) => (
    handlers.getDecryptedPassword(id, event.sender)
  ))
  workspaceRequest('embedded-browser:password:save-captured', async (event, credentialRequestId: string) => (
    handlers.saveCapturedCredential(credentialRequestId, event.sender)
  ))
  workspaceRequest('embedded-browser:password:delete', (_event, id: string) => (
    handlers.deletePassword(id)
  ))
  workspaceRequest('embedded-browser:password:delete-site', (_event, domain: string, ids: string[]) => handlers.deleteSitePasswords(domain, ids))
  workspaceRequest('embedded-browser:password:delete-all', () => (
    handlers.deleteAllPasswords()
  ))
  workspaceRequest('embedded-browser:password:blacklist-domain', (_event, domain: string) => (
    handlers.blacklistDomain(domain)
  ))
  workspaceRequest('embedded-browser:password:list-blacklisted', () => handlers.listBlacklistedDomains())
  workspaceRequest('embedded-browser:password:remove-blacklisted', (_event, domain: string) => handlers.removeBlacklistedDomain(domain))
  workspaceRequest('embedded-browser:password:is-blacklisted', (_event, domain: string) => (
    handlers.isBlacklistedDomain(domain)
  ))
  tabRequest('embedded-browser:password:auto-fill', async (_event, tabId: string, passwordId: string, documentId: string) => (
    handlers.autoFillPassword(tabId, passwordId, documentId)
  ))
}
