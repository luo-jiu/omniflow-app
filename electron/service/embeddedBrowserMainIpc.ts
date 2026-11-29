import { ipcMain } from 'electron'
import type {
  EmbeddedBrowserBounds,
  EmbeddedBrowserCapturedResourceMergePayload,
  EmbeddedBrowserCapturedResourceSavePayload,
  EmbeddedBrowserCapturedResourceTranscodePayload,
  EmbeddedBrowserFaviconResolvePayload,
  EmbeddedBrowserHlsDownloadPayload,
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
  EmbeddedBrowserExternalToolKey,
  EmbeddedBrowserExternalToolOption,
  EmbeddedBrowserExternalToolSettings,
} from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import type { EmbeddedBrowserSavedPasswordEntry } from './embeddedBrowserPasswordTypes'
import type { EmbeddedBrowserCatchToolkitStatePayload } from './embeddedBrowserCatchToolkitPageBridge'
import type {
  EmbeddedBrowserExtractedResourcePayload,
  EmbeddedBrowserResourcePreviewPayload,
} from './embeddedBrowserResourcePageBridge'
import type {
  EmbeddedBrowserStagePageDragRequest,
  EmbeddedBrowserStagedPageDragFile,
} from '@/features/file-transfer/model/browser-drag-transfer'

type EmbeddedBrowserMainIpcHandlers = {
  getMainWebContents: () => Electron.WebContents | null
  listActiveDownloads: () => unknown
  cancelDownload: (downloadId: string) => Promise<boolean>
  activateTab: (sender: Electron.WebContents, tabId: string | null) => void | Promise<void>
  cleanupDownloadFile: (tempPath: string) => Promise<boolean>
  acknowledgeDownloadHandoff: (downloadId: string) => Promise<boolean>
  clearCapturedResources: (tabId: string) => unknown
  inspectResource: (
    tabId: string,
    resourceId: string,
    encoding: 'base64' | 'utf8',
  ) => Promise<unknown>
  clearBrowserCache: (tabId: string) => Promise<boolean>
  clearCatchMediaCache: (tabId: string) => Promise<boolean>
  closeAll: (sender: Electron.WebContents) => void | Promise<void>
  closeTab: (sender: Electron.WebContents, tabId: string) => void | Promise<void>
  deactivate: (sender: Electron.WebContents) => void | Promise<void>
  downloadCatchMedia: (tabId: string) => Promise<boolean>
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
  listDownloadHandoff: () => Promise<unknown>
  listHlsTaskSnapshots: (tabId: string) => EmbeddedBrowserHlsTaskEventPayload[]
  listDashTaskSnapshots: (tabId: string) => EmbeddedBrowserDashTaskEventPayload[]
  mergeMseResources: (
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceMergePayload,
  ) => Promise<unknown>
  navigate: (sender: Electron.WebContents, tabId: string, url: string) => Promise<void>
  openMappedFile: (
    sender: Electron.WebContents,
    tabId: string,
    pageUrl: string,
    sourceUrl: string,
    fileName: string,
  ) => Promise<void>
  openResource: (tabId: string, resourceKey: string) => Promise<boolean>
  openTab: (sender: Electron.WebContents, tabId: string, url?: string) => Promise<void>
  previewResource: (tabId: string, payload: EmbeddedBrowserResourcePreviewPayload) => Promise<boolean>
  readResource: (tabId: string, resourceKey: string) => Promise<EmbeddedBrowserExtractedResourcePayload | null>
  reload: (tabId: string) => Promise<void>
  resetPageStorage: (tabId: string) => Promise<boolean>
  resolveFavicon: (payload: EmbeddedBrowserFaviconResolvePayload) => Promise<unknown>
  restartCatchMediaCapture: (tabId: string) => Promise<boolean>
  saveResource: (
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceSavePayload,
  ) => Promise<unknown>
  setBounds: (sender: Electron.WebContents, bounds: EmbeddedBrowserBounds) => void | Promise<void>
  stagePageDrag: (input: EmbeddedBrowserStagePageDragRequest) => Promise<EmbeddedBrowserStagedPageDragFile[]>
  startCapturedResources: (tabId: string) => unknown
  startDeepResourceCapture: (tabId: string) => Promise<unknown>
  stopCapturedResources: (tabId: string) => unknown
  transcodeResource: (
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceTranscodePayload,
  ) => Promise<unknown>
  updateCatchToolkitState: (
    tabId: string,
    payload: Partial<EmbeddedBrowserCatchToolkitStatePayload>,
  ) => Promise<unknown>
  getCookies: (filter?: EmbeddedBrowserCookieFilter) => Promise<EmbeddedBrowserCookie[]>
  removeCookie: (url: string, name: string) => Promise<void>
  removeCookiesByDomain: (domain: string) => Promise<void>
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
  ) => Promise<void>
  listPasswords: () => EmbeddedBrowserSavedPasswordEntry[]
  getDecryptedPassword: (id: string) => Promise<string>
  saveCapturedCredential: (credentialRequestId: string) => Promise<EmbeddedBrowserSavedPasswordEntry>
  deletePassword: (id: string) => boolean
  deleteAllPasswords: () => void
  blacklistDomain: (domain: string) => void
  isBlacklistedDomain: (domain: string) => boolean
  autoFillPassword: (tabId: string, passwordId: string) => Promise<{ username: string } | null>
}

export function registerEmbeddedBrowserMainIpcHandlers(handlers: EmbeddedBrowserMainIpcHandlers) {
  const isDownloadOwner = (event: Electron.IpcMainInvokeEvent) => (
    event.sender === handlers.getMainWebContents() && event.senderFrame === event.sender.mainFrame
  )
  ipcMain.handle('embedded-browser:open-tab', async (event, tabId: string, url?: string) => (
    handlers.openTab(event.sender, tabId, url)
  ))

  ipcMain.handle('embedded-browser:activate-tab', (event, tabId: string | null) => (
    handlers.activateTab(event.sender, tabId)
  ))

  ipcMain.handle('embedded-browser:navigate', async (event, tabId: string, url: string) => (
    handlers.navigate(event.sender, tabId, url)
  ))

  ipcMain.handle('embedded-browser:resolve-favicon', async (_event, payload: EmbeddedBrowserFaviconResolvePayload) => (
    handlers.resolveFavicon(payload)
  ))

  ipcMain.handle(
    'embedded-browser:open-mapped-file',
    async (event, tabId: string, pageUrl: string, sourceUrl: string, fileName: string) => (
      handlers.openMappedFile(event.sender, tabId, pageUrl, sourceUrl, fileName)
    ),
  )

  ipcMain.handle('embedded-browser:reload', async (_event, tabId: string) => handlers.reload(tabId))
  ipcMain.handle('embedded-browser:clear-cache-reload', async (_event, tabId: string) => handlers.clearBrowserCache(tabId))
  ipcMain.handle('embedded-browser:reset-page-storage', async (_event, tabId: string) => handlers.resetPageStorage(tabId))
  ipcMain.handle('embedded-browser:go-back', async (_event, tabId: string) => handlers.goBack(tabId))
  ipcMain.handle('embedded-browser:go-forward', async (_event, tabId: string) => handlers.goForward(tabId))

  ipcMain.handle('embedded-browser:resource:list', (_event, tabId: string) => handlers.listCapturedResources(tabId))
  ipcMain.handle(
    'embedded-browser:resource:list-hls-task-snapshots',
    (_event, tabId: string) => handlers.listHlsTaskSnapshots(tabId),
  )
  ipcMain.handle('embedded-browser:resource:start', (_event, tabId: string) => handlers.startCapturedResources(tabId))
  ipcMain.handle('embedded-browser:resource:stop', (_event, tabId: string) => handlers.stopCapturedResources(tabId))
  ipcMain.handle('embedded-browser:resource:clear', (_event, tabId: string) => handlers.clearCapturedResources(tabId))
  ipcMain.handle(
    'embedded-browser:resource:inspect',
    async (_event, tabId: string, resourceId: string, encoding: 'base64' | 'utf8') => (
      handlers.inspectResource(tabId, resourceId, encoding)
    ),
  )

  ipcMain.handle('embedded-browser:resource:open', async (_event, tabId: string, resourceId: string) => (
    handlers.openResource(tabId, resourceId)
  ))
  ipcMain.handle('embedded-browser:resource:export', async (_event, tabId: string, resourceId: string) => (
    handlers.exportResource(tabId, resourceId)
  ))
  ipcMain.handle('embedded-browser:resource:read', async (_event, tabId: string, resourceId: string) => (
    handlers.readResource(tabId, resourceId)
  ))
  ipcMain.handle(
    'embedded-browser:resource:preview',
    async (_event, tabId: string, payload: EmbeddedBrowserResourcePreviewPayload) => (
      handlers.previewResource(tabId, payload)
    ),
  )
  ipcMain.handle('embedded-browser:resource:catch-toolkit:get-state', async (_event, tabId: string) => (
    handlers.getCatchToolkitState(tabId)
  ))
  ipcMain.handle(
    'embedded-browser:resource:catch-toolkit:update-state',
    async (_event, tabId: string, payload: Partial<EmbeddedBrowserCatchToolkitStatePayload>) => (
      handlers.updateCatchToolkitState(tabId, payload)
    ),
  )
  ipcMain.handle('embedded-browser:resource:catch-toolkit:clear-cache', async (_event, tabId: string) => (
    handlers.clearCatchMediaCache(tabId)
  ))
  ipcMain.handle('embedded-browser:resource:catch-toolkit:download', async (_event, tabId: string) => (
    handlers.downloadCatchMedia(tabId)
  ))
  ipcMain.handle('embedded-browser:resource:catch-toolkit:restart', async (_event, tabId: string) => (
    handlers.restartCatchMediaCapture(tabId)
  ))
  ipcMain.handle(
    'embedded-browser:resource:merge-mse',
    async (_event, tabId: string, payload: EmbeddedBrowserCapturedResourceMergePayload) => (
      handlers.mergeMseResources(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:save',
    async (_event, tabId: string, payload: EmbeddedBrowserCapturedResourceSavePayload) => (
      handlers.saveResource(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:transcode',
    async (_event, tabId: string, payload: EmbeddedBrowserCapturedResourceTranscodePayload) => (
      handlers.transcodeResource(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:download-hls',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsDownloadPayload) => (
      handlers.downloadHlsManifest(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:start-hls-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsRecordingStartPayload) => (
      handlers.startHlsRecording(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:stop-hls-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsRecordingStopPayload) => (
      handlers.stopHlsRecording(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:discard-hls-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsRecordingDiscardPayload) => (
      handlers.discardHlsRecording(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:start-dash-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserDashRecordingStartPayload) => (
      handlers.startDashRecording(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:stop-dash-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserDashRecordingStopPayload) => (
      handlers.stopDashRecording(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:discard-dash-recording',
    async (_event, tabId: string, payload: EmbeddedBrowserDashRecordingDiscardPayload) => (
      handlers.discardDashRecording(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:download-hls-tracks',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsTrackMergePayload) => (
      handlers.downloadHlsTracks(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:download-hls-plan',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsPlanDownloadPayload) => (
      handlers.downloadHlsPlan(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:retry-hls-plan-failed',
    async (_event, tabId: string, payload: EmbeddedBrowserHlsPlanRetryPayload) => (
      handlers.retryHlsPlanFailed(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:download-mpd',
    async (_event, tabId: string, payload: EmbeddedBrowserMpdDownloadPayload) => (
      handlers.downloadMpdManifest(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:download-mpd-plan',
    async (_event, tabId: string, payload: EmbeddedBrowserMpdPlanDownloadPayload) => (
      handlers.downloadMpdPlan(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:list-dash-task-snapshots',
    async (_event, tabId: string) => handlers.listDashTaskSnapshots(tabId),
  )
  ipcMain.handle(
    'embedded-browser:resource:download-direct-file',
    async (_event, tabId: string, payload: EmbeddedBrowserDirectFileDownloadPayload) => (
      handlers.downloadDirectFile(tabId, payload)
    ),
  )
  ipcMain.handle(
    'embedded-browser:resource:download-captured',
    async (_event, tabId: string, payload: EmbeddedBrowserCapturedResourceDownloadPayload) => (
      handlers.downloadCapturedResource(tabId, payload)
    ),
  )
  ipcMain.handle('embedded-browser:resource:start-deep-capture', async (_event, tabId: string) => (
    handlers.startDeepResourceCapture(tabId)
  ))
  ipcMain.handle('embedded-browser:set-bounds', (event, bounds: EmbeddedBrowserBounds) => (
    handlers.setBounds(event.sender, bounds)
  ))
  ipcMain.handle(
    'embedded-browser:page-drag:stage',
    async (_event, input: EmbeddedBrowserStagePageDragRequest) => handlers.stagePageDrag(input),
  )
  ipcMain.handle('embedded-browser:close-tab', (event, tabId: string) => (
    handlers.closeTab(event.sender, tabId)
  ))
  ipcMain.handle('embedded-browser:download:list-active', event => (
    isDownloadOwner(event) ? handlers.listActiveDownloads() : []
  ))
  ipcMain.handle('embedded-browser:download:cancel', (event, downloadId: string) => (
    isDownloadOwner(event) && typeof downloadId === 'string' && downloadId.length > 0 && downloadId.length <= 200
      ? handlers.cancelDownload(downloadId) : false
  ))
  ipcMain.handle('embedded-browser:download-handoff:list', async event => (
    isDownloadOwner(event) ? handlers.listDownloadHandoff() : []
  ))
  ipcMain.handle('embedded-browser:download-handoff:acknowledge', async (event, downloadId: string) => (
    isDownloadOwner(event) && handlers.acknowledgeDownloadHandoff(downloadId)
  ))
  ipcMain.handle('embedded-browser:cleanup-download-file', async (event, tempPath: string) => (
    isDownloadOwner(event) && handlers.cleanupDownloadFile(tempPath)
  ))
  ipcMain.handle('embedded-browser:deactivate', (event) => handlers.deactivate(event.sender))
  ipcMain.handle('embedded-browser:close-all', (event) => handlers.closeAll(event.sender))

  ipcMain.handle('embedded-browser:cookie:get', async (_event, filter?: EmbeddedBrowserCookieFilter) => (
    handlers.getCookies(filter)
  ))
  ipcMain.handle('embedded-browser:cookie:remove', async (_event, url: string, name: string) => (
    handlers.removeCookie(url, name)
  ))
  ipcMain.handle('embedded-browser:cookie:remove-domain', async (_event, domain: string) => (
    handlers.removeCookiesByDomain(domain)
  ))
  ipcMain.handle('embedded-browser:cookie:remove-all', async () => (
    handlers.removeAllCookies()
  ))
  ipcMain.handle('embedded-browser:resource-capture-rules:get', async () => (
    handlers.getResourceCaptureRules()
  ))
  ipcMain.handle('embedded-browser:resource-capture-rules:update', async (_event, ruleSet: EmbeddedBrowserCaptureRuleSet) => (
    handlers.updateResourceCaptureRules(ruleSet)
  ))
  ipcMain.handle('embedded-browser:resource-capture-rules:reset', async () => (
    handlers.resetResourceCaptureRules()
  ))
  ipcMain.handle('embedded-browser:external-tools:get', async () => (
    handlers.getExternalToolSettings()
  ))
  ipcMain.handle('embedded-browser:external-tools:update', async (_event, settings: EmbeddedBrowserExternalToolSettings) => (
    handlers.updateExternalToolSettings(settings)
  ))
  ipcMain.handle('embedded-browser:external-tools:reset', async () => (
    handlers.resetExternalToolSettings()
  ))
  ipcMain.handle('embedded-browser:external-tools:list-enabled', async () => (
    handlers.listEnabledExternalTools()
  ))
  ipcMain.handle(
    'embedded-browser:external-tools:dispatch',
    async (_event, toolKey: EmbeddedBrowserExternalToolKey, payload: EmbeddedBrowserExternalToolDispatchRequest) => (
      handlers.dispatchExternalTool(toolKey, payload)
    ),
  )

  ipcMain.handle('embedded-browser:password:list', () => (
    handlers.listPasswords()
  ))
  ipcMain.handle('embedded-browser:password:get-decrypted', async (_event, id: string) => (
    handlers.getDecryptedPassword(id)
  ))
  ipcMain.handle('embedded-browser:password:save-captured', async (_event, credentialRequestId: string) => (
    handlers.saveCapturedCredential(credentialRequestId)
  ))
  ipcMain.handle('embedded-browser:password:delete', (_event, id: string) => (
    handlers.deletePassword(id)
  ))
  ipcMain.handle('embedded-browser:password:delete-all', () => (
    handlers.deleteAllPasswords()
  ))
  ipcMain.handle('embedded-browser:password:blacklist-domain', (_event, domain: string) => (
    handlers.blacklistDomain(domain)
  ))
  ipcMain.handle('embedded-browser:password:is-blacklisted', (_event, domain: string) => (
    handlers.isBlacklistedDomain(domain)
  ))
  ipcMain.handle('embedded-browser:password:auto-fill', async (_event, tabId: string, passwordId: string) => (
    handlers.autoFillPassword(tabId, passwordId)
  ))
}
