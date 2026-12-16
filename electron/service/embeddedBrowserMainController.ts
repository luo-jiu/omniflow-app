import { EmbeddedBrowserMemorySaver } from './embeddedBrowserMemorySaver'
import { restoreIdlePage } from './embeddedBrowserPageResume'
import { EmbeddedBrowserMedia } from './embeddedBrowserMedia'
import { CaptureStreamUploads } from './embedded-browser/processing/capture-stream-upload'
import { tryStreamHlsToLibrary } from './embedded-browser/processing/hls-library-upload'
import type { HlsSaveMode } from '../../src/shared/browser-transfer-buffer'
import { CaptureUploads } from './embedded-browser/processing/capture-upload'
import { deliverCapturedFile } from './embedded-browser/processing/capture-delivery'
import { CaptureSaveOutputs, type CaptureSaveOutput } from './embedded-browser/processing/capture-save-output'
import { DEFAULT_LOCALE, getTranslator } from '../../src/shared/i18n'
import { probeCapturedVideoSize } from './embedded-browser/processing/captured-video-size'
import { CapturedMediaPreviewSessions } from './embedded-browser/processing/captured-media-preview'
import { fetchUncapturedHlsPreviewUrl, HlsPreviewSessions } from './embedded-browser/processing/hls-preview'
import type { BrowserWorkspaceHost } from '../../src/shared/browser-workspace-host'
import { BROWSER_PAGE_TAB, type BrowserPageTabEvent } from '../../src/shared/browser-page-tab'
import { isWorkspaceChildId } from '../../src/shared/workspace-tab-window'
import { bindGoogleSignInRefusal } from './embeddedBrowserGoogleSignIn'
import { openEmbeddedBrowserSiteInChrome } from '../platform/openInChrome'
import { EmbeddedBrowserTabOwners } from './embeddedBrowserTabOwners'
import { ownsWorkspaceLibrary } from './workspaceLibraryRoute'
import { cancelWorkspaceMediaTasks, consumeWorkspaceMediaStart, runWorkspaceMediaTask } from './embedded-browser/processing/workspace-media-tasks'
import { mediaStartInput } from './embedded-browser/contracts/media-selection'
import { EmbeddedBrowserViewHosts } from './embeddedBrowserViewHosts'
import os from 'node:os'
import path from 'node:path'
import { BrowserSiteCertificates } from './browserSiteCertificate'
import { bindBrowserSiteSecurity } from './browserSiteSecurity'
import { EmbeddedBrowserHistory } from './embeddedBrowserHistory'
import { installBrowserAddressPopup } from './browserAddressPopup'
import { BrowserHistoryStore } from './embeddedBrowserHistoryStore'
import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, rm, rmdir, stat } from 'node:fs/promises'
import { app, BrowserWindow, dialog, shell, webContents, WebContentsView, type WebFrameMain } from 'electron'
import { discoverFfprobe } from './ffmpegRuntime'
import { resolveTempImportStagingRoot } from './stagedFilePolicy'
import { bufferedImportJobs } from './embedded-browser/processing/buffered-import-jobs'
import { runtimeLogger } from '../runtimeLogger'
import type { EmbeddedBrowserStagePageDragRequest } from '@/features/file-transfer/model/browser-drag-transfer'
import type {
  LibraryFileBrowserDropPayload,
  LibraryFileBrowserDropResult,
} from '@/features/file-transfer/model/file-transfer'
import { getFileTransferDownloadUrlBroker } from './fileTransferRuntime'
import { createEmbeddedBrowserPlayerTargetModeScript, type EmbeddedBrowserCatchToolkitStatePayload } from './embeddedBrowserCatchToolkitPageBridge'
import { BufferedPlayerTarget, type BufferedPlayerFrame, type BufferedPlayerRequest } from './embedded-browser/orchestration/buffered-player-target'
import {
  getEmbeddedBrowserCatchToolkitState,
  runEmbeddedBrowserCatchToolkitAction,
  updateEmbeddedBrowserCatchToolkitState,
} from './embeddedBrowserCatchToolkitActionService'
import {
  registerEmbeddedBrowserMainIpcHandlers,
} from './embeddedBrowserMainIpc'
import {
  getEmbeddedBrowserCookies,
  removeAllEmbeddedBrowserCookies,
  removeEmbeddedBrowserCookie,
  removeEmbeddedBrowserCookiesByDomain,
} from './embeddedBrowserCookieService'
import { bindEmbeddedBrowserCredentialPage, switchEmbeddedBrowserAccount } from './embeddedBrowserCredentialPage'
import type { EmbeddedBrowserCapturedCredentialEvent } from './embeddedBrowserPasswordTypes'
import {
  addEmbeddedBrowserBlacklistedDomain,
  deleteAllEmbeddedBrowserPasswords,
  deleteEmbeddedBrowserPassword,
  deleteEmbeddedBrowserSitePasswords,
  getEmbeddedBrowserDecryptedPassword,
  isEmbeddedBrowserBlacklistedDomain,
  listEmbeddedBrowserBlacklistedDomains,
  removeEmbeddedBrowserBlacklistedDomain,
  listEmbeddedBrowserPasswords,
  saveCapturedBrowserPassword,
} from './embeddedBrowserPasswordService'
import {
  type EmbeddedBrowserBounds,
  type EmbeddedBrowserCapturedResourceMergePayload,
  type EmbeddedBrowserCapturedResourceMergeResponse,
  type EmbeddedBrowserCapturedResourceSavePayload,
  type EmbeddedBrowserCapturedResourceSaveResponse,
  type EmbeddedBrowserCapturedResourceTranscodePayload,
  type EmbeddedBrowserCapturedResourceTranscodeResponse,
  type EmbeddedBrowserHlsDownloadPayload,
  type EmbeddedBrowserHlsTrackMergePayload,
  type EmbeddedBrowserHlsTrackMergeResponse,
  type EmbeddedBrowserHlsTaskEventInput,
  type EmbeddedBrowserHlsPlanDownloadPayload,
  type EmbeddedBrowserHlsPlanDownloadResponse,
  type EmbeddedBrowserHlsPlanRetryPayload,
  type EmbeddedBrowserHlsPlanRetryResponse,
  type EmbeddedBrowserHlsRecordingDiscardPayload,
  type EmbeddedBrowserHlsRecordingDiscardResponse,
  type EmbeddedBrowserHlsRecordingStartPayload,
  type EmbeddedBrowserHlsRecordingStartResponse,
  type EmbeddedBrowserHlsRecordingStopPayload,
  type EmbeddedBrowserHlsRecordingStopResponse,
  type EmbeddedBrowserHlsDownloadResponse,
  type EmbeddedBrowserDirectFileDownloadPayload,
  type EmbeddedBrowserDirectFileDownloadResponse,
  type EmbeddedBrowserCapturedResourceDownloadPayload,
  type EmbeddedBrowserDashRecordingDiscardPayload,
  type EmbeddedBrowserDashRecordingDiscardResponse,
  type EmbeddedBrowserDashRecordingStartPayload,
  type EmbeddedBrowserDashRecordingStartResponse,
  type EmbeddedBrowserDashRecordingStopPayload,
  type EmbeddedBrowserDashRecordingStopResponse,
  type EmbeddedBrowserDashTaskEventInput,
  type EmbeddedBrowserMainControllerOptions,
  type EmbeddedBrowserMpdDownloadPayload,
  type EmbeddedBrowserMpdDownloadResponse,
  type EmbeddedBrowserMpdPlanDownloadPayload,
  type EmbeddedBrowserMpdPlanDownloadResponse,
  type EmbeddedBrowserStatePayload,
} from './embeddedBrowserMainTypes'
import {
  configureEmbeddedBrowserSession,
  initializeEmbeddedBrowserMainBridges,
  resolveEmbeddedBrowserBookmarkFavicon,
} from './embeddedBrowserMainSupport'
import {
  bumpEmbeddedBrowserOpenFileRequestVersion,
  cleanupEmbeddedBrowserOpenFileForTab,
  isEmbeddedBrowserOpenFileRequestCurrent,
  tryDispatchPendingEmbeddedBrowserOpenFile,
  type EmbeddedBrowserPendingOpenFile,
} from './embeddedBrowserOpenFileFlow'
import {
  extractEmbeddedBrowserResourceFromPage,
  runEmbeddedBrowserResourceProbeAction,
} from './embeddedBrowserResourceActionService'
import { createBufferedTrackPreviewScript } from './embeddedBrowserResourcePageBridge'
import {
  cancelEmbeddedBrowserDownload,
  cleanupEmbeddedBrowserDownloadFile,
  cleanupStaleEmbeddedBrowserDownloadFiles,
  getEmbeddedBrowserSession,
  getEmbeddedBrowserDownloadStagingRoot,
  listActiveEmbeddedBrowserDownloads,
  matchesLastEmbeddedBrowserDownload,
  setLastEmbeddedBrowserDownload,
  type EmbeddedBrowserDownloadPayload,
} from './embeddedBrowserService'
import {
  clearEmbeddedBrowserPageDragSources,
  readEmbeddedBrowserPageBlob,
  recordEmbeddedBrowserPageDragSource,
  stageEmbeddedBrowserPageDrag,
} from './embeddedBrowserPageDragService'
import {
  listEmbeddedBrowserCaptureSettings,
  resetEmbeddedBrowserCaptureSettings,
  updateEmbeddedBrowserCaptureSettings,
} from './embedded-browser/integrations/capture-settings-store'
import {
  dispatchEmbeddedBrowserExternalTool,
  listEmbeddedBrowserExternalToolSettings,
  listEnabledEmbeddedBrowserExternalToolOptions,
  resetEmbeddedBrowserExternalToolSettings,
  updateEmbeddedBrowserExternalToolSettings,
} from './embeddedBrowserExternalTools'
import { ExternalToolDispatcher } from './embedded-browser/integrations/external-tools'
import {
  resolveHlsCapturedMediaPlan,
  resolveHlsLiveParentVariableList,
  resolveHlsManifestAuthority,
  resolveHlsTrackAuthorities,
} from './embedded-browser/integrations/hls-manifest-authority'
import {
  afterBufferedCaptureNavigation,
  createEmbeddedBrowserView as createEmbeddedBrowserManagedView,
  installEmbeddedBrowserResourceProbe,
  suspendEmbeddedBrowserResourceProbe,
} from './embeddedBrowserViewLifecycle'
import { bindPlayerAttribution } from './embedded-browser/capture/adapters/player-attribution'
import { bindServiceWorkerTiming } from './embedded-browser/capture/adapters/service-worker-timing'
import { EmbeddedBrowserCaptureRuntime } from './embedded-browser/orchestration/embedded-browser-capture-runtime'
import {
  compileOmniFlowCaptureSettings,
} from './embedded-browser/capture/policy/omniflow-capture-policy'
import type {
  BufferedLibraryExportResult,
  BufferedLibrarySelection,
  ResourceStateChange,
  ResourceStateSnapshot,
} from './embedded-browser/contracts/captured-resource'
import { isHlsResource, isServiceWorkerTimingResource, changeCaptureFeature, getCapturedTrackRole, hasPageCapture, isCaptureFeatureEnabled, isNetworkM4sPair, type CaptureFeature, type CaptureMode, type DeepSearchReloadResult } from './embedded-browser/contracts/captured-resource'
import { BufferedLibraryExports, type BufferedLibraryTarget, type SavedBufferedTrack } from './embedded-browser/processing/buffered-library-export'
import type { WorkspaceMediaSelectionRequest } from './embedded-browser/contracts/media-selection'
import { processWorkspaceMediaSelection, validateWorkspaceMediaSelection } from './embedded-browser/processing/workspace-media-selection'
import { mergeCapturedNetworkTracks } from './embedded-browser/processing/captured-network-track-merge'
import type { ExternalToolKey } from './embedded-browser/integrations/external-tools'
import {
  EMBEDDED_BROWSER_RESOURCE_INSTALL_ERROR_KEY,
} from './embeddedBrowserResourceProbeScriptTemplate'
import {
  createMseDownloadStagingPath,
  emitMseDownloadCompleted,
  selectMseDownloadGroups,
  stageMseDownloadResource,
} from './embedded-browser/processing/mse-download-output'
import {
  deriveEmbeddedBrowserMergedFileName,
  resolveEmbeddedBrowserFfmpegPath,
  mergeEmbeddedBrowserResourceTracks,
  sweepOrphanedResourceMergeDirectories,
  normalizeEmbeddedBrowserResourceTranscodeFormat,
  transcodeEmbeddedBrowserResource,
  type EmbeddedBrowserExtractedResourceFile,
} from './embeddedBrowserResourceMergeService'
import {
  deriveEmbeddedBrowserExtractedResourceOutputFileName,
  saveEmbeddedBrowserExtractedResourceFile,
} from './embeddedBrowserResourceFileSaveService'
import {
  deriveEmbeddedBrowserManifestOutputFileName,
  downloadEmbeddedBrowserManifestResource,
  downloadEmbeddedBrowserManifestTracks,
} from './embeddedBrowserResourceManifestDownloadService'
import {
  defaultHlsTaskExecutor,
  HlsPendingFragmentsError,
  type HlsTaskExecutionEvent,
} from './embedded-browser/processing/hls-task'
import { createHlsFragmentProgress } from './embedded-browser/processing/hls-fragment-progress'
import type { EmbeddedBrowserFragmentFetch } from './embedded-browser/cat-catch-port/processing/transfer-engine'
import {
  DashTaskExecutor,
  appendDashRepresentationSegments,
  type DashTaskPlan,
} from './embedded-browser/processing/dash-task'
import type { DashRepresentation } from './embedded-browser/cat-catch-port/dash/parser'
import { mergeDashTaskTracksToOutput } from './embedded-browser/processing/dash-output'
import type { HlsLiveTaskOptions } from './embedded-browser/processing/hls-live-task'
import { HlsLiveCapture } from './embedded-browser/processing/hls-live-capture'
import { alignHlsLiveTracks, probeHlsLiveTrack } from './embedded-browser/processing/hls-live-alignment'
import {
  createEmbeddedBrowserDashHostLifecycle,
  EmbeddedBrowserDashLiveSessionOwner,
} from './embedded-browser/processing/dash-live-session-owner'
import {
  createDashLiveSnapshotLoader,
} from './embedded-browser/processing/dash-live-adapter'
import { DashLiveTask } from './embedded-browser/processing/dash-live-task'
import { resolveDashManifestAuthority } from './embedded-browser/integrations/dash-manifest-authority'
import {
  createEmbeddedBrowserHlsHostLifecycle,
  EmbeddedBrowserHlsSessionOwner,
} from './embedded-browser/processing/hls-session-owner'
import { projectHlsFragmentListTrack, resolveHlsMediaSelection } from './embedded-browser/processing/hls-media-selection'
import { MseSpoolStore, writeMseSpoolSnapshot } from './embedded-browser/processing/mse-spool'
import { DEFAULT_MAX_INSPECTION_BYTES, projectPageBlobPreview } from './embedded-browser/integrations/captured-resource-inspection'
import { defaultProcessingTaskRegistry } from './embedded-browser/processing/task-registry'
import { StreamingTransfer } from './embedded-browser/processing/streaming-transfer'
import { getDesktopMediaOutputStore, type StagedOutputLeaseStore } from './embedded-browser/processing/staged-output-lease'
import { publishStagedOutput } from './embedded-browser/processing/staged-output-publisher'
import { DownloadHandoffStore } from './embedded-browser/processing/download-handoff-store'
import {
  downloadEmbeddedBrowserHlsLocalTracks,
} from './embedded-browser/processing/hls-local-track-merge'
import {
  cleanupStaleEmbeddedBrowserOpenFiles,
  cleanupEmbeddedBrowserOpenFile,
  cleanupEmbeddedBrowserOpenFileSync,
  dispatchEmbeddedBrowserFileDrop,
  EMBEDDED_BROWSER_LIBRARY_FILE_DROP_MAX_BYTES,
  stageEmbeddedBrowserOpenFile,
} from './embeddedBrowserOpenFile'
import { EmbeddedBrowserDroppedFileStore } from './embeddedBrowserDroppedFileStore'
import { authorizeMseControlPayload, queueMseTrackFlush } from './embedded-browser/capture/adapters/mse-main-relay'
import {
  handleEmbeddedBrowserInputShortcut,
  toggleEmbeddedBrowserDevTools,
} from './embeddedBrowserInputShortcuts'

function toDashTaskPlan(
  plan: EmbeddedBrowserMpdPlanDownloadPayload['plan'],
): DashTaskPlan {
  return {
    durationSeconds: plan.durationSeconds,
    hasDrm: Boolean(plan.hasDrm),
    headers: plan.headers,
    isDynamic: Boolean(plan.isDynamic),
    manifestUrl: plan.manifestUrl,
    minimumUpdatePeriodSeconds: plan.minimumUpdatePeriodSeconds,
    representations: plan.representations.map((representation): DashRepresentation => ({
      bandwidth: representation.bandwidth,
      baseUrls: representation.baseUrls?.length
        ? representation.baseUrls
        : [plan.manifestUrl],
      codecs: representation.codecs,
      contentType: representation.contentType,
      frameRate: representation.frameRate,
      height: representation.height,
      id: representation.id,
      initializationRange: representation.initializationRange,
      initializationUrl: representation.initializationUrl,
      language: representation.language,
      mimeType: representation.mimeType,
      segmentBase: representation.segmentBase,
      segmentCount: representation.segmentCount,
      segments: representation.segments,
      unsupportedReasons: representation.unsupportedReasons || [],
      width: representation.width,
    })),
    unsupportedReasons: plan.unsupportedReasons || [],
  }
}

function createEmbeddedBrowserAbortError() {
  const error = new Error('embedded browser output delivery aborted')
  error.name = 'AbortError'
  return error
}

function isEmbeddedBrowserAbortError(error: unknown) {
  return error instanceof Error && error.name === 'AbortError'
}

function runRegisteredEmbeddedBrowserTransfer<Result>(
  tabId: string,
  operation: (signal: AbortSignal, taskId: string) => Promise<Result>,
  kind = 'streaming-transfer',
  requestId?: string,
) {
  return defaultProcessingTaskRegistry.run({ kind, tabId, requestId }, operation)
}

export function createEmbeddedBrowserMainController(
  options: EmbeddedBrowserMainControllerOptions,
) {
  const certificates = new BrowserSiteCertificates()
  const siteSecurity = new WeakMap<Electron.WebContents, ReturnType<typeof bindBrowserSiteSecurity>>()
  const addressPopups = new WeakMap<Electron.WebContents, ReturnType<typeof installBrowserAddressPopup>>()
  const backend = new URL(__OMNIFLOW_API_BASE_URL__)
  const history = new EmbeddedBrowserHistory(new BrowserHistoryStore(() => path.join(app.getPath('userData'), 'browser-history.sqlite3')),
    backend.origin + backend.pathname.replace(/\/+$/, ''), (owner, sessionEnded) => {
      addressPopups.get(owner)?.dismiss()
      memorySaver.configure(owner, null, [])
      if (sessionEnded) {
        for (const [id, view] of embeddedBrowserViews) {
          const origin = tabOwners.origin(id)
          if (origin?.sender === owner && view.webContents) {
            certificates.clear(origin)
            siteSecurity.get(view.webContents)?.release()
          }
        }
        void tabOwners.closeAll(owner)
        void cancelWorkspaceMediaTasks({ owner })
      }
    })
  const historyRecorders = new Map<string, ReturnType<EmbeddedBrowserHistory['createRecorder']>>()
  type EmbeddedBrowserHlsRetrySession = {
    captureOutput?: CaptureSaveOutput
    uniqueName: boolean
    onDiscard?: () => Promise<void>
    audioPlan?: EmbeddedBrowserHlsPlanDownloadPayload['plan']
    failedFragments: number[]
    ffmpegPath?: string
    manualKeyBase64?: string
    outputPath: string
    plan: EmbeddedBrowserHlsPlanDownloadPayload['plan']
    resourceId?: string
    requestId: string
    tabId: string
    workDirectoryPath: string
  }

  type EmbeddedBrowserHlsLiveRecordingSession = {
    uniqueName: boolean
    ffmpegPath?: string
    manifestUrl: string
    outputPath: string
    recorder: HlsLiveCapture
    ffprobePath?: string
    onDiscard?: () => Promise<void>
    stopping?: boolean
    requestId: string
    tabId: string
    workDirectoryPath?: string
  }

  type EmbeddedBrowserDashLiveRecordingSession = {
    audioRepresentationId?: string
    ffmpegPath?: string
    manifestUrl: string
    outputPath: string
    recorder: {
      discard: () => Promise<void>
      getCurrentWorkDirectoryPath: () => string
    }
    requestId: string
    task: DashLiveTask
    tabId: string
    videoRepresentationId?: string
    workDirectoryPath?: string
  }

  const embeddedBrowserViews = new Map<string, WebContentsView>()
  const viewsAwaitingFirstNavigation = new WeakSet<WebContentsView>()
  const playerAttributionModes = new WeakMap<WebContentsView, (enabled: boolean) => void>()
  const serviceWorkerTimingModes = new WeakMap<WebContentsView, (enabled: boolean) => void>()
  const embeddedBrowserLastCommittedUrls = new Map<string, string>()
  const embeddedBrowserIconUrls = new Map<string, string>()
  const embeddedBrowserIconSourceUrls = new Map<string, string>()
  const browserMedia = new EmbeddedBrowserMedia(owner => history.accountScope(owner), id => embeddedBrowserIconUrls.get(id))
  const embeddedBrowserPendingOpenFiles = new Map<string, EmbeddedBrowserPendingOpenFile>()
  const embeddedBrowserAttachedOpenFiles = new Map<string, string>()
  const embeddedBrowserOpenFileRequestVersions = new Map<string, number>()
  const embeddedBrowserLibraryFileDropRequests = new Map<string, Set<AbortController>>()
  const embeddedBrowserDroppedFileStore = new EmbeddedBrowserDroppedFileStore({
    cleanupFile: cleanupEmbeddedBrowserOpenFile,
    cleanupFileSync: cleanupEmbeddedBrowserOpenFileSync,
  })
  const embeddedBrowserFileSystemOriginDecisions = new Map<string, boolean>()
  const embeddedBrowserHlsSessionOwner = new EmbeddedBrowserHlsSessionOwner<
    EmbeddedBrowserHlsRetrySession,
    EmbeddedBrowserHlsLiveRecordingSession
  >()
  const embeddedBrowserHlsHostLifecycle = createEmbeddedBrowserHlsHostLifecycle(
    embeddedBrowserHlsSessionOwner,
  )
  const embeddedBrowserDashSessionOwner = new EmbeddedBrowserDashLiveSessionOwner<EmbeddedBrowserDashLiveRecordingSession>()
  const embeddedBrowserDashHostLifecycle = createEmbeddedBrowserDashHostLifecycle(
    embeddedBrowserDashSessionOwner,
  )
  const embeddedBrowserMseSpoolStore = new MseSpoolStore()
  const embeddedBrowserStreamingTransfer = new StreamingTransfer()
  const bufferedLibraryExports = new BufferedLibraryExports<WebContentsView>()
  const bufferedPlayerTargets = new WeakMap<WebContentsView, BufferedPlayerTarget>()
  const cancelBufferedPlayerStarts = new WeakMap<WebContentsView, () => void>()
  const pendingPlayerRefresh = new WeakSet<WebContentsView>()
  const playerRefreshTimers = new Map<WebContentsView, ReturnType<typeof setTimeout>>()
  const msePreviewExpiryTimers = new Set<ReturnType<typeof setTimeout>>()
  let embeddedBrowserStagedOutputLeaseStore: StagedOutputLeaseStore | null = null
  let embeddedBrowserDownloadHandoffStore: DownloadHandoffStore | null = null
  const embeddedBrowserMseControlQueues = new Map<string, Promise<void>>()
  const embeddedBrowserMseSaveQueues = new Map<string, Promise<void>>()
  const tabPopups = new Map<string, Set<BrowserWindow>>()
  const parkedPopups = new WeakSet<BrowserWindow>()
  const tabOwners = new EmbeddedBrowserTabOwners(closeEmbeddedBrowserTab, tabId => {
    const host = viewHosts.host(tabId)
    if (host) viewHosts.deactivate(host)
    for (const popup of tabPopups.get(tabId) ?? []) {
      if (!popup.isDestroyed() && popup.isVisible()) {
        parkedPopups.add(popup)
        popup.hide()
      }
    }
  })
  const captureUploads = new CaptureUploads()
  const captureStreamUploads = new CaptureStreamUploads()
  const captureSaveOutputs = new CaptureSaveOutputs(getEmbeddedBrowserDownloadStagingRoot, emitEmbeddedBrowserDownload)
  type DownloadOwner = { senderId: number; libraryId?: number; accountScope?: string }
  const downloadOwners = new Map<string, DownloadOwner>()
  const downloadFiles = new Map<string, { senderId: number; accountScope?: string }>()
  const viewHosts = new EmbeddedBrowserViewHosts(tabId => {
    memorySaver.visibilityChanged(tabId)
    cancelEmbeddedBrowserLibraryFileDropRequests(tabId)
    const owner = tabOwners.get(tabId)
    if (owner) addressPopups.get(owner)?.dismiss(tabId)
  }, tabId => {
    memorySaver.visibilityChanged(tabId)
    if (historyRecorders.get(tabId)?.hasSession()) sendTabEvent(tabId, 'embedded-browser:site-security:changed', tabId)
  })

  function activeSiteSecurity(sender: Electron.WebContents, tabId: string) {
    if (tabOwners.get(tabId) !== sender || !historyRecorders.get(tabId)?.hasSession()) return null
    const host = viewHosts.host(tabId)
    const contents = getEmbeddedBrowserView(tabId)?.webContents
    if (!host || host.isDestroyed() || !contents || viewHosts.activeTab(host) !== tabId) return null
    const security = siteSecurity.get(contents)
    return security ? { host, revision: viewHosts.revision(host), security } : null
  }

  async function readSiteCookieCount(sender: Electron.WebContents, tabId: string) {
    const site = activeSiteSecurity(sender, tabId)
    if (!site) return null
    const result = await site.security.readCookieCount()
    const current = activeSiteSecurity(sender, tabId)
    return current?.security === site.security && current.host === site.host && current.revision === site.revision ? result : null
  }

  function installAddressPopup(owner: BrowserWindow, documentUrl: string) {
    const sender = owner.webContents
    const popup = installBrowserAddressPopup(owner, documentUrl, tabId => {
      if (!history.hasSession(sender) || tabOwners.get(tabId) !== sender) return null
      const parent = viewHosts.host(tabId)
      const page = getEmbeddedBrowserView(tabId)?.webContents
      return parent && page && viewHosts.activeTab(parent) === tabId ? { parent, page } : null
    })
    addressPopups.set(sender, popup)
    return popup.handlePopup
  }
  let embeddedBrowserSessionConfigured = false
  const hlsPreviews = new HlsPreviewSessions()
  const mediaPreviews = new CapturedMediaPreviewSessions(getFileTransferDownloadUrlBroker)
  let captureRuntime: EmbeddedBrowserCaptureRuntime | null = null

  function hasDocumentWork(tabId: string) {
    return embeddedBrowserHlsSessionOwner.hasDocumentWork(tabId) || embeddedBrowserDashSessionOwner.hasDocumentWork(tabId)
      || embeddedBrowserMseControlQueues.has(tabId) || embeddedBrowserMseSaveQueues.has(tabId)
      || tabOwners.hasPendingTaskStart(tabId) || defaultProcessingTaskRegistry.getSnapshot().some(task => task.tabId === tabId)
  }

  const memorySaver = new EmbeddedBrowserMemorySaver({
    isAttached: tabId => !!viewHosts.host(tabId),
    ownsPage(tabId, contents, owner) {
      const view = embeddedBrowserViews.get(tabId)
      return !!view && view.webContents === contents && tabOwners.get(tabId) === owner
        && history.hasSession(owner) && !viewsAwaitingFirstNavigation.has(view)
    },
    canRelease(tabId) {
      if (tabPopups.has(tabId) || browserMedia.hasPlayer(tabId)
        || embeddedBrowserAttachedOpenFiles.has(tabId) || embeddedBrowserPendingOpenFiles.has(tabId)
        || embeddedBrowserLibraryFileDropRequests.has(tabId) || embeddedBrowserDroppedFileStore.hasTab(tabId)
        || mediaPreviews.hasTab(tabId) || hlsPreviews.hasTab(tabId)
        || !captureRuntime || captureRuntime.hasCapture(tabId) || captureModeTransitions.has(tabId)
        || hasDocumentWork(tabId)) return false
      return !listActiveEmbeddedBrowserDownloads().some(item => item.tabId === tabId)
        && !Array.from(captureSaveOutputs.active.values()).some(item => item.tabId === tabId)
    },
    released(tabId) {
      // Native destruction already released the player and capture registration.
      // Remove the exact guest before any script-close listener sees the destroyed event.
      embeddedBrowserViews.delete(tabId)
      clearEmbeddedBrowserPageDragSources(tabId)
    },
    markDiscarded(tabId) {
      // sendTabEvent requires this tab's original library to be current.
      emitEmbeddedBrowserState({ tabId, state: 'idle', details: 'memory-release', isLoading: false })
    },
    wake(tabId) {
      const host = viewHosts.host(tabId)
      if (host) activateEmbeddedBrowserTab(host, tabId)
    },
  })

  function getEmbeddedBrowserStagedOutputLeaseStore() {
    if (!embeddedBrowserStagedOutputLeaseStore) {
      embeddedBrowserStagedOutputLeaseStore = getDesktopMediaOutputStore(app.getPath('userData'))
      void embeddedBrowserStagedOutputLeaseStore.ensureReady().catch((error) => {
        runtimeLogger.warn('embedded browser staged output lease reap failed', {
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }
    return embeddedBrowserStagedOutputLeaseStore
  }

  function getEmbeddedBrowserDownloadHandoffStore() {
    if (!embeddedBrowserDownloadHandoffStore) {
      embeddedBrowserDownloadHandoffStore = new DownloadHandoffStore({
        cleanup: cleanupEmbeddedBrowserDownloadFile,
        journalPath: path.join(app.getPath('userData'), 'embedded-browser-download-handoff.json'),
        stagingRootPath: getEmbeddedBrowserDownloadStagingRoot(),
      })
    }
    return embeddedBrowserDownloadHandoffStore
  }

  function enqueueEmbeddedBrowserMseControl(
    tabId: string,
    task: () => Promise<void>,
    queue = embeddedBrowserMseControlQueues,
  ) {
    const previous = queue.get(tabId) || Promise.resolve()
    const next = previous
      .catch(() => undefined)
      .then(task)
    queue.set(tabId, next)
    void next.finally(() => {
      if (queue.get(tabId) === next) {
        queue.delete(tabId)
      }
    }).catch(() => undefined)
    return next
  }

  async function dispatchCapturedResourceToExternalTool(
    toolKey: ExternalToolKey,
    request: { resourceId: string; tabId: string },
  ) {
    if (!captureRuntime) {
      throw new Error('资源捕捉尚未初始化')
    }
    const dispatcher = new ExternalToolDispatcher({
      access: captureRuntime.access,
      execute: (key, payload) => dispatchEmbeddedBrowserExternalTool(key, payload),
    })
    return dispatcher.dispatch({
      resourceId: request.resourceId,
      tabId: request.tabId,
      toolKey,
    })
  }

  function sendTabEvent(tabId: string | undefined, channel: string, payload: unknown) {
    const owner = tabOwners.get(tabId)
    if (!owner || owner.isDestroyed()) return false
    owner.send(channel, payload)
    return true
  }

  function emitEmbeddedBrowserState(payload: EmbeddedBrowserStatePayload) {
    sendTabEvent(payload.tabId, 'embedded-browser:state', payload)
  }

  function rememberDownloadFile(owner: Electron.WebContents, file?: string) {
    if (!file) return
    downloadFiles.set(file, { senderId: owner.id, accountScope: history.accountScope(owner) })
  }

  function emitEmbeddedBrowserDownload(payload: EmbeddedBrowserDownloadPayload, downloadUrls?: string[]) {
    const origin = tabOwners.origin(payload.tabId)
    const binding = downloadOwners.get(payload.downloadId) ?? (origin && {
      senderId: origin.sender.id, libraryId: origin.libraryId, accountScope: history.accountScope(origin.sender),
    })
    const owner = binding && webContents.fromId(binding.senderId)
    if (!binding || !owner || owner.isDestroyed() || (binding.accountScope && history.accountScope(owner) !== binding.accountScope)) {
      if (payload.state === 'completed' && payload.tempPath) void cleanupEmbeddedBrowserDownloadFile(payload.tempPath).catch(() => undefined)
      return false
    }
    downloadOwners.set(payload.downloadId, binding)
    payload = { ...payload, libraryId: binding.libraryId }
    if (payload.state === 'completed') {
      const expiresAt = getEmbeddedBrowserDownloadHandoffStore().record(payload, downloadUrls, binding.accountScope)
      if (expiresAt) payload = { ...payload, expiresAt }
      if (owner && !owner.isDestroyed()) rememberDownloadFile(owner, payload.tempPath)
    } else if (payload.state === 'cancelled' || payload.state === 'failed') {
      downloadOwners.delete(payload.downloadId)
    }
    owner.send('embedded-browser:download', payload)
    return true
  }

  function emitEmbeddedBrowserResourceChange(payload: ResourceStateChange) {
    mediaPreviews.resourceChanged(payload)
    sendTabEvent(payload.tabId, 'embedded-browser:resource-state-change', payload)
  }

  function sendTaskEvent(tabId: string, channel: string, payload: { requestId?: string; tabId: string }) {
    const origin = tabOwners.origin(tabId)
    if (origin && !origin.sender.isDestroyed()) origin.sender.send(channel, { ...payload, libraryId: origin.libraryId })
  }

  function emitEmbeddedBrowserHlsTask(payload: EmbeddedBrowserHlsTaskEventInput) {
    const snapshot = embeddedBrowserHlsSessionOwner.recordTaskEvent(payload)
    if (snapshot) sendTaskEvent(snapshot.tabId, 'embedded-browser:hls-task', snapshot)
  }

  function emitEmbeddedBrowserDashTask(payload: EmbeddedBrowserDashTaskEventInput) {
    const snapshot = embeddedBrowserDashSessionOwner.recordTaskEvent(payload)
    if (snapshot) sendTaskEvent(snapshot.tabId, 'embedded-browser:dash-task', snapshot)
  }

  function createEmbeddedBrowserHlsPlanTaskEventForwarder(input: {
    audioPlan?: EmbeddedBrowserHlsPlanDownloadPayload['plan']
    displayName: string
    onFailedFragments: (failedFragments: number[] | undefined) => void
    previousStates?: string
    plan: EmbeddedBrowserHlsPlanDownloadPayload['plan']
    requestId?: string
    tabId: string
    usingManualKey: boolean
  }) {
    function publish(event: HlsTaskExecutionEvent, fragmentStates: string, fragmentLayout?: EmbeddedBrowserHlsTaskEventInput['fragmentLayout']) {
      if (event.stage === 'ffmpeg' || event.stage === 'completed' || (input.audioPlan && event.stage === 'rewriting-playlist')) {
        input.onFailedFragments(undefined)
      } else if (event.status === 'error' && event.failedFragments?.length) {
        input.onFailedFragments(event.failedFragments)
      }
      if (event.stage === 'completed') return
      emitEmbeddedBrowserHlsTask({
        bytesReceived: event.bytesReceived,
        bytesTotal: event.bytesTotal,
        completedFragments: event.completedFragments,
        displayName: input.displayName,
        error: event.error,
        etaSeconds: event.etaSeconds,
        failedFragments: event.failedFragments,
        ffmpegSpeedText: event.ffmpegSpeedText,
        fragmentLayout,
        fragmentStates,
        message: event.message,
        processedSeconds: event.processedSeconds,
        speedBps: event.speedBps,
        stage: event.stage,
        status: event.status,
        durationSeconds: input.plan.durationSeconds,
        manifestUrl: input.plan.manifestUrl,
        mode: 'local-plan',
        requestId: input.requestId,
        tabId: input.tabId,
        totalFragments: fragmentStates.length,
        usingManualKey: input.usingManualKey,
      })
    }
    return createHlsFragmentProgress(input.plan, input.audioPlan, publish, input.previousStates)
  }

  function emitEmbeddedBrowserLibraryFileDropResult(payload: LibraryFileBrowserDropResult) {
    sendTabEvent(payload.tabId, 'embedded-browser:library-file-drop-result', payload)
  }

  function beginEmbeddedBrowserLibraryFileDropRequest(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    const request = new AbortController()
    const requests = embeddedBrowserLibraryFileDropRequests.get(normalizedTabId) || new Set<AbortController>()
    requests.add(request)
    embeddedBrowserLibraryFileDropRequests.set(normalizedTabId, requests)
    return request
  }

  function isEmbeddedBrowserLibraryFileDropRequestActive(tabId: string, request: AbortController) {
    return !request.signal.aborted
      && embeddedBrowserLibraryFileDropRequests.get(tabId)?.has(request) === true
  }

  function finishEmbeddedBrowserLibraryFileDropRequest(tabId: string, request: AbortController) {
    const requests = embeddedBrowserLibraryFileDropRequests.get(tabId)
    if (!requests) return
    requests.delete(request)
    if (requests.size === 0) {
      embeddedBrowserLibraryFileDropRequests.delete(tabId)
    }
  }

  function cancelEmbeddedBrowserLibraryFileDropRequests(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    const requests = embeddedBrowserLibraryFileDropRequests.get(normalizedTabId)
    embeddedBrowserLibraryFileDropRequests.delete(normalizedTabId)
    requests?.forEach((request) => request.abort())
  }

  function resolveBrowserHost(sender: Electron.WebContents, host?: BrowserWorkspaceHost) {
    const owner = options.resolveOwner ? options.resolveOwner(sender) : options.getMainWindow()
    if (!owner || owner.isDestroyed() || owner.webContents !== sender) return null
    if (host === undefined) return owner
    if (!host || !ownsWorkspaceLibrary(sender, host.libraryId)) return null
    if (host.windowId === 'main') return owner
    return isWorkspaceChildId(host.windowId) ? options.getLayoutWindow?.(owner, host.windowId, host.libraryId) ?? null : null
  }

  function cleanupEmbeddedBrowserDroppedFilesForTab(tabId: string) {
    void embeddedBrowserDroppedFileStore.releaseTab(String(tabId || '').trim())
  }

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

  async function handleLibraryFileDropPayload(tabId: string, rawPayload: Record<string, unknown>) {
    const normalizedTabId = String(tabId || '').trim()
    const payload = normalizeLibraryFileDropPayload(rawPayload)
    if (!normalizedTabId || !payload) return
    if (viewHosts.activeTab(viewHosts.host(normalizedTabId) ?? null) !== normalizedTabId) return
    if (!payload.frameCoordinateSupported) {
      emitEmbeddedBrowserLibraryFileDropResult({
        error: '暂不支持拖入跨域 iframe，请使用网页主页面的上传区域',
        fileName: payload.fileName,
        status: 'failed',
        tabId: normalizedTabId,
      })
      return
    }
    cancelEmbeddedBrowserLibraryFileDropRequests(normalizedTabId)
    const request = beginEmbeddedBrowserLibraryFileDropRequest(normalizedTabId)
    emitEmbeddedBrowserLibraryFileDropResult({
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
      if (!isEmbeddedBrowserLibraryFileDropRequestActive(normalizedTabId, request)) {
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
      const view = getEmbeddedBrowserView(normalizedTabId)
      if (
        !view
        || view.webContents.isDestroyed()
        || !hasEmbeddedBrowserDocument(view, payload.pageUrl)
        || !isEmbeddedBrowserLibraryFileDropRequestActive(normalizedTabId, request)
      ) {
        throw new Error('网页已切换，文件未交付')
      }
      const stagedFile = await stat(stagedPath)
      if (!isEmbeddedBrowserLibraryFileDropRequestActive(normalizedTabId, request)) {
        throw new Error('网页已切换，文件未交付')
      }
      embeddedBrowserDroppedFileStore.retain(normalizedTabId, stagedPath, stagedFile.size)
      retained = true
      const delivered = await dispatchEmbeddedBrowserFileDrop(view, stagedPath, {
        x: payload.clientX,
        y: payload.clientY,
      })
      if (!delivered) throw new Error('当前网页位置没有接收这个文件')
      stagedPath = ''
      emitEmbeddedBrowserLibraryFileDropResult({
        fileName: claim.fileName,
        status: 'delivered',
        tabId: normalizedTabId,
      })
    } catch (error) {
      if (stagedPath) {
        if (retained) {
          const released = await embeddedBrowserDroppedFileStore.release(normalizedTabId, stagedPath)
          if (!released) await cleanupEmbeddedBrowserOpenFile(stagedPath).catch(() => undefined)
        } else {
          await cleanupEmbeddedBrowserOpenFile(stagedPath).catch(() => undefined)
        }
      }
      if (isEmbeddedBrowserLibraryFileDropRequestActive(normalizedTabId, request)) {
        emitEmbeddedBrowserLibraryFileDropResult({
          error: error instanceof Error ? error.message : String(error),
          fileName: payload.fileName,
          status: 'failed',
          tabId: normalizedTabId,
        })
      }
    } finally {
      finishEmbeddedBrowserLibraryFileDropRequest(normalizedTabId, request)
    }
  }

  async function clearEmbeddedBrowserMseSpoolFiles(options: {
    all?: boolean
    resourceKey?: string
    tabId?: string
  }) {
    await embeddedBrowserMseSpoolStore.clear(options)
  }

  async function clearEmbeddedBrowserHlsRetrySessions(options: {
    all?: boolean
    requestId?: string
    tabId?: string
  }) {
    await embeddedBrowserHlsSessionOwner.clearRetry(options)
  }

  async function clearEmbeddedBrowserHlsLiveRecordingSessions(options: {
    all?: boolean
    requestId?: string
    tabId?: string
  }) {
    await embeddedBrowserHlsSessionOwner.clearLive(options)
  }

  async function clearEmbeddedBrowserHlsSessions(options: {
    all?: boolean
    requestId?: string
    tabId?: string
  }) {
    await embeddedBrowserHlsSessionOwner.clear(options)
  }

  function emitCredentialCaptured(payload: EmbeddedBrowserCapturedCredentialEvent) {
    sendTabEvent(payload.tabId, 'embedded-browser:credential-captured', payload)
  }

  function emitCredentialAutoFilled(payload: {
    documentId: string
    tabId: string
    domain: string
    filledUsername: string
    alternatives: Array<{ id: string; username: string }>
  }) {
    sendTabEvent(payload.tabId, 'embedded-browser:credential-autofilled', payload)
  }

  function resolveEmbeddedBrowserTabIdByWebContents(targetContents: Electron.WebContents) {
    for (const [tabId, view] of embeddedBrowserViews.entries()) {
      if (view.webContents === targetContents) {
        return tabId
      }
    }
    return null
  }

  function configureSession() {
    if (embeddedBrowserSessionConfigured) {
      return
    }
    embeddedBrowserSessionConfigured = true
    certificates.install(getEmbeddedBrowserSession())
    void cleanupStaleEmbeddedBrowserOpenFiles().catch(() => undefined)
    void cleanupStaleEmbeddedBrowserDownloadFiles().catch((error) => {
      runtimeLogger.warn('embedded browser download staging cleanup failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    void getEmbeddedBrowserStagedOutputLeaseStore().ensureReady().catch((error) => {
      runtimeLogger.warn('embedded browser staged output lease startup cleanup failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    void getEmbeddedBrowserDownloadHandoffStore().ensureReady().catch((error) => {
      runtimeLogger.warn('embedded browser download handoff journal initialization failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    void Promise.all([embeddedBrowserMseSpoolStore.sweepStale(), sweepOrphanedResourceMergeDirectories()]).catch((error) => {
      runtimeLogger.warn('embedded browser capture temp cleanup failed', { error: String(error) })
    })
    configureEmbeddedBrowserSession({
      onFileSystemRequest: contents => memorySaver.protect(contents.id),
      decisionCache: embeddedBrowserFileSystemOriginDecisions,
      windowForContents(contents) {
        const tabId = resolveEmbeddedBrowserTabIdByWebContents(contents)
        return tabId ? browserWindowForTab(tabId) : null
      },
    })
  }

  function initializeBridges() {
    const browserSession = getEmbeddedBrowserSession()
    initializeEmbeddedBrowserMainBridges({
      emitDownload: emitEmbeddedBrowserDownload,
      resolveTabIdByWebContents: resolveEmbeddedBrowserTabIdByWebContents,
    })
    if (captureRuntime) {
      return
    }
    captureRuntime = new EmbeddedBrowserCaptureRuntime({
      onRequestActivity: (id, request, activity) => memorySaver.requestActivity(id, request, activity),
      resourceStateOptions: { getPageTitle: tabId => {
        const view = getEmbeddedBrowserView(tabId)
        return view && !view.webContents.isDestroyed() ? getEmbeddedBrowserTitle(view) : undefined
      } },
      captureSettings: compileOmniFlowCaptureSettings(
        listEmbeddedBrowserCaptureSettings(),
      ),
      emitChange: emitEmbeddedBrowserResourceChange,
      fetch: (url, init) => browserSession.fetch(url, init),
      onProbeControlPayload: (tabId, payload) => {
        if (payload.event === 'mse-player-change') {
          const view = getEmbeddedBrowserView(tabId)
          if (view) scheduleBufferedPlayerRefresh(tabId, view)
          return
        }
        const controlPayload = authorizeMseControlPayload({
          payload,
          resolveResourceKey: (currentTabId, resourceKey) => (
            captureRuntime?.resolvePageResourceKey(currentTabId, resourceKey) || null
          ),
          tabId,
        })
        if (!controlPayload) {
          runtimeLogger.warn('embedded browser MSE control payload rejected', {
            event: typeof payload.event === 'string' ? payload.event : '',
            resourceKey: typeof payload.resourceKey === 'string' ? payload.resourceKey : '',
            tabId,
          })
          return
        }
        const runtime = captureRuntime
        if (!runtime) return
        if (controlPayload.event === 'mse-flush') {
          void queueMseTrackFlush(runtime, embeddedBrowserMseSpoolStore, tabId, controlPayload,
            write => enqueueEmbeddedBrowserMseControl(tabId, write),
            failure => runtimeLogger.warn('embedded browser MSE spool append failed', { ...failure, resourceKey: controlPayload.resourceKey, tabId }),
          )
          return
        }
        if (controlPayload.event === 'mse-complete' || controlPayload.event === 'mse-save') {
          const track = runtime.getMseTrack(tabId, controlPayload.resourceKey)
          if (!track || track.mseWriteFailure) return
          // Export may wait for a newer flush or run FFmpeg. Neither should
          // block the append queue that has to satisfy that very snapshot.
          const pendingWrites = embeddedBrowserMseControlQueues.get(tabId)
          void enqueueEmbeddedBrowserMseControl(tabId, async () => {
            await pendingWrites
            const current = runtime.getMseTrack(tabId, track.id)
            if (!current || current.mseWriteFailure) return
            await withEmbeddedBrowserView(tabId, async (view) => {
              const downloaded = await runEmbeddedBrowserMseDownloadTask(tabId, view, {
                periodic: controlPayload.event === 'mse-save',
                checkpoint: controlPayload.checkpoint,
                triggerKey: controlPayload.resourceKey,
              })
              if (!downloaded) {
                runtimeLogger.warn('embedded browser MSE automatic save produced no output', { tabId, resourceKey: controlPayload.resourceKey })
              }
            })
          }, embeddedBrowserMseSaveQueues).catch((error) => {
            runtimeLogger.warn('embedded browser MSE automatic save failed', { error: String(error), tabId, resourceKey: controlPayload.resourceKey })
          })
          return
        }
        if (controlPayload.event === 'mse-reset') {
          if (controlPayload.removed) captureRuntime?.removeMseTrack(tabId, controlPayload.resourceKey)
          void enqueueEmbeddedBrowserMseControl(tabId, async () => {
            await clearEmbeddedBrowserMseSpoolFiles({
              resourceKey: controlPayload.resourceKey,
              tabId,
            })
          })
        }
      },
      onProbeError: (tabId, error) => {
        runtimeLogger.warn('embedded browser resource probe payload rejected', {
          error: error instanceof Error ? error.message : String(error),
          tabId,
        })
      },
      pageUrlPolicy: { damn: true },
      webRequest: browserSession.webRequest,
    })
  }

  function createEmbeddedBrowserCapturedResourceFetch(tabId: string, seedResourceId?: string, preview = false): EmbeddedBrowserFragmentFetch {
    const browserSession = getEmbeddedBrowserSession()
    const normalizedSeedResourceId = String(seedResourceId || '').trim()
    return async (input, init) => {
      const resourceUrl = String(input || '').trim()
      // A web manifest may refer to inline media, but cannot authorize a local file or app protocol.
      if (!/^(?:https?:\/\/|data:|blob:)/i.test(resourceUrl)) return new Response(null, { status: 400 })
      let resourceId = captureRuntime?.resolveResourceIdByUrl(tabId, resourceUrl)
      if (!resourceId && normalizedSeedResourceId && captureRuntime) {
        const seedGrant = captureRuntime.access.redeem({
          purpose: 'resource-download',
          resourceId: normalizedSeedResourceId,
          tabId,
        })
        if (seedGrant?.resource.url === resourceUrl) {
          resourceId = normalizedSeedResourceId
        }
      }
      if (resourceId && captureRuntime) {
        const range = new Headers(init?.headers).get('range') || undefined
        if (preview) {
          const capturedMethod = captureRuntime.access.redeem({ purpose: 'resource-download', resourceId, tabId })?.resource.method
          if (capturedMethod && capturedMethod.toUpperCase() !== 'GET') return new Response(null, { status: 405 })
        }
        const accessResult = await captureRuntime.access.fetch({
          cache: init?.cache,
          mediaPreview: preview,
          purpose: 'resource-download',
          range,
          resourceId,
          signal: init?.signal || undefined,
          tabId,
        })
        if (preview && !accessResult.response.url) Object.defineProperty(accessResult.response, 'url', { value: accessResult.finalUrl })
        return accessResult.response
      }
      if (preview) return fetchUncapturedHlsPreviewUrl(resourceUrl, init || {}, (url, options) => browserSession.fetch(url, options))
      const fallbackHeaders = new Headers()
      const rendererHeaders = new Headers(init?.headers)
      for (const headerName of ['accept', 'range']) {
        const headerValue = rendererHeaders.get(headerName)
        if (headerValue) {
          fallbackHeaders.set(headerName, headerValue)
        }
      }
      return browserSession.fetch(input, {
        ...init,
        headers: fallbackHeaders,
      })
    }
  }

  function getEmbeddedBrowserTitle(view: WebContentsView) {
    const runtimeTitle = view.webContents.getTitle()
    if (runtimeTitle.trim()) {
      return runtimeTitle
    }
    return undefined
  }

  function emitEmbeddedBrowserTabState(
    tabId: string,
    view: WebContentsView,
    payload: Omit<EmbeddedBrowserStatePayload, 'tabId' | 'title' | 'url'> & {
      iconSourceUrl?: string
      iconUrl?: string
      title?: string
      url?: string
    },
  ) {
    if (!view.webContents || view.webContents.isDestroyed() || embeddedBrowserViews.get(tabId) !== view) return
    const currentDocument = !payload.url || payload.url === view.webContents.getURL()
    const title = payload.title ?? getEmbeddedBrowserTitle(view)
    if (currentDocument && payload.details === 'page-favicon-updated') browserMedia.updateFavicon(tabId)
    emitEmbeddedBrowserState({
      canGoBack: view.webContents.canGoBack(),
      canGoForward: view.webContents.canGoForward(),
      iconSourceUrl: currentDocument ? embeddedBrowserIconSourceUrls.get(tabId) : '',
      iconUrl: currentDocument ? embeddedBrowserIconUrls.get(tabId) : '',
      tabId,
      title,
      titleSource: title ? 'page' : undefined,
      ...payload,
    })
  }

  function emitEmbeddedBrowserTabSnapshot(
    tabId: string,
    view: WebContentsView,
    payload?: Omit<EmbeddedBrowserStatePayload, 'tabId' | 'title' | 'url'> & {
      iconSourceUrl?: string
      iconUrl?: string
      title?: string
      url?: string
    },
  ) {
    emitEmbeddedBrowserTabState(tabId, view, {
      state: 'ready',
      url: payload?.url ?? (embeddedBrowserLastCommittedUrls.get(tabId) || view.webContents.getURL() || undefined),
      ...payload,
    })
  }

  function getEmbeddedBrowserView(tabId: string) {
    const view = embeddedBrowserViews.get(tabId)
    if (!view) return null
    if (!view.webContents || view.webContents.isDestroyed()) {
      embeddedBrowserViews.delete(tabId)
      embeddedBrowserLastCommittedUrls.delete(tabId)
      embeddedBrowserIconUrls.delete(tabId)
      embeddedBrowserIconSourceUrls.delete(tabId)
      if (view?.webContents) captureRuntime?.disposeWebContents(view.webContents.id)
      return null
    }
    return view
  }

  function handleActiveViewInputShortcut(input: Electron.Input, window = options.getMainWindow()) {
    const tabId = viewHosts.activeTab(window)
    const view = tabId && getEmbeddedBrowserView(tabId)
    return view ? handleEmbeddedBrowserInputShortcut(view.webContents, input) : false
  }

  function toggleActiveViewDevTools() {
    const tabId = viewHosts.activeTab(BrowserWindow.getFocusedWindow())
    const view = tabId && getEmbeddedBrowserView(tabId)
    if (!view) return false
    toggleEmbeddedBrowserDevTools(view.webContents)
    return true
  }

  const suspendingProbeViews = new WeakSet<WebContentsView>()
  const captureModeTransitions = new Map<string, Promise<unknown>>()

  function queueCaptureTransition<T>(tabId: string, apply: () => Promise<T>) {
    const prior = captureModeTransitions.get(tabId)
    const result = prior ? prior.then(apply, apply) : apply()
    captureModeTransitions.set(tabId, result)
    const cleanup = () => {
      if (captureModeTransitions.get(tabId) === result) captureModeTransitions.delete(tabId)
    }
    void result.then(cleanup, cleanup)
    return result
  }

  function changeResourceCaptureMode(tabId: string, selectMode: (current: CaptureMode) => CaptureMode) {
    return queueCaptureTransition(tabId, () => applyCaptureMode(tabId, selectMode))
  }

  async function tryInstallEmbeddedBrowserResourceProbe(tabId: string, view: WebContentsView, requireDocumentStart = false) {
    return installEmbeddedBrowserResourceProbe(tabId, view, () => {
      if (suspendingProbeViews.has(view)) return null
      const current = captureRuntime?.bindProbeDocument(tabId)
      const next = captureRuntime?.prepareNextProbeDocument(tabId)
      return current && next ? { current, next } : null
    }, requireDocumentStart)
  }

  function getEmbeddedBrowserCaptureSnapshot(tabId: string): ResourceStateSnapshot | null {
    return captureRuntime?.getSnapshot(String(tabId || '').trim()) || null
  }

  function setEmbeddedBrowserCaptureMode(
    tabId: string,
    mode: CaptureMode,
  ): ResourceStateSnapshot | null {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId || !captureRuntime?.setCaptureMode(normalizedTabId, mode)) {
      return getEmbeddedBrowserCaptureSnapshot(normalizedTabId)
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (view) {
      playerAttributionModes.get(view)?.(isCaptureFeatureEnabled(mode, 'network') || isCaptureFeatureEnabled(mode, 'search'))
      serviceWorkerTimingModes.get(view)?.(isCaptureFeatureEnabled(mode, 'network'))
      if (!isCaptureFeatureEnabled(mode, 'buffered')) forgetBufferedPlayer(view)
    }
    return getEmbeddedBrowserCaptureSnapshot(normalizedTabId)
  }

  async function applyCaptureMode(tabId: string, selectMode: (current: CaptureMode) => CaptureMode) {
    let before = getEmbeddedBrowserCaptureSnapshot(tabId)
    if (!before && selectMode('off') === 'network') {
      // Register the request listener before the first URL, while the DOM start page is visible.
      const view = createEmbeddedBrowserView(tabId)
      if (view) {
        viewsAwaitingFirstNavigation.add(view)
        before = getEmbeddedBrowserCaptureSnapshot(tabId)
      }
    }
    if (before?.status !== 'active') return before
    const mode = selectMode(before.captureMode)
    if (mode === before.captureMode) return before
    const view = getEmbeddedBrowserView(tabId)
    if (!view) return setEmbeddedBrowserCaptureMode(tabId, mode)
    const buffered = isCaptureFeatureEnabled(mode, 'buffered')
    const wasBuffered = isCaptureFeatureEnabled(before.captureMode, 'buffered')
    const bufferingChanged = buffered !== wasBuffered
    const search = isCaptureFeatureEnabled(mode, 'search')
    const searchChanged = search !== isCaptureFeatureEnabled(before.captureMode, 'search')
    const probeChanged = bufferingChanged || searchChanged
    const startingNetwork = isCaptureFeatureEnabled(mode, 'network') && !isCaptureFeatureEnabled(before.captureMode, 'network')

    if (probeChanged && (!hasPageCapture(mode) || (bufferingChanged && !buffered))) {
      suspendingProbeViews.add(view)
      try {
        await suspendEmbeddedBrowserResourceProbe(view, search)
      } catch (error) {
        runtimeLogger.warn('embedded browser page capture suspension failed', { error: String(error), tabId })
      }
      try {
        // Finish already accepted writes before the new mode closes the MSE control route.
        await embeddedBrowserMseControlQueues.get(tabId)
      } finally {
        suspendingProbeViews.delete(view)
      }
    }
    if (getEmbeddedBrowserView(tabId) !== view) return getEmbeddedBrowserCaptureSnapshot(tabId)
    let current = setEmbeddedBrowserCaptureMode(tabId, mode)
    if (current?.status !== 'active' || current.captureMode !== mode) return current
    if (probeChanged && hasPageCapture(mode)) {
      await tryInstallEmbeddedBrowserResourceProbe(tabId, view)
      current = getEmbeddedBrowserCaptureSnapshot(tabId)
      if (current?.status !== 'active' || getEmbeddedBrowserView(tabId) !== view) return current
    }
    const contents = view.webContents
    const url = contents.getURL()
    const startBufferOnPage = bufferingChanged && buffered && !!url
    const replayNetworkRequests = startingNetwork && !wasBuffered && /^https?:\/\//i.test(url)
    // Navigation discards document-owned tracks, retry files and in-flight jobs.
    const waitingForResponse = contents.isWaitingForResponse()
    const shouldReload = (startBufferOnPage || replayNetworkRequests) && !waitingForResponse
      && !current.resources.some(resource => resource.source === 'probe' && resource.resourceType === 'mse-stream')
      && !embeddedBrowserHlsSessionOwner.hasDocumentWork(tabId)
      && !embeddedBrowserDashSessionOwner.hasDocumentWork(tabId)
    if (bufferingChanged && buffered) {
      if (shouldReload || waitingForResponse) startBufferedPlayerAfterNavigation(tabId, view, shouldReload ? url : undefined)
      else startBufferedPlayer(tabId, view)
    }
    if (shouldReload) await handleReload(tabId)
    return current
  }

  function setCaptureFeature(tabId: string, feature: CaptureFeature, enabled: boolean) {
    return changeResourceCaptureMode(tabId, current => changeCaptureFeature(current, feature, enabled))
  }

  async function reloadWithDeepSearch(tabId: string, url: string): Promise<DeepSearchReloadResult> {
    const view = getEmbeddedBrowserView(tabId)
    const host = viewHosts.host(tabId)
    const generation = captureRuntime?.getNavigationGeneration(tabId)
    if (!view || !host || generation === undefined || !/^https?:\/\//i.test(url) || captureModeTransitions.has(tabId)) return 'unavailable'
    const revision = viewHosts.revision(host)
    const checkPage = (current: ResourceStateSnapshot | null): Exclude<DeepSearchReloadResult, 'reloaded'> | undefined => {
      if (current?.status !== 'active' || viewHosts.host(tabId) !== host || viewHosts.revision(host) !== revision
        || viewHosts.activeTab(host) !== tabId || getEmbeddedBrowserView(tabId) !== view || view.webContents.isDestroyed()
        || view.webContents.getURL() !== url || view.webContents.isLoadingMainFrame()
        || captureRuntime?.getNavigationGeneration(tabId) !== generation) return 'unavailable'
      if (isCaptureFeatureEnabled(current.captureMode, 'buffered') || current.resources.some(item => item.resourceType === 'mse-stream')
        || hasDocumentWork(tabId)) return 'protected'
    }
    return queueCaptureTransition<DeepSearchReloadResult>(tabId, async () => {
      const current = getEmbeddedBrowserCaptureSnapshot(tabId)
      if (current?.status !== 'active') return 'unavailable'
      const blocked = checkPage(current)
      if (blocked) return blocked
      if (!isCaptureFeatureEnabled(current.captureMode, 'search')) {
        setEmbeddedBrowserCaptureMode(tabId, changeCaptureFeature(current.captureMode, 'search', true))
      }
      const installed = await tryInstallEmbeddedBrowserResourceProbe(tabId, view, true)
      const afterInstall = checkPage(getEmbeddedBrowserCaptureSnapshot(tabId))
      if (afterInstall) return afterInstall
      if (!installed) return 'unavailable'
      await handleReload(tabId, true)
      return 'reloaded'
    })
  }

  function clearEmbeddedBrowserCaptureResources(tabId: string): ResourceStateSnapshot | null {
    const normalizedTabId = String(tabId || '').trim()
    captureRuntime?.clearResources(normalizedTabId)
    return getEmbeddedBrowserCaptureSnapshot(normalizedTabId)
  }

  async function probeEmbeddedBrowserVideoSize(tabId: string, resourceId: string, requestId: string) {
    const runtime = captureRuntime
    if (!runtime || typeof requestId !== 'string' || !requestId || requestId.length > 128) return null
    const access = { tabId, resourceId, purpose: 'resource-inspection' as const }
    const resource = runtime.access.redeem(access)?.resource
    if (!resource || resource.source !== 'network' || (resource.method && resource.method.toUpperCase() !== 'GET')) return null
    const playlist = isHlsResource(resource)
    const role = getCapturedTrackRole(resource)
    if (!playlist && (role === 'audio' || (role !== 'video' && resource.kind !== 'media'))) return null

    const fetchChild = createEmbeddedBrowserCapturedResourceFetch(tabId, resourceId, true)
    return runRegisteredEmbeddedBrowserTransfer(tabId, async signal => {
      const stillOwned = () => runtime.access.redeem(access)?.resource.url === resource.url
      const size = await probeCapturedVideoSize({
        url: resource.url, playlist, signal,
        fetch: async (url, init) => {
          if (!stillOwned()) throw new Error('CAPTURE_PREVIEW_EXPIRED')
          if (url !== resource.url) return fetchChild(url, init)
          const response = await runtime.access.fetch({
            ...access, mediaPreview: true, cache: init.cache, signal: init.signal || undefined,
            range: new Headers(init.headers).get('range') || undefined,
          })
          if (!response.response.url) Object.defineProperty(response.response, 'url', { value: response.finalUrl })
          return response.response
        },
      })
      return !signal.aborted && stillOwned() ? size : null
    }, 'capture-inline-preview', requestId)
  }

  async function inspectEmbeddedBrowserCapturedResource(
    tabId: string,
    resourceId: string,
    encoding: 'base64' | 'utf8',
    previewRequestId?: string,
  ) {
    const runtime = captureRuntime
    if (!runtime) throw new Error('资源捕捉尚未初始化')
    if (!previewRequestId) return runtime.inspection.inspect({ encoding, resourceId, tabId })
    return runRegisteredEmbeddedBrowserTransfer(tabId, async signal => {
      const snapshot = runtime.getSnapshot(tabId)
      const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === resourceId)
      if (!resource || isServiceWorkerTimingResource(resource) || (resource.method && resource.method.toUpperCase() !== 'GET')) {
        throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
      }
      if (resource.source === 'probe' && resource.url.startsWith('blob:')) {
        const view = getEmbeddedBrowserView(tabId)
        const pageKey = runtime.resolvePageResourceKey(tabId, resourceId)
        if (!pageKey || !view || resource.resourceType === 'mse-stream' || (resource.contentLength ?? 0) > DEFAULT_MAX_INSPECTION_BYTES) {
          throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
        }
        const sample = await readEmbeddedBrowserPageBlob(view, resource.url, DEFAULT_MAX_INSPECTION_BYTES)
        if (signal.aborted || runtime.resolvePageResourceKey(tabId, resourceId) !== pageKey) throw new Error('CAPTURE_PREVIEW_EXPIRED')
        return projectPageBlobPreview(sample, resource, encoding)
      }
      if (resource.kind !== 'subtitle' || encoding !== 'utf8') throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
      return runtime.inspection.inspect({ encoding, resourceId, tabId, signal })
    }, 'capture-inline-preview', previewRequestId)
  }

  async function withEmbeddedBrowserView<Result>(
    tabId: string,
    runner: (view: WebContentsView) => Promise<Result>,
  ) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return null
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return null
    }
    return runner(view)
  }

  function getEmbeddedBrowserFrameList(view: WebContentsView): WebFrameMain[] {
    const mainFrame = view.webContents.mainFrame
    if (!mainFrame) {
      return []
    }
    return [mainFrame, ...mainFrame.framesInSubtree.filter((frame) => frame !== mainFrame)]
  }

  function mergeCatchToolkitStatePayloads(
    states: EmbeddedBrowserCatchToolkitStatePayload[],
  ): EmbeddedBrowserCatchToolkitStatePayload | null {
    const firstState = states[0]
    if (!firstState) {
      return null
    }
    // A pair must come from a single unambiguous source, including across frames.
    const activeStates = states.filter(state => state.streamCount > 0)
    const pairState = activeStates.length === 1 ? activeStates[0] : undefined
    const primaryState = [...activeStates].sort((a, b) => b.capturedMediaSizeBytes - a.capturedMediaSizeBytes)[0]
    const diagnosticStates = states.map((state) => state.diagnostics)
    const installedAtValues = diagnosticStates
      .map((diagnostics) => diagnostics.installedAt)
      .filter((value) => value > 0)
    return {
      audioResourceKey: pairState?.audioResourceKey || '',
      audioSizeBytes: pairState?.audioSizeBytes || 0,
      autoSeekToBufferedEnd: firstState.autoSeekToBufferedEnd,
      muteWhileAutoSeeking: firstState.muteWhileAutoSeeking,
      playerTargetStatus: 'idle',
      playerCandidateCount: states.reduce((sum, frame) => sum + frame.playerCandidateCount, 0),
      playerCandidatesPending: states.some(frame => frame.playerCandidatesPending),
      autoDownloadOnComplete: firstState.autoDownloadOnComplete,
      capturedMediaSizeBytes: states.reduce((totalBytes, state) => {
        return totalBytes + Math.max(0, Number(state.capturedMediaSizeBytes || 0))
      }, 0),
      clearCacheOnComplete: firstState.clearCacheOnComplete,
      currentFileName: states.map((state) => state.currentFileName).find(Boolean) || '',
      diagnostics: {
        appendBufferCount: diagnosticStates.reduce((totalCount, diagnostics) => totalCount + Math.max(0, Number(diagnostics.appendBufferCount || 0)), 0),
        frameCount: states.length,
        frameUrl: diagnosticStates.map((diagnostics) => diagnostics.frameUrl).find(Boolean) || '',
        hookErrors: diagnosticStates.reduce((totalCount, diagnostics) => totalCount + Math.max(0, Number(diagnostics.hookErrors || 0)), 0),
        installedAt: installedAtValues.length ? Math.min(...installedAtValues) : 0,
        lastAppendAt: Math.max(...diagnosticStates.map((diagnostics) => diagnostics.lastAppendAt || 0)),
        lastError: diagnosticStates.map((diagnostics) => diagnostics.lastError).find(Boolean) || '',
        mediaSourceAvailable: diagnosticStates.some((diagnostics) => diagnostics.mediaSourceAvailable),
        mediaSourceHooked: diagnosticStates.some((diagnostics) => diagnostics.mediaSourceHooked),
        sourceBufferCount: diagnosticStates.reduce((totalCount, diagnostics) => totalCount + Math.max(0, Number(diagnostics.sourceBufferCount || 0)), 0),
      },
      isCaptureComplete: activeStates.length > 0 && activeStates.every(state => state.isCaptureComplete),
      manualFileName: firstState.manualFileName,
      primaryResourceKey: primaryState?.primaryResourceKey || '',
      regexWarning: states.map((state) => state.regexWarning).find(Boolean) || '',
      regexRule: firstState.regexRule,
      restartAlwaysFromBeginning: firstState.restartAlwaysFromBeginning,
      saveEveryGigabyte: firstState.saveEveryGigabyte,
      selectorWarning: states.map((state) => state.selectorWarning).find(Boolean) || '',
      selectorRule: firstState.selectorRule,
      streamCount: states.reduce((totalCount, state) => totalCount + Math.max(0, Number(state.streamCount || 0)), 0),
      trimExtraMediaHeaders: firstState.trimExtraMediaHeaders,
      videoResourceKey: pairState?.videoResourceKey || '',
      videoSizeBytes: pairState?.videoSizeBytes || 0,
    }
  }

  async function createMissingCatchToolkitProbeState(
    view: WebContentsView,
  ): Promise<EmbeddedBrowserCatchToolkitStatePayload> {
    const frames = getEmbeddedBrowserFrameList(view)
    const diagnostics = await Promise.all(frames.map(async (frame) => {
      try {
        return await frame.executeJavaScript(`
          (() => ({
            frameUrl: String(location.href || ''),
            installError: globalThis[${JSON.stringify(EMBEDDED_BROWSER_RESOURCE_INSTALL_ERROR_KEY)}] || null,
            mediaSourceAvailable: typeof MediaSource !== 'undefined',
          }))()
        `, true) as { frameUrl?: string; installError?: unknown; mediaSourceAvailable?: boolean }
      } catch {
        return null
      }
    }))
    const validDiagnostics = diagnostics.filter((item): item is { frameUrl?: string; installError?: unknown; mediaSourceAvailable?: boolean } => Boolean(item))
    const installError = validDiagnostics
      .map((item) => item.installError)
      .find((item) => item && typeof item === 'object') as Record<string, unknown> | undefined
    const installErrorMessage = installError
      ? [
          installError.name ? String(installError.name) : '',
          installError.message ? String(installError.message) : '',
        ].filter(Boolean).join(': ') || 'probe 安装失败'
      : 'probe 未安装或读取不到'
    return {
      audioResourceKey: '',
      audioSizeBytes: 0,
      autoSeekToBufferedEnd: false,
      muteWhileAutoSeeking: true,
      playerTargetStatus: 'idle',
      playerCandidateCount: 0,
      autoDownloadOnComplete: false,
      capturedMediaSizeBytes: 0,
      clearCacheOnComplete: false,
      currentFileName: '',
      diagnostics: {
        appendBufferCount: 0,
        frameCount: frames.length,
        frameUrl: validDiagnostics.map((item) => item.frameUrl).find(Boolean) || '',
        hookErrors: 0,
        installedAt: 0,
        lastAppendAt: 0,
        lastError: installErrorMessage,
        mediaSourceAvailable: validDiagnostics.some((item) => item.mediaSourceAvailable),
        mediaSourceHooked: false,
        sourceBufferCount: 0,
      },
      isCaptureComplete: false,
      manualFileName: '',
      primaryResourceKey: '',
      regexWarning: '',
      regexRule: '',
      restartAlwaysFromBeginning: false,
      saveEveryGigabyte: false,
      selectorWarning: '',
      selectorRule: '',
      streamCount: 0,
      trimExtraMediaHeaders: false,
      videoResourceKey: '',
      videoSizeBytes: 0,
    }
  }

  async function extractEmbeddedBrowserMseResourceFromFrames(
    tabId: string,
    view: WebContentsView,
    resourceKey: string,
    selection: 'export' | 'original' = 'export',
  ): Promise<EmbeddedBrowserExtractedResourceFile | null> {
    const runtime = captureRuntime
    const owner = runtime?.getMseTrack(tabId, resourceKey)
    if (!runtime || !owner) return null
    const currentTrack = () => {
      const track = runtime.getMseTrack(tabId, owner.id)
      if (track?.mseWriteFailure) throw new Error(track.mseWriteFailure.code)
      if (track?.ump && !track.mseComplete) throw new Error('MSE_CAPTURE_INCOMPLETE')
      return track
    }
    if (!currentTrack()) return null
    const frames = getEmbeddedBrowserFrameList(view)
    const executors = frames.length
      ? frames.map(frame => (script: string) => frame.executeJavaScript(script, true))
      : [(script: string) => view.webContents.executeJavaScript(script, true)]
    for (const execute of executors) {
      const capture = await extractEmbeddedBrowserResourceFromPage(execute, resourceKey).catch(() => null)
      if (!capture || capture.resourceKey !== resourceKey) continue
      if (!currentTrack()) return null
      const startOffset = selection === 'original' ? 0 : capture.mseExportOffset ?? 0
      const spoolBytes = capture.spoolBytes ?? 0
      if (spoolBytes < 0 || startOffset < 0 || startOffset >= spoolBytes + Buffer.byteLength(capture.base64, 'base64')) return null
      if (!spoolBytes) {
        const base64 = startOffset ? Buffer.from(capture.base64, 'base64').subarray(startOffset).toString('base64') : capture.base64
        return { ...capture, base64, mseExportOffset: startOffset }
      }
      // Hold the page snapshot fixed while console delivery and disk catch up.
      for (let attempt = 0; attempt < 4; attempt++) {
        await embeddedBrowserMseControlQueues.get(tabId)
        const spool = await embeddedBrowserMseSpoolStore.get(tabId, resourceKey)
        if (!currentTrack()) return null
        // Each append requires its exact original offset, and a retired track
        // receives a new key. A later revision still contains this prefix.
        if (!spool || spool.bytesWritten < spoolBytes || (spool.revision ?? -1) < (capture.spoolRevision ?? 0)) {
          if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 75))
          continue
        }
        const leases = getEmbeddedBrowserStagedOutputLeaseStore()
        // This snapshot can be opened in the system player. A website's file
        // name never determines the file extension handed to the OS.
        const container = String(capture.mimeType || '').split(';')[0].toLowerCase()
        const extension = container.endsWith('/webm') ? 'webm' : container === 'audio/mp4' ? 'm4a'
          : container === 'audio/mpeg' ? 'mp3' : container.endsWith('/ogg') ? 'ogg'
          : container === 'video/mp2t' ? 'ts' : container.endsWith('/mp4') ? 'mp4' : 'bin'
        const lease = await leases.create({ fileName: `buffered-track.${extension}`, ownerTaskId: tabId, purpose: 'mse-capture-snapshot' })
        try {
          await writeMseSpoolSnapshot(spool.filePath, lease.path, spoolBytes, Buffer.from(capture.base64, 'base64'), startOffset)
          return {
            fileName: capture.fileName, filePath: lease.path, mimeType: capture.mimeType,
            mseExportOffset: startOffset, mseReinitialized: capture.mseReinitialized, mseRevision: capture.mseRevision,
            mseSnapshotLeaseId: lease.leaseId, resourceKey, streamType: capture.streamType,
          }
        } catch (error) {
          await leases.release(lease.leaseId)
          throw error
        }
      }
    }
    return null
  }

  async function releaseMseSnapshots(files: EmbeddedBrowserExtractedResourceFile[]) {
    const leaseIds = files.flatMap(file => file.mseSnapshotLeaseId ? [file.mseSnapshotLeaseId] : [])
    if (leaseIds.length) await Promise.allSettled(leaseIds.map(id => getEmbeddedBrowserStagedOutputLeaseStore().release(id)))
  }

  async function acknowledgeSavedMseTracks(view: WebContentsView, files: SavedBufferedTrack[], force = false) {
    // Keep the original pair recoverable if either exported track was shortened.
    if (files.some(file => file.mseExportOffset)) return
    const tracks = files.filter(file => file.resourceKey?.startsWith('mse-stream:') && Number.isSafeInteger(file.mseRevision))
      .map(file => ({ resourceKey: file.resourceKey, revision: file.mseRevision }))
    if (!tracks.length) return
    const script = `globalThis.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__?.clearSavedMseTracks?.(${JSON.stringify(tracks)}, ${force})`
    const frames = getEmbeddedBrowserFrameList(view)
    if (frames.length) await Promise.allSettled(frames.map(frame => frame.executeJavaScript(script, true)))
    else await view.webContents.executeJavaScript(script, true).catch(() => undefined)
  }

  async function downloadEmbeddedBrowserMseResourcesToDownloads(
    tabId: string,
    view: WebContentsView,
    options: { checkpoint?: number; periodic?: boolean; signal?: AbortSignal; triggerKey?: string } = {},
  ) {
    const throwIfAborted = () => {
      if (options.signal?.aborted) {
        throw createEmbeddedBrowserAbortError()
      }
    }
    throwIfAborted()
    const snapshot = captureRuntime?.getSnapshot(tabId)
    if (!snapshot || snapshot.status !== 'active') {
      return false
    }

    const tracks = snapshot.resources.filter(resource => resource.kind === 'media' && resource.resourceType === 'mse-stream')
      .map(resource => ({ resource, key: captureRuntime?.resolvePageResourceKey(tabId, resource.id) || '' }))
      .filter(track => track.key)
    const groups = selectMseDownloadGroups(tracks, options.triggerKey)
    const resourceKeys = groups.flatMap(group => group.map(track => track.key))
    if (!resourceKeys.length) {
      return false
    }

    const extractedResources: EmbeddedBrowserExtractedResourceFile[] = []
    try {
      for (const resourceKey of resourceKeys) {
        try {
          throwIfAborted()
          const resource = await extractEmbeddedBrowserMseResourceFromFrames(tabId, view, resourceKey, options.periodic ? 'original' : 'export')
          if (resource) {
            if (options.checkpoint) {
              const parsed = path.parse(resource.fileName)
              resource.fileName = `${parsed.name}-snapshot${options.checkpoint}${parsed.ext}`
            }
            extractedResources.push(resource)
          }
          throwIfAborted()
        } catch (error) {
          if (isEmbeddedBrowserAbortError(error)) {
            throw error
          }
          runtimeLogger.warn('embedded browser MSE resource download failed', {
            error: error instanceof Error ? error.message : String(error),
            resourceKey,
            tabId,
          })
        }
      }

      if (!extractedResources.length) {
        return false
      }

      const pageUrl = view.webContents.getURL() || embeddedBrowserLastCommittedUrls.get(tabId) || undefined
      const stagingRootPath = getEmbeddedBrowserDownloadStagingRoot()
      const stageResource = async (
        resource: EmbeddedBrowserExtractedResourceFile,
        outputFileName = resource.fileName,
        outputPath?: string,
      ) => {
        throwIfAborted()
        const targetPath = outputPath || await createMseDownloadStagingPath({
          fileName: outputFileName,
          stagingRootPath,
        })
        await stageMseDownloadResource({
          emitCompleted: () => emitMseDownloadCompleted({
            emitDownload: emitEmbeddedBrowserDownload,
            fileName: outputFileName,
            filePath: targetPath,
            mimeType: resource.mimeType,
            pageUrl,
            resourceKey: resource.resourceKey || 'mse-stream:captured',
            streamType: resource.streamType,
            tabId,
            url: resource.url,
          }),
          filePath: targetPath,
          resource,
          signal: options.signal,
          writeResource: !outputPath,
          writeResourceToFile: async (resourceToWrite, stagedPath) => {
            await saveEmbeddedBrowserExtractedResourceFile(resourceToWrite, stagedPath, {
              signal: options.signal,
            })
          },
        })
      }

      const stagePair = async (videoResource: EmbeddedBrowserExtractedResourceFile, audioResource: EmbeddedBrowserExtractedResourceFile) => {
        const mergedFileName = deriveEmbeddedBrowserMergedFileName(
          videoResource.fileName,
          audioResource.fileName,
        )
        const mergedOutputPath = await createMseDownloadStagingPath({
          fileName: mergedFileName,
          stagingRootPath,
        })
        try {
          throwIfAborted()
          await mergeEmbeddedBrowserResourceTracks({
            audio: audioResource,
            outputPath: mergedOutputPath,
            signal: options.signal,
            video: videoResource,
          })
          await stageResource({
            fileName: mergedFileName,
            filePath: mergedOutputPath,
            mimeType: 'video/mp4',
            resourceKey: 'mse-stream:merged',
            streamType: 'video',
          }, mergedFileName, mergedOutputPath)
          return true
        } catch (error) {
          await rm(mergedOutputPath, { force: true }).catch(() => undefined)
          if (isEmbeddedBrowserAbortError(error)) {
            throw error
          }
          runtimeLogger.warn('embedded browser MSE track merge failed; falling back to per-track output', {
            error: error instanceof Error ? error.message : String(error),
            tabId,
          })
        }
        return false
      }

      let downloaded = false
      // Use the main-owned resource registry to group tracks. Unattributed tracks stay independent.
      const extractedByKey = new Map(extractedResources.map(resource => [resource.resourceKey, resource]))
      for (const group of groups) {
        if (group.some(({ resource }) => {
          const current = captureRuntime?.getMseTrack(tabId, resource.id)
          return !current || current.mseWriteFailure
        })) continue
        const files = group.map(track => extractedByKey.get(track.key))
        const audio = files.find(file => file?.streamType === 'audio')
        const video = files.find(file => file?.streamType === 'video')
        let savedAll = true
        if (group.length === 2 && group[0]?.resource.mseGroupId
          && audio && video && !files.some(file => file?.mseReinitialized && !file.mseExportOffset) && await stagePair(video, audio)) {
          downloaded = true
        } else {
          for (const file of files) {
            if (!file) {
              savedAll = false
              continue
            }
            try {
              throwIfAborted()
              await stageResource(file, deriveEmbeddedBrowserExtractedResourceOutputFileName(file.fileName))
              downloaded = true
            } catch (error) {
              if (isEmbeddedBrowserAbortError(error)) throw error
              savedAll = false
              runtimeLogger.warn('embedded browser MSE resource staging failed', { error: String(error), resourceKey: file.resourceKey, tabId })
            }
          }
        }
        throwIfAborted()
        if (savedAll && !options.checkpoint) await acknowledgeSavedMseTracks(view, files.filter((file): file is EmbeddedBrowserExtractedResourceFile => Boolean(file)), options.periodic)
      }
      throwIfAborted()
      return downloaded
    } finally {
      await releaseMseSnapshots(extractedResources)
    }
  }

  async function runEmbeddedBrowserMseDownloadTask(
    tabId: string,
    view: WebContentsView,
    options: { checkpoint?: number; periodic?: boolean; triggerKey?: string } = {},
  ) {
    return runRegisteredEmbeddedBrowserTransfer(
      tabId,
      (signal) => downloadEmbeddedBrowserMseResourcesToDownloads(tabId, view, {
        ...options,
        signal,
      }),
      'mse-download',
    )
  }

  async function extractEmbeddedBrowserResourceFromFrames(
    tabId: string,
    view: WebContentsView,
    resourceKey: string,
  ) {
    if (resourceKey.startsWith('mse-stream:')) return extractEmbeddedBrowserMseResourceFromFrames(tabId, view, resourceKey)
    const frames = getEmbeddedBrowserFrameList(view)
    if (!frames.length) {
      return extractEmbeddedBrowserResourceFromPage(
        (script) => view.webContents.executeJavaScript(script, true),
        resourceKey,
      )
    }
    for (const frame of frames) {
      try {
        const resource = await extractEmbeddedBrowserResourceFromPage(
          (script) => frame.executeJavaScript(script, true),
          resourceKey,
        )
        if (resource) {
          return resource
        }
      } catch {
        // Ignore frames that navigated or do not contain the probe.
      }
    }
    return null
  }

  function sanitizeEmbeddedBrowserOutputFileName(input: string) {
    return String(input || '')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      || 'download'
  }

  async function deriveEmbeddedBrowserPreferredOutputPath(
    directoryPath: string,
    fileName: string,
  ) {
    const normalizedDirectory = path.resolve(String(directoryPath || '').trim())
    if (!normalizedDirectory) {
      throw new Error('无效的输出目录')
    }
    await mkdir(normalizedDirectory, { recursive: true })
    const parsedName = path.parse(sanitizeEmbeddedBrowserOutputFileName(fileName))
    const extension = parsedName.ext || ''
    const baseName = parsedName.name || parsedName.base || 'download'

    for (let attempt = 0; attempt < 5000; attempt += 1) {
      const suffix = attempt === 0 ? '' : ` (${attempt})`
      const candidatePath = path.join(normalizedDirectory, `${baseName}${suffix}${extension}`)
      const exists = await access(candidatePath)
        .then(() => true)
        .catch(() => false)
      if (!exists) {
        return candidatePath
      }
    }
    return path.join(normalizedDirectory, `${baseName}-${Date.now()}${extension}`)
  }

  function browserWindowForTab(tabId: string) {
    const owner = tabOwners.get(tabId)
    return viewHosts.host(tabId) ?? (owner && !owner.isDestroyed() ? resolveBrowserHost(owner) : null)
  }

  function savingToDirectory(payload: { outputDirectoryPath?: string; useSystemSaveDialog?: boolean }) {
    return payload.useSystemSaveDialog === false || Boolean(payload.outputDirectoryPath?.trim())
  }

  async function resolveEmbeddedBrowserOutputPath(tabId: string, payload: {
    defaultFileName: string
    filters?: Array<{ extensions: string[]; name: string }>
    outputDirectoryPath?: string
    useSystemSaveDialog?: boolean
  }): Promise<string | null> {
    const defaultFileName = sanitizeEmbeddedBrowserOutputFileName(payload.defaultFileName)
    const preferredDirectory = String(payload.outputDirectoryPath || '').trim()
    if (savingToDirectory(payload)) {
      const targetDirectory = preferredDirectory || app.getPath('downloads')
      return deriveEmbeddedBrowserPreferredOutputPath(targetDirectory, defaultFileName)
    }

    const targetWindow = browserWindowForTab(tabId)
    if (!targetWindow || targetWindow.isDestroyed()) return null
    const saveDialogOptions = {
      defaultPath: path.join(app.getPath('downloads'), defaultFileName),
      filters: payload.filters,
      showsTagField: false,
    }
    const saveResult = await dialog.showSaveDialog(targetWindow, saveDialogOptions)
    if (saveResult.canceled || !saveResult.filePath) {
      return null
    }
    return saveResult.filePath
  }

  async function publishEmbeddedBrowserExtractedResource(
    tabId: string,
    resource: EmbeddedBrowserExtractedResourceFile,
    targetPath: string,
    purpose: string,
    requestId?: string,
  ) {
    return runRegisteredEmbeddedBrowserTransfer(tabId, async (signal, taskId) => {
      const published = await publishStagedOutput({
        fileName: path.basename(targetPath),
        mimeType: resource.mimeType,
        ownerTaskId: taskId,
        purpose,
        store: getEmbeddedBrowserStagedOutputLeaseStore(),
        targetPath,
        write: async (stagedPath) => {
          if (signal.aborted) {
            throw createEmbeddedBrowserAbortError()
          }
          await saveEmbeddedBrowserExtractedResourceFile(resource, stagedPath, { signal })
          if (signal.aborted) {
            throw createEmbeddedBrowserAbortError()
          }
        },
      })
      return published.outputPath
    }, undefined, requestId)
  }

  function deriveEmbeddedBrowserDirectFileName(url: string, fallbackName: string) {
    try {
      const fileName = decodeURIComponent(path.basename(new URL(url).pathname)).trim()
      if (fileName) {
        return sanitizeEmbeddedBrowserOutputFileName(fileName)
      }
    } catch {
      // Fall through to fallback.
    }
    return sanitizeEmbeddedBrowserOutputFileName(fallbackName)
  }

  async function downloadEmbeddedBrowserDirectFile(
    tabId: string,
    payload: EmbeddedBrowserDirectFileDownloadPayload,
  ): Promise<EmbeddedBrowserDirectFileDownloadResponse> {
    const resourceUrl = String(payload.url || '').trim()
    if (!/^https?:\/\//i.test(resourceUrl)) {
      return {
        error: '缺少可下载的字幕或文件链接',
        ok: false,
      }
    }

    try {
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName: deriveEmbeddedBrowserDirectFileName(resourceUrl, String(payload.suggestedFileName || '').trim() || 'resource.txt'),
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }
      return await runRegisteredEmbeddedBrowserTransfer(tabId, async (signal, taskId) => {
        const result = await publishStagedOutput({
          fileName: path.basename(outputPath),
          ownerTaskId: taskId,
          purpose: 'direct-file-download',
          store: getEmbeddedBrowserStagedOutputLeaseStore(),
          targetPath: outputPath,
          write: async (stagedPath) => {
            const response = await fetch(resourceUrl, {
              headers: payload.headers,
              signal,
            })
            await embeddedBrowserStreamingTransfer.writeResponse(response, stagedPath, { signal })
          },
        })
        return {
          ok: true,
          outputPath: result.outputPath,
        }
      })
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    }
  }

  async function saveCapturedResourceToDestination(tabId: string, payload: EmbeddedBrowserCapturedResourceDownloadPayload) {
    const save = payload.captureSave
    if (!save) return downloadEmbeddedBrowserCapturedResource(tabId, payload)
    const snapshot = captureRuntime?.getSnapshot(tabId)
    const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === payload.resourceId)
    const validId = /^([a-z]+)-save-[a-f0-9-]{36}$/.exec(save.downloadId)
    if (!resource || !validId || validId[1] !== (save.kind === 'hls' ? 'hls' : 'capture')
        || !['file', 'page', 'hls'].includes(save.kind) || !['local', 'library'].includes(save.destination)) {
      return { ok: false, error: 'HLS_CAPTURE_EXPIRED' }
    }
    const fileName = sanitizeEmbeddedBrowserOutputFileName(payload.suggestedFileName || resource.name || 'download')
    const local = save.destination === 'local'
    let output: CaptureSaveOutput
    try {
      output = await captureSaveOutputs.reserve({
        downloadId: save.downloadId, tabId, url: resource.url, fileName,
        mimeType: save.kind === 'hls' ? 'video/mp4' : resource.mimeType,
      }, local ? payload.outputDirectoryPath || '' : undefined)
    } catch (error) {
      return isEmbeddedBrowserAbortError(error) ? { ok: false, cancelled: true } : {
        ok: false, error: error instanceof Error ? error.message : String(error),
      }
    }
    let retainForRetry = false
    try {
      if (save.kind === 'hls') {
        const result = await runQuickHlsSave(tabId, save.downloadId, () => saveCapturedHlsResource(tabId, {
          resourceId: payload.resourceId, requestId: save.downloadId, suggestedFileName: fileName,
          audioRenditionUrl: save.audioRenditionUrl, variantUrl: save.variantUrl,
        }, output, save.hlsMode))
        retainForRetry = Boolean(result.failedFragments?.length && !output.signal.aborted)
        if (!result.ok && !retainForRetry) {
          await output.cleanupUnpublished()
          output.failed(result.error, result.cancelled)
        }
        return result
      }
      const result = save.kind === 'page'
        ? await saveEmbeddedBrowserCapturedResourceForRenderer(tabId, payload, undefined, output)
        : await downloadEmbeddedBrowserCapturedResource(tabId, payload, output)
      if ('streamed' in result && result.streamed) return { ok: true }
      if (result.ok && save.kind !== 'page') return { ...result, outputPath: await output.deliver() }
      if (!result.ok) {
        await output.cleanupUnpublished()
        output.failed(result.error, result.cancelled)
      }
      return result
    } catch (error) {
      await output.cleanupUnpublished()
      const cancelled = isEmbeddedBrowserAbortError(error)
      const message = error instanceof Error ? error.message : String(error)
      output.failed(message, cancelled)
      return { ok: false, error: message, cancelled }
    } finally {
      if (retainForRetry) output.suspend()
      else output.release()
      if (!retainForRetry && !output.handoffPublished) downloadOwners.delete(save.downloadId)
    }
  }

  async function downloadEmbeddedBrowserCapturedResource(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceDownloadPayload,
    output?: CaptureSaveOutput,
  ): Promise<EmbeddedBrowserDirectFileDownloadResponse & { streamed?: boolean }> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim()
    const runtime = captureRuntime
    if (!normalizedTabId || !resourceId || !runtime) {
      return { error: '缺少可下载的捕捉资源', ok: false }
    }
    try {
      return await runRegisteredEmbeddedBrowserTransfer(normalizedTabId, async (taskSignal, taskId) => {
        const signal = output ? AbortSignal.any([taskSignal, output.signal]) : taskSignal
        signal.throwIfAborted()
        const direct = output?.internal && payload.allowStream === true && payload.captureSave?.kind === 'file'
        const request = {
          manualFileSave: output !== undefined && payload.captureSave?.kind === 'file',
          cache: direct ? 'no-store' as const : undefined,
          purpose: 'resource-download' as const,
          resourceId,
          signal,
          tabId: normalizedTabId,
        }
        const accessResult = await runtime.access.fetch(request)
        const outputPath = output?.path ?? await resolveEmbeddedBrowserOutputPath(tabId, {
          defaultFileName: String(payload.suggestedFileName || '').trim()
            || deriveEmbeddedBrowserDirectFileName(accessResult.resource.url, 'resource'),
          outputDirectoryPath: payload.outputDirectoryPath,
          useSystemSaveDialog: payload.useSystemSaveDialog,
        })
        if (!outputPath) {
          await accessResult.response.body?.cancel().catch(() => undefined)
          return { cancelled: true, ok: false }
        }
        const stage = async (response: Response, expectedBytes?: number) => {
          const result = await publishStagedOutput({
            fileName: path.basename(outputPath),
            mimeType: accessResult.resource.mimeType,
            ownerTaskId: taskId,
            purpose: 'captured-resource-download',
            store: getEmbeddedBrowserStagedOutputLeaseStore(),
            targetPath: outputPath,
            write: async (stagedPath) => {
              const { bytesReceived } = await embeddedBrowserStreamingTransfer.writeResponse(
                response,
                stagedPath,
                { signal, onProgress: output?.progress },
              )
              signal.throwIfAborted()
              if (!bytesReceived || (expectedBytes !== undefined && bytesReceived !== expectedBytes)) {
                throw new Error('NETWORK_TRACK_INCOMPLETE')
              }
            },
          })
          return { ok: true, outputPath: result.outputPath }
        }
        return deliverCapturedFile<EmbeddedBrowserDirectFileDownloadResponse & { streamed?: boolean }>(
          accessResult, signal,
          (resumeOffset, signal) => runtime.access.fetch({ ...request, signal, resumeOffset }),
          {
            stage,
            stream: !direct || !output ? undefined : async (body, size) => {
              await captureUploads.run({
                id: output.requestId, size, body, type: accessResult.resource.mimeType, signal,
                ready: () => output.streamReady(size),
                progress: received => output.progress(received, size),
              })
              return { ok: true, streamed: true }
            },
          },
        )
      }, undefined, output?.requestId)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    }
  }

  async function mergeEmbeddedBrowserCapturedMseResources(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceMergePayload,
    libraryTarget?: BufferedLibraryTarget,
  ): Promise<EmbeddedBrowserCapturedResourceMergeResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const runtime = captureRuntime
    const snapshot = runtime?.getSnapshot(normalizedTabId)
    const tracks = snapshot?.status === 'active' ? snapshot.resources : []
    const unordered = payload.networkTrackIds
    if (unordered !== undefined && (!Array.isArray(unordered) || unordered.length !== 2
      || payload.videoResourceId !== undefined || payload.audioResourceId !== undefined)) {
      return { error: 'M4S_TRACKS_UNMATCHED', ok: false }
    }
    const [firstId, secondId] = unordered ?? [payload.videoResourceId, payload.audioResourceId].map(value => {
      const id = String(value || '').trim()
      return runtime?.resolvePageResourceId(normalizedTabId, id) || id
    })
    const first = tracks.find(track => track.id === firstId && track.kind === 'media')
    const second = tracks.find(track => track.id === secondId && track.kind === 'media')
    if (!runtime || !first || !second || first.id === second.id) {
      return { error: unordered ? 'M4S_TRACKS_UNMATCHED' : '缺少要合并的音频或视频资源', ok: false }
    }
    const m4sPair = isNetworkM4sPair([first, second])
    const orderedRoles = getCapturedTrackRole(first) === 'video' && getCapturedTrackRole(second) === 'audio'
    const networkPair = m4sPair || (orderedRoles && first.source === 'network' && second.source === 'network'
      && /^https?:\/\//i.test(first.url) && /^https?:\/\//i.test(second.url))
    const bufferedPair = orderedRoles && first.resourceType === 'mse-stream' && second.resourceType === 'mse-stream'
      && Boolean(first.mseGroupId) && first.mseGroupId === second.mseGroupId
    if (unordered ? !m4sPair : !networkPair && !bufferedPair) {
      return { error: unordered ? 'M4S_TRACKS_UNMATCHED' : '缺少要合并的音频或视频资源', ok: false }
    }
    const writeFailure = first.mseWriteFailure ?? second.mseWriteFailure
    if (writeFailure) return { ok: false, error: writeFailure.code }
    const savedTracks: EmbeddedBrowserExtractedResourceFile[] = []
    try {
      const suggestedName = String(payload.suggestedFileName || '').trim()
      const captureName = bufferedPair && !suggestedName ? (await handleGetCatchToolkitState(normalizedTabId))?.currentFileName : ''
      const defaultFileName = suggestedName || deriveEmbeddedBrowserMergedFileName(
          captureName || first.name || deriveEmbeddedBrowserDirectFileName(first.url, 'video'),
          second.name || deriveEmbeddedBrowserDirectFileName(second.url, 'audio'),
        )
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName,
        filters: [
          { extensions: ['mp4'], name: 'MP4 Video' },
        ],
        outputDirectoryPath: libraryTarget?.directory ?? payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }

      let ffmpegPath: string | undefined
      const published = await runRegisteredEmbeddedBrowserTransfer(
        normalizedTabId,
        async (signal, taskId) => publishStagedOutput({
          fileName: path.basename(outputPath),
          mimeType: 'video/mp4',
          ownerTaskId: taskId,
          purpose: networkPair ? 'network-resource-merge' : 'mse-resource-merge',
          store: getEmbeddedBrowserStagedOutputLeaseStore(),
          targetPath: outputPath,
          write: async (stagedPath) => {
            if (networkPair) {
              const merged = await mergeCapturedNetworkTracks({
                ...(m4sPair ? { networkTrackIds: [first.id, second.id] as const } : { videoId: first.id, audioId: second.id }),
                access: runtime.access, ffmpegPath: payload.ffmpegPath, outputPath: stagedPath,
                signal, store: getEmbeddedBrowserStagedOutputLeaseStore(), tabId: normalizedTabId, taskId,
                transfer: embeddedBrowserStreamingTransfer,
              })
              ffmpegPath = merged.ffmpegPath
              return
            }
            const audioKey = runtime.resolvePageResourceKey(normalizedTabId, second.id)
            const videoKey = runtime.resolvePageResourceKey(normalizedTabId, first.id)
            if (!audioKey || !videoKey) throw new Error('MSE_CAPTURE_EXPIRED')
            const files = await withEmbeddedBrowserView(normalizedTabId, async view => {
              for (const key of [audioKey, videoKey]) {
                const file = await extractEmbeddedBrowserMseResourceFromFrames(normalizedTabId, view, key)
                if (!file) return null
                savedTracks.push(file)
              }
              return savedTracks
            })
            if (!files || files.length !== 2) throw new Error('当前音频或视频资源还没有整理完成，先继续播放几秒再试试')
            const mergeResult = await mergeEmbeddedBrowserResourceTracks({
              audio: files[0], ffmpegPath: payload.ffmpegPath, outputPath: stagedPath, signal, video: files[1],
            })
            ffmpegPath = mergeResult.ffmpegPath
          },
        }),
      )
      if (libraryTarget) libraryTarget.recordTracks(savedTracks)
      else if (savedTracks.length) await withEmbeddedBrowserView(normalizedTabId, view => acknowledgeSavedMseTracks(view, savedTracks)).catch(() => undefined)
      return {
        ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      runtimeLogger.warn('embedded browser resource merge failed', {
        resourceIds: [firstId, secondId],
        error: error instanceof Error ? error.message : String(error),
        tabId: normalizedTabId,
      })
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      await releaseMseSnapshots(savedTracks)
    }
  }

  async function saveEmbeddedBrowserCapturedResourceForRenderer(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceSavePayload,
    libraryTarget?: BufferedLibraryTarget,
    captureOutput?: CaptureSaveOutput,
  ): Promise<EmbeddedBrowserCapturedResourceSaveResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim()
    const resourceKey = captureRuntime?.resolvePageResourceKey(normalizedTabId, resourceId) || ''
    if (!normalizedTabId || !resourceKey) {
      return {
        error: '缺少要保存的捕捉资源',
        ok: false,
      }
    }

    const snapshots: EmbeddedBrowserExtractedResourceFile[] = []
    try {
      const resource = await withEmbeddedBrowserView(
        normalizedTabId,
        async (view) => extractEmbeddedBrowserResourceFromFrames(normalizedTabId, view, resourceKey),
      )
      if (!resource) {
        return {
          error: '当前捕捉资源还没有整理完成，先继续播放几秒再试试',
          ok: false,
        }
      }

      snapshots.push(resource)
      captureOutput?.signal.throwIfAborted()
      const defaultFileName = deriveEmbeddedBrowserExtractedResourceOutputFileName(
        resource.fileName,
        payload.suggestedFileName,
      )
      const targetPath = captureOutput?.path ?? await resolveEmbeddedBrowserOutputPath(normalizedTabId, {
        defaultFileName,
        outputDirectoryPath: libraryTarget?.directory,
      })
      if (!targetPath) return { cancelled: true, ok: false }

      const outputPath = await publishEmbeddedBrowserExtractedResource(
        normalizedTabId,
        resource,
        targetPath,
        'captured-resource-local-save',
        captureOutput?.requestId,
      )
      const destination = captureOutput ? await captureOutput.deliver() : outputPath
      if (libraryTarget) libraryTarget.recordTracks([resource])
      else if (!captureOutput?.internal) await withEmbeddedBrowserView(normalizedTabId, view => acknowledgeSavedMseTracks(view, [resource])).catch(() => undefined)
      return {
        ok: true,
        outputPath: destination,
      }
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      runtimeLogger.warn('embedded browser resource save failed', {
        error: error instanceof Error ? error.message : String(error),
        resourceId,
        tabId: normalizedTabId,
      })
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      await releaseMseSnapshots(snapshots)
    }
  }

  async function stageBufferedLibraryExport(tabId: string, selection: BufferedLibrarySelection): Promise<BufferedLibraryExportResult> {
    const runtime = captureRuntime
    const view = getEmbeddedBrowserView(tabId)
    const snapshot = runtime?.getSnapshot(tabId)
    if (!view || !runtime || snapshot?.status !== 'active' || !selection) return { ok: false, error: 'MSE_CAPTURE_EXPIRED' }
    const ids = selection.audioTrackId === undefined ? [selection.trackId] : [selection.trackId, selection.audioTrackId]
    const idsByKey = new Map<string, string>()
    for (const id of ids) {
      const track = typeof id === 'string' ? runtime.getMseTrack(tabId, id) : null
      const key = track?.resourceKey
      if (!key || track?.id !== id || !key.startsWith('mse-stream:') || idsByKey.has(key)) {
        return { ok: false, error: 'MSE_CAPTURE_EXPIRED' }
      }
      if (track.mseWriteFailure) return { ok: false, error: track.mseWriteFailure.code }
      idsByKey.set(key, id)
    }
    const owner = tabOwners.get(tabId)
    if (!owner) return { ok: false, cancelled: true }
    return bufferedImportJobs.stage(owner, directory => bufferedLibraryExports.stage(view, directory, idsByKey, target => selection.audioTrackId
      ? mergeEmbeddedBrowserCapturedMseResources(tabId, { videoResourceId: selection.trackId, audioResourceId: selection.audioTrackId }, target)
      : saveEmbeddedBrowserCapturedResourceForRenderer(tabId, { resourceId: selection.trackId }, target)))
  }

  async function finishBufferedLibraryExport(tabId: string, receiptId: string, imported: boolean) {
    const view = getEmbeddedBrowserView(tabId)
    if (!view) return
    const tracks = bufferedLibraryExports.settle(view, receiptId, imported, id => captureRuntime?.resolvePageResourceKey(tabId, id) ?? null)
    if (tracks.length) await acknowledgeSavedMseTracks(view, tracks)
  }

  function deriveTranscodedFileName(fileName: string, outputFormat: string) {
    const parsedName = path.parse(String(fileName || '').trim() || 'media')
    const baseName = parsedName.name || parsedName.base || 'media'
    return `${baseName}.${outputFormat}`
  }

  async function processMediaSelection(owner: Electron.WebContents, request: WorkspaceMediaSelectionRequest, acceptedLibrary?: number) {
    const inputs = validateWorkspaceMediaSelection(request)
    const reserved = acceptedLibrary ?? consumeWorkspaceMediaStart(owner, request.startId,
      request.operation === 'extract' ? request.track : request.operation, inputs.map(mediaStartInput))
    for (const file of inputs) {
      if (file.source === 'library') {
        if (!(reserved ? reserved === file.libraryId : ownsWorkspaceLibrary(owner, file.libraryId))) throw new Error('INVALID_MEDIA_OWNER')
      } else {
        const origin = tabOwners.origin(file.tabId)
        if (origin?.sender !== owner || (reserved ? origin.libraryId !== reserved : tabOwners.get(file.tabId) !== owner)) throw new Error('INVALID_MEDIA_OWNER')
      }
    }
    const capture = inputs.find(file => file.source === 'capture')
    const captureOwner = capture && tabOwners.origin(capture.tabId)
    try {
      return await runWorkspaceMediaTask(owner, (signal, taskId) => (
        processWorkspaceMediaSelection(request, {
          signal, taskId, store: getEmbeddedBrowserStagedOutputLeaseStore(), transfer: embeddedBrowserStreamingTransfer,
          resolveOutput: name => path.join(request.outputDirectoryPath || app.getPath('downloads'), sanitizeEmbeddedBrowserOutputFileName(name)),
          getCapture: async ({ tabId, resourceId }) => {
            const runtime = captureRuntime
            const snapshot = runtime?.getSnapshot(tabId)
            const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === resourceId && item.kind === 'media')
            if (!runtime || !resource || !captureOwner || tabOwners.origin(tabId) !== captureOwner) throw new Error('MSE_CAPTURE_EXPIRED')
            if (resource.source === 'network') {
              const track = await runtime.access.fetch({ purpose: 'resource-download', tabId, resourceId, signal })
              return { response: track.response, name: resource.name || deriveEmbeddedBrowserDirectFileName(resource.url, 'media') }
            }
            const key = runtime.resolvePageResourceKey(tabId, resourceId)
            if (!key) throw new Error('MSE_CAPTURE_EXPIRED')
            const file = await withEmbeddedBrowserView(tabId, view => extractEmbeddedBrowserResourceFromFrames(tabId, view, key))
            if (!file || file.resourceKey !== key) {
              if (file) await releaseMseSnapshots([file])
              throw new Error('MSE_CAPTURE_EXPIRED')
            }
            return { name: file.fileName, snapshot: file }
          },
        })
      ), capture?.tabId, reserved)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async function transcodeEmbeddedBrowserCapturedResourceForRenderer(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceTranscodePayload,
    acceptedLibrary?: number,
  ): Promise<EmbeddedBrowserCapturedResourceTranscodeResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim()
    const resourceKey = captureRuntime?.resolvePageResourceKey(normalizedTabId, resourceId) || ''
    const outputFormat = normalizeEmbeddedBrowserResourceTranscodeFormat(payload.outputFormat || 'mp4')
    const owner = acceptedLibrary ? tabOwners.origin(normalizedTabId)?.sender : tabOwners.get(normalizedTabId)
    const snapshot = captureRuntime?.getSnapshot(normalizedTabId)
    const track = snapshot?.status === 'active' ? snapshot.resources.find(item => item.id === resourceId) : undefined
    if (!resourceKey && owner && track?.source === 'network' && track.kind === 'media' && outputFormat && payload.useSystemSaveDialog === false) {
      return processMediaSelection(owner, {
        operation: 'transcode', file: { source: 'capture', tabId: normalizedTabId, resourceId },
        outputFormat, outputDirectoryPath: payload.outputDirectoryPath,
      }, acceptedLibrary)
    }
    if (!normalizedTabId || !resourceKey) {
      return {
        error: '缺少要转格式的媒体资源',
        ok: false,
      }
    }
    if (!outputFormat) {
      return {
        error: '请输入 1-12 位字母或数字格式，例如 mp3、m4a、mp4',
        ok: false,
      }
    }

    const snapshots: EmbeddedBrowserExtractedResourceFile[] = []
    try {
      const resource = await withEmbeddedBrowserView(
        normalizedTabId,
        async (view) => extractEmbeddedBrowserResourceFromFrames(normalizedTabId, view, resourceKey),
      )
      if (!resource) {
        return {
          error: '当前媒体资源还没有整理完成，先继续播放几秒再试试',
          ok: false,
        }
      }

      snapshots.push(resource)
      const defaultFileName = String(payload.suggestedFileName || '').trim()
        || deriveTranscodedFileName(resource.fileName, outputFormat)
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName,
        filters: [
          { extensions: [outputFormat], name: `${outputFormat.toUpperCase()} Media` },
        ],
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }

      let ffmpegPath: string | undefined
      const published = await runRegisteredEmbeddedBrowserTransfer(
        normalizedTabId,
        async (signal, taskId) => publishStagedOutput({
          fileName: path.basename(outputPath),
          mimeType: `${resource.streamType === 'video' ? 'video' : 'audio'}/${outputFormat}`,
          ownerTaskId: taskId,
          purpose: 'captured-resource-transcode',
          store: getEmbeddedBrowserStagedOutputLeaseStore(),
          targetPath: outputPath,
          write: async (stagedPath) => {
            const result = await transcodeEmbeddedBrowserResource({
              ffmpegPath: payload.ffmpegPath,
              outputFormat,
              outputPath: stagedPath,
              resource,
              signal,
            })
            ffmpegPath = result.ffmpegPath
          },
        }),
      )
      return {
        ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      runtimeLogger.warn('embedded browser resource transcode failed', {
        error: error instanceof Error ? error.message : String(error),
        resourceId,
        tabId: normalizedTabId,
      })
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      await releaseMseSnapshots(snapshots)
    }
  }

  async function openHlsPreview(tabId: string, resourceId: string) {
    const snapshot = captureRuntime?.getSnapshot(tabId)
    const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === resourceId)
    if (!resource || resource.kind !== 'manifest' || isServiceWorkerTimingResource(resource)
      || (resource.method && resource.method.toUpperCase() !== 'GET')) throw new Error('HLS_CAPTURE_EXPIRED')
    const pageKey = captureRuntime?.resolvePageResourceKey(tabId, resourceId)
    const hasAuthority = () => pageKey
      ? captureRuntime?.resolvePageResourceKey(tabId, resourceId) === pageKey
      : !!captureRuntime?.access.redeem({ tabId, resourceId, purpose: 'resource-inspection' })
    if (!hasAuthority()) throw new Error('HLS_CAPTURE_EXPIRED')
    const capturedFetch = createEmbeddedBrowserCapturedResourceFetch(tabId, resourceId, true)
    return hlsPreviews.open(tabId, resource.url, async (url, init) => {
      if (url === resource.url && pageKey) {
        const result = await handleReadResource(tabId, resourceId)
        if (!result?.base64 || result.base64.length > 6 * 1024 * 1024) throw new Error('HLS_INVALID_PLAYLIST')
        const response = new Response(Buffer.from(result.base64, 'base64'))
        const baseUrl = /^https?:/i.test(url) ? url : getEmbeddedBrowserView(tabId)?.webContents.getURL()
        if (baseUrl) Object.defineProperty(response, 'url', { value: baseUrl })
        return response
      }
      return capturedFetch(url, init)
    }, hasAuthority)
  }

  async function readCapturedHlsSelection(tabId: string, payload: EmbeddedBrowserHlsDownloadPayload, signal?: AbortSignal) {
    const authority = resolveHlsManifestAuthority(captureRuntime?.access || null, { resourceId: payload.resourceId, tabId })
    if (!authority) throw new Error('HLS_CAPTURE_EXPIRED')
    return resolveHlsMediaSelection({
      audioRenditionUrl: payload.audioRenditionUrl,
      fetch: createEmbeddedBrowserCapturedResourceFetch(tabId, authority.resourceId),
      manifestUrl: authority.manifestUrl,
      segmentQuery: payload.segmentQuery,
      signal,
      variantUrl: payload.variantUrl,
    })
  }

  async function inspectEmbeddedBrowserHlsSelection(tabId: string, payload: EmbeddedBrowserHlsDownloadPayload) {
    try {
      const { video, audio } = await runRegisteredEmbeddedBrowserTransfer(tabId, signal => readCapturedHlsSelection(tabId, payload, signal))
      const tracks = [projectHlsFragmentListTrack('primary', video)]
      if (audio) tracks.push(projectHlsFragmentListTrack('audio', audio))
      return { isLive: video.isLive || Boolean(audio?.isLive), durationSeconds: video.durationSeconds, tracks }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }

  const quickHlsSaves = new Map<string, Promise<EmbeddedBrowserHlsDownloadResponse>>()
  function runQuickHlsSave(tabId: string, requestId: string, run: () => Promise<EmbeddedBrowserHlsDownloadResponse>) {
    const key = JSON.stringify([tabId, requestId])
    const active = quickHlsSaves.get(key)
    if (active) return active
    const task = run().finally(() => quickHlsSaves.delete(key))
    quickHlsSaves.set(key, task)
    return task
  }

  function downloadEmbeddedBrowserHlsResource(tabId: string, payload: EmbeddedBrowserHlsDownloadPayload) {
    if (payload.requestId) return saveCapturedHlsResource(tabId, payload)
    const authority = resolveHlsManifestAuthority(captureRuntime?.access || null, { resourceId: payload.resourceId, tabId })
    if (!authority) {
      return Promise.resolve({ ok: false, error: 'HLS_CAPTURE_EXPIRED' } satisfies EmbeddedBrowserHlsDownloadResponse)
    }
    const destination = [tabId, payload.resourceId, payload.outputDirectoryPath, payload.suggestedFileName,
      payload.variantUrl, payload.audioRenditionUrl, payload.segmentQuery, payload.useSystemSaveDialog]
    const requestId = 'hls-save-' + createHash('sha256').update(JSON.stringify(destination)).digest('hex')
    return runQuickHlsSave(tabId, requestId, async () => {
      if (embeddedBrowserHlsSessionOwner.getRetry(requestId, tabId)) {
        return retryEmbeddedBrowserHlsPlanFailedFragments(tabId, { requestId })
      }
      const previousRevision = embeddedBrowserHlsSessionOwner.listTaskSnapshots({ tabId, requestId })[0]?.revision
      const result = await saveCapturedHlsResource(tabId, { ...payload, requestId })
      // Manifest resolution and tool discovery can fail before any fragment task exists.
      if (!result.ok && !result.cancelled && tabOwners.get(tabId)
          && embeddedBrowserHlsSessionOwner.listTaskSnapshots({ tabId, requestId })[0]?.revision === previousRevision) {
        embeddedBrowserHlsSessionOwner.clearTaskSnapshots({ tabId, requestId })
        emitEmbeddedBrowserHlsTask({
          canRetry: false, displayName: payload.suggestedFileName, error: result.error,
          manifestUrl: authority.manifestUrl, mode: 'local-plan', requestId, stage: 'error', status: 'error', tabId,
        })
      }
      return result
    })
  }

  async function saveCapturedHlsResource(
    tabId: string,
    payload: EmbeddedBrowserHlsDownloadPayload,
    captureOutput?: CaptureSaveOutput,
    hlsMode?: HlsSaveMode,
  ): Promise<EmbeddedBrowserHlsDownloadResponse> {
    try {
      captureOutput?.signal.throwIfAborted()
      const { video, audio } = await runRegisteredEmbeddedBrowserTransfer(tabId,
        signal => readCapturedHlsSelection(tabId, payload, signal), undefined, captureOutput?.requestId)
      captureOutput?.signal.throwIfAborted()
      if (video.isLive || audio?.isLive) return { ok: false, error: 'HLS_LIVE_RECORDING_REQUIRED' }
      if (audio && payload.manualKeyBase64) return { ok: false, error: 'HLS_DUAL_ADVANCED' }
      return handleEmbeddedBrowserHlsPlanDownload(tabId, { ...payload, plan: video }, audio, captureOutput, hlsMode)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async function downloadEmbeddedBrowserHlsTracksResource(
    tabId: string,
    payload: EmbeddedBrowserHlsTrackMergePayload,
  ): Promise<EmbeddedBrowserHlsTrackMergeResponse> {
    const access = captureRuntime?.access || null
    const authorities = resolveHlsTrackAuthorities(access, { ...payload, tabId })
    if (!authorities) return { ok: false, error: '视频或音轨 manifest 未被当前页面捕捉，或捕捉记录已过期' }
    if (payload.sourceResourceId) {
      return downloadEmbeddedBrowserHlsResource(tabId, {
        ...payload,
        audioRenditionUrl: authorities.audio.manifestUrl,
        resourceId: payload.sourceResourceId,
        variantUrl: authorities.video.manifestUrl,
      })
    }
    try {
      const [video, audio] = await runRegisteredEmbeddedBrowserTransfer(tabId, signal => Promise.all([
        resolveHlsCapturedMediaPlan(access, { ...payload, resourceId: authorities.video.resourceId, signal, tabId }),
        resolveHlsCapturedMediaPlan(access, { ...payload, resourceId: authorities.audio.resourceId, signal, tabId }),
      ]))
      if (!video || !audio) return { ok: false, error: '视频或音轨 manifest 捕捉资源已过期' }
      if (video.plan.isLive || audio.plan.isLive) return { ok: false, error: 'HLS_LIVE_RECORDING_REQUIRED' }
      return handleEmbeddedBrowserHlsPlanDownload(tabId, {
        ...payload, resourceId: authorities.video.resourceId, plan: video.plan,
      }, audio.plan)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  type HlsOutputInput = Parameters<typeof defaultHlsTaskExecutor.executePlanToOutput>[0] & {
    audioPlan?: EmbeddedBrowserHlsPlanDownloadPayload['plan']
    fetch: EmbeddedBrowserFragmentFetch
  }
  async function executeHlsOutput(input: HlsOutputInput & { progress: ReturnType<typeof createEmbeddedBrowserHlsPlanTaskEventForwarder> }) {
    try {
      return await writeHlsOutput({ ...input, onEvent: input.progress.accept })
    } finally {
      input.progress.flush()
    }
  }
  async function writeHlsOutput(input: HlsOutputInput) {
    if (!input.audioPlan) return defaultHlsTaskExecutor.executePlanToOutput(input)
    const totalFragments = input.plan.fragmentCount + input.audioPlan.fragmentCount
    const result = await downloadEmbeddedBrowserHlsLocalTracks({
      audio: { fetch: input.fetch, plan: input.audioPlan },
      ffmpegPath: input.ffmpegPath,
      fragmentIndexes: input.fragmentIndexes,
      onlyRequestedFragments: input.onlyRequestedFragments,
      onEvent: input.onEvent,
      onProgress: progress => input.onEvent?.({
        completedFragments: totalFragments, ffmpegSpeedText: progress.speedText, processedSeconds: progress.processedSeconds,
        stage: 'ffmpeg', status: 'running', totalFragments,
      }),
      outputPath: input.outputPath,
      signal: input.signal,
      video: { fetch: input.fetch, plan: input.plan },
      workDirectoryPath: input.workDirectoryPath,
    })
    input.onEvent?.({ completedFragments: totalFragments, outputPath: result.outputPath, stage: 'completed', status: 'success', totalFragments })
    return result
  }

  async function releaseHlsOutputDestination(owner: Electron.WebContents | undefined | null, tabId: string, requestId: string, directory: string) {
    if (path.dirname(directory) === resolveTempImportStagingRoot(app.getPath('temp')) && /^job-/.test(path.basename(directory))) {
      await rmdir(directory).catch(() => undefined)
    }
    if (owner && tabOwners.origin(tabId)?.sender === owner) sendTaskEvent(tabId, 'embedded-browser:hls-retry-released', { requestId, tabId })
  }

  async function handleEmbeddedBrowserHlsPlanDownload(
    tabId: string,
    payload: EmbeddedBrowserHlsPlanDownloadPayload,
    audioPlan?: EmbeddedBrowserHlsPlanDownloadPayload['plan'],
    captureOutput?: CaptureSaveOutput,
    hlsMode?: HlsSaveMode,
  ): Promise<EmbeddedBrowserHlsPlanDownloadResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim() || undefined
    const owner = tabOwners.origin(normalizedTabId)?.sender
    if (payload.requestId) await clearEmbeddedBrowserHlsRetrySessions({ tabId: normalizedTabId, requestId: payload.requestId })
    if (!normalizedTabId || !payload.plan || !Array.isArray(payload.plan.fragments) || payload.plan.fragments.length === 0) {
      return {
        error: '缺少可下载的 HLS 计划',
        ok: false,
      }
    }
    if (
      resourceId
      && /^https?:\/\//i.test(String(payload.plan.manifestUrl || ''))
      && (!captureRuntime || !captureRuntime.access.redeem({
        purpose: 'resource-download',
        resourceId,
        tabId: normalizedTabId,
      }))
    ) {
      return {
        error: 'HLS 捕捉资源已过期或不属于当前页面',
        ok: false,
      }
    }

    const executablePath = await resolveEmbeddedBrowserFfmpegPath(payload.ffmpegPath)
    if (!executablePath) return { ok: false, error: 'HLS_FFMPEG_UNAVAILABLE' }

    let latestFailedFragments: number[] | undefined
    let outputPath: string | null = null
    let retainRetrySession = false
    let workDirectoryPath = ''
    let activeTask: {
      complete: () => void
      signal: AbortSignal
    } | undefined
    const requestId = String(payload.requestId || '').trim() || undefined
    try {
      const defaultFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(payload.plan.manifestUrl, 'hls')
      outputPath = captureOutput?.path ?? await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName,
        filters: [
          { extensions: ['mp4'], name: 'MP4 Video' },
        ],
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }
      captureOutput?.signal.throwIfAborted()
      activeTask = embeddedBrowserHlsSessionOwner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = captureOutput ? AbortSignal.any([activeTask.signal, captureOutput.signal]) : activeTask.signal
      if (captureOutput?.internal && requestId && hlsMode && hlsMode !== 'compatible') {
        const progress = createEmbeddedBrowserHlsPlanTaskEventForwarder({
          audioPlan, plan: payload.plan, displayName: defaultFileName, requestId, tabId: normalizedTabId,
          usingManualKey: Boolean(payload.manualKeyBase64), onFailedFragments: () => undefined,
        })
        const streamed = await tryStreamHlsToLibrary({
          mode: hlsMode, output: captureOutput, uploads: captureStreamUploads,
          audioPlan, plan: payload.plan, fetch: createEmbeddedBrowserCapturedResourceFetch(normalizedTabId, resourceId),
          ffmpegPath: executablePath, manualKeyBase64: payload.manualKeyBase64, onEvent: progress.accept,
          signal: activeSignal,
        }).finally(progress.flush)
        if (streamed) {
          const count = payload.plan.fragmentCount + (audioPlan?.fragmentCount ?? 0)
          emitEmbeddedBrowserHlsTask({
            completedFragments: count, totalFragments: count, durationSeconds: payload.plan.durationSeconds,
            manifestUrl: payload.plan.manifestUrl, mode: 'local-plan', requestId, stage: 'completed',
            status: 'success', tabId: normalizedTabId,
          })
          return { ok: true }
        }
      }
      activeSignal.throwIfAborted()
      workDirectoryPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-download-'))
      let ffmpegPath = ''
      const published = await publishStagedOutput({
        fileName: path.basename(outputPath),
        mimeType: 'video/mp4',
        ownerTaskId: `hls-plan-output-${randomUUID()}`,
        purpose: 'hls-plan-download',
        uniqueName: !captureOutput && savingToDirectory(payload),
        store: getEmbeddedBrowserStagedOutputLeaseStore(),
        targetPath: outputPath,
        write: async (stagedPath) => {
          const result = await executeHlsOutput({
            audioPlan,
            fetch: createEmbeddedBrowserCapturedResourceFetch(normalizedTabId, resourceId),
            ffmpegPath: executablePath,
            manualKeyBase64: payload.manualKeyBase64,
            progress: createEmbeddedBrowserHlsPlanTaskEventForwarder({
              audioPlan,
              displayName: defaultFileName,
              onFailedFragments: failedFragments => {
                latestFailedFragments = failedFragments
              },
              plan: payload.plan,
              requestId,
              tabId: normalizedTabId,
              usingManualKey: Boolean(payload.manualKeyBase64),
            }),
            outputPath: stagedPath,
            plan: payload.plan,
            runFfmpeg: input => downloadEmbeddedBrowserManifestResource({
              ...input,
              kind: 'hls',
            }),
            signal: activeSignal,
            workDirectoryPath,
          })
          activeSignal.throwIfAborted()
          ffmpegPath = result.ffmpegPath
        },
      })
      const destination = captureOutput ? await captureOutput.deliver() : published.outputPath
      emitEmbeddedBrowserHlsTask({
        completedFragments: payload.plan.fragmentCount + (audioPlan?.fragmentCount || 0),
        durationSeconds: payload.plan.durationSeconds, manifestUrl: payload.plan.manifestUrl,
        message: 'HLS 下载完成', mode: 'local-plan', outputPath: destination,
        requestId, stage: 'completed', status: 'success', tabId: normalizedTabId,
        totalFragments: payload.plan.fragmentCount + (audioPlan?.fragmentCount || 0),
      })
      latestFailedFragments = undefined
      return {
        ffmpegPath,
        ok: true,
        outputPath: destination,
      }
    } catch (error) {
      const wasAborted = captureOutput?.signal.aborted || activeTask?.signal.aborted
        || (error instanceof Error && error.name === 'AbortError')
      if (!wasAborted && requestId && workDirectoryPath && outputPath && latestFailedFragments?.length) {
        const directory = path.dirname(outputPath)
        embeddedBrowserHlsSessionOwner.upsertRetry({
          captureOutput,
          uniqueName: !captureOutput && savingToDirectory(payload),
          onDiscard: async () => {
            if (captureOutput) {
              captureOutput.release()
              downloadOwners.delete(requestId)
            }
            await releaseHlsOutputDestination(owner, normalizedTabId, requestId, directory)
          },
          audioPlan,
          failedFragments: latestFailedFragments,
          ffmpegPath: executablePath,
          manualKeyBase64: payload.manualKeyBase64,
          outputPath,
          plan: payload.plan,
          resourceId,
          requestId,
          tabId: normalizedTabId,
          workDirectoryPath,
        })
        retainRetrySession = true
      } else if (requestId) {
        embeddedBrowserHlsSessionOwner.takeRetry(requestId, normalizedTabId)
      }
      emitEmbeddedBrowserHlsTask({
        durationSeconds: payload.plan.durationSeconds,
        canRetry: retainRetrySession,
        failedFragments: latestFailedFragments,
        error: error instanceof Error ? error.message : String(error),
        manifestUrl: payload.plan.manifestUrl,
        message: error instanceof Error ? error.message : String(error),
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
        totalFragments: payload.plan.fragmentCount + (audioPlan?.fragmentCount || 0),
        usingManualKey: Boolean(payload.manualKeyBase64),
      })
      runtimeLogger.warn('embedded browser hls plan download failed', {
        error: error instanceof Error ? error.message : String(error),
        manifestUrl: payload.plan.manifestUrl,
        tabId: normalizedTabId,
      })
      if (wasAborted) {
        return {
          cancelled: true,
          ok: false,
        }
      }
      return {
        failedFragments: retainRetrySession ? latestFailedFragments : undefined,
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      if (workDirectoryPath && !retainRetrySession) {
        await rm(workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      }
      activeTask?.complete()
    }
  }

  async function startEmbeddedBrowserHlsRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingStartPayload,
  ): Promise<EmbeddedBrowserHlsRecordingStartResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestedManifestUrl = String(payload.manifestUrl || '').trim()
    const audioUrl = payload.audioRenditionUrl?.trim()
    const requestedResourceId = String(payload.resourceId || '').trim() || undefined
    const requestId = String(payload.requestId || '').trim() || undefined
    if (!normalizedTabId || !requestId || !/^https?:\/\//i.test(requestedManifestUrl)) {
      return {
        error: '缺少可录制的直播 manifest',
        ok: false,
      }
    }

    const exactResourceId = captureRuntime?.resolveResourceIdByUrl(normalizedTabId, requestedManifestUrl)
    const authorityResourceId = exactResourceId || requestedResourceId
    const authorityGrant = authorityResourceId && captureRuntime
      ? captureRuntime.access.redeem({
          purpose: 'resource-download',
          resourceId: authorityResourceId,
          tabId: normalizedTabId,
        })
      : null
    if (!authorityGrant) {
      return {
        error: 'HLS 直播捕捉资源已过期或不属于当前页面',
        ok: false,
      }
    }
    const manifestUrl = authorityGrant?.resource.url === requestedManifestUrl
      ? authorityGrant.resource.url
      : requestedManifestUrl
    const existingSession = embeddedBrowserHlsSessionOwner.findLiveByTab(normalizedTabId)
    if (existingSession) {
      return {
        error: 'HLS_LIVE_BUSY',
        ok: false,
      }
    }

    const executablePath = await resolveEmbeddedBrowserFfmpegPath(payload.ffmpegPath)
    if (!executablePath) return { ok: false, error: 'HLS_FFMPEG_UNAVAILABLE' }

    const ffprobePath = audioUrl ? (await discoverFfprobe({
      environment: { ...process.env, OMNIFLOW_FFMPEG_PATH: executablePath },
    }))?.path : undefined
    if (audioUrl && !ffprobePath) return { ok: false, error: 'HLS_FFPROBE_UNAVAILABLE' }
    if (audioUrl && !requestedResourceId) return { ok: false, error: 'HLS_INVALID_SELECTION' }

    let ownedSession: EmbeddedBrowserHlsLiveRecordingSession | undefined
    let rootDirectory: string | undefined
    const task = embeddedBrowserHlsSessionOwner.beginActiveTask({ requestId, tabId: normalizedTabId })
    try {
      if (audioUrl && requestedResourceId) {
        const selected = await readCapturedHlsSelection(normalizedTabId, {
          resourceId: requestedResourceId, variantUrl: requestedManifestUrl, audioRenditionUrl: audioUrl,
        }, task.signal)
        if (!selected.video.isLive || !selected.audio?.isLive) throw new Error('HLS_INVALID_SELECTION')
      }
      task.signal.throwIfAborted()
      const suggestedFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(manifestUrl, 'hls')
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName: suggestedFileName,
        filters: [
          { extensions: ['mp4'], name: 'MP4 Video' },
        ],
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }

      emitEmbeddedBrowserHlsTask({
        manifestUrl,
        message: '开始准备直播录制任务',
        mode: 'local-plan',
        requestId,
        stage: 'preparing',
        status: 'running',
        tabId: normalizedTabId,
        usingManualKey: Boolean(payload.manualKeyBase64),
      })

      const parentVariableAccess = captureRuntime?.access || null
      const totals = {
        video: { bytesReceived: 0, completedFragments: 0, totalFragments: 0 },
        audio: { bytesReceived: 0, completedFragments: 0, totalFragments: 0 },
      }
      const trackOptions = (url: string, track: 'video' | 'audio'): HlsLiveTaskOptions => ({
        fetch: createEmbeddedBrowserCapturedResourceFetch(normalizedTabId, authorityResourceId),
        manifestUrl: url,
        manualKeyBase64: payload.manualKeyBase64,
        resolveParentVariableList: requestedResourceId && parentVariableAccess
          ? signal => resolveHlsLiveParentVariableList(parentVariableAccess, {
              selectedManifestUrl: url, signal, sourceResourceId: requestedResourceId, tabId: normalizedTabId,
            })
          : undefined,
        onEvent: event => {
          if (ownedSession?.stopping) return
          const stats = totals[track]
          stats.bytesReceived = event.bytesReceived ?? stats.bytesReceived
          stats.completedFragments = event.completedFragments ?? stats.completedFragments
          stats.totalFragments = event.totalFragments ?? stats.totalFragments
          emitEmbeddedBrowserHlsTask({
            ...event, manifestUrl, requestId, mode: 'local-plan', tabId: normalizedTabId,
            bytesReceived: totals.video.bytesReceived + totals.audio.bytesReceived,
            completedFragments: totals.video.completedFragments + totals.audio.completedFragments,
            totalFragments: totals.video.totalFragments + totals.audio.totalFragments,
            usingManualKey: Boolean(payload.manualKeyBase64),
          })
        },
        segmentQuery: typeof payload.segmentQuery === 'string' ? payload.segmentQuery : undefined,
        suggestedThreadCount: payload.suggestedThreadCount,
      })
      rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-live-'))
      task.signal.throwIfAborted()
      if (embeddedBrowserHlsSessionOwner.findLiveByTab(normalizedTabId)) throw new Error('HLS_LIVE_BUSY')
      const recorder = new HlsLiveCapture(rootDirectory, trackOptions(manifestUrl, 'video'), audioUrl ? trackOptions(audioUrl, 'audio') : undefined)
      const owner = tabOwners.origin(normalizedTabId)?.sender
      ownedSession = {
        uniqueName: savingToDirectory(payload),
        ffmpegPath: executablePath, ffprobePath: ffprobePath || undefined,
        manifestUrl, outputPath, recorder, requestId, tabId: normalizedTabId, workDirectoryPath: rootDirectory,
        onDiscard: () => releaseHlsOutputDestination(owner, normalizedTabId, requestId, path.dirname(outputPath)),
      }
      embeddedBrowserHlsSessionOwner.upsertLive(ownedSession)
      const abort = () => { void recorder.discard() }
      task.signal.addEventListener('abort', abort, { once: true })
      try {
        await recorder.start()
        task.signal.throwIfAborted()
     } finally {
        task.signal.removeEventListener('abort', abort)
      }
      emitEmbeddedBrowserHlsTask({
        manifestUrl,
        message: '直播录制已开始，继续等待你手动停止',
        mode: 'local-plan',
        requestId,
        stage: 'downloading-fragments',
        status: 'running',
        tabId: normalizedTabId,
        usingManualKey: Boolean(payload.manualKeyBase64),
      })
      return {
        ok: true,
        requestId,
      }
    } catch (error) {
      if (ownedSession && embeddedBrowserHlsSessionOwner.getLive(requestId, normalizedTabId) === ownedSession) {
        if (!task.signal.aborted) ownedSession.onDiscard = undefined
        await clearEmbeddedBrowserHlsLiveRecordingSessions({ requestId, tabId: normalizedTabId })
      } else if (rootDirectory) {
        await rm(rootDirectory, { recursive: true, force: true }).catch(() => undefined)
      }
      if (task.signal.aborted) return { ok: false, cancelled: true }
      emitEmbeddedBrowserHlsTask({
        error: error instanceof Error ? error.message : String(error),
        manifestUrl,
        message: error instanceof Error ? error.message : String(error),
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
        usingManualKey: Boolean(payload.manualKeyBase64),
      })
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      task.complete()
    }
  }

  async function stopEmbeddedBrowserHlsRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingStopPayload,
  ): Promise<EmbeddedBrowserHlsRecordingStopResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) {
      return {
        error: '缺少可停止的直播录制任务',
        ok: false,
      }
    }
    const session = embeddedBrowserHlsSessionOwner.getLive(requestId, normalizedTabId)
    if (!session) {
      return {
        error: '直播录制任务不存在或已结束',
        ok: false,
      }
    }

    if (session.stopping) return { ok: false, error: 'HLS_LIVE_BUSY' }
    session.stopping = true
    let activeTask: {
      complete: () => void
      signal: AbortSignal
    } | undefined
    try {
      activeTask = embeddedBrowserHlsSessionOwner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = activeTask.signal
      emitEmbeddedBrowserHlsTask({
        manifestUrl: session.manifestUrl,
        message: '正在停止直播录制并整理本地 playlist',
        mode: 'local-plan',
        requestId,
        stage: 'rewriting-playlist',
        status: 'running',
        tabId: normalizedTabId,
      })
      const completedRecording = await session.recorder.stop(activeSignal)
      session.workDirectoryPath = completedRecording.workDirectoryPath
      emitEmbeddedBrowserHlsTask({
        completedFragments: completedRecording.totalFragments,
        durationSeconds: completedRecording.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: '直播录制已停止，开始交给 ffmpeg',
        mode: 'local-plan',
        requestId,
        stage: 'ffmpeg',
        status: 'running',
        tabId: normalizedTabId,
        totalFragments: completedRecording.totalFragments,
      })

      let ffmpegPath = ''
      const published = await publishStagedOutput({
        fileName: path.basename(session.outputPath),
        mimeType: 'video/mp4',
        ownerTaskId: `hls-live-output-${randomUUID()}`,
        purpose: 'hls-live-recording',
        uniqueName: session.uniqueName,
        store: getEmbeddedBrowserStagedOutputLeaseStore(),
        targetPath: session.outputPath,
        write: async (stagedPath) => {
          const options = {
            durationSeconds: completedRecording.durationSeconds,
            ffmpegPath: session.ffmpegPath,
            onProgress: (progress: { processedSeconds?: number; speedText?: string }) => {
              emitEmbeddedBrowserHlsTask({
                completedFragments: completedRecording.totalFragments,
                durationSeconds: completedRecording.durationSeconds,
                ffmpegSpeedText: progress.speedText,
                manifestUrl: session.manifestUrl,
                mode: 'local-plan',
                processedSeconds: progress.processedSeconds,
                requestId,
                stage: 'ffmpeg',
                status: 'running',
                tabId: normalizedTabId,
                totalFragments: completedRecording.totalFragments,
              })
            },
            outputPath: stagedPath,
            signal: activeSignal,
          }
          let result
          if (completedRecording.audio) {
            const audio = completedRecording.audio
            if (!session.ffprobePath) throw new Error('HLS_FFPROBE_UNAVAILABLE')
            const [videoWindow, audioWindow] = await Promise.allSettled([
              probeHlsLiveTrack(session.ffprobePath, completedRecording.playlistPath, 'v', activeSignal),
              probeHlsLiveTrack(session.ffprobePath, audio.playlistPath, 'a', activeSignal),
            ])
            if (videoWindow.status === 'rejected') throw videoWindow.reason
            if (audioWindow.status === 'rejected') throw audioWindow.reason
            const offsets = alignHlsLiveTracks(completedRecording, audio, videoWindow.value, audioWindow.value)
            result = await downloadEmbeddedBrowserManifestTracks({
              ...options, ...offsets,
              videoManifestUrl: completedRecording.playlistPath, audioManifestUrl: audio.playlistPath,
            })
          } else {
            result = await downloadEmbeddedBrowserManifestResource({ ...options, kind: 'hls', manifestUrl: completedRecording.playlistPath })
          }
          ffmpegPath = result.ffmpegPath
        },
      })
      emitEmbeddedBrowserHlsTask({
        completedFragments: completedRecording.totalFragments,
        durationSeconds: completedRecording.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: '直播录制文件已完成',
        mode: 'local-plan',
        outputPath: published.outputPath,
        requestId,
        stage: 'completed',
        status: 'success',
        tabId: normalizedTabId,
        totalFragments: completedRecording.totalFragments,
      })
      embeddedBrowserHlsSessionOwner.takeLive(requestId, normalizedTabId)
      await rm(completedRecording.workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      return {
        ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      const wasAborted = activeTask?.signal.aborted
        || (error instanceof Error && error.name === 'AbortError')
      emitEmbeddedBrowserHlsTask({
        error: error instanceof Error ? error.message : String(error),
        manifestUrl: session.manifestUrl,
        message: error instanceof Error ? error.message : String(error),
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
      })
      if (wasAborted) {
        return {
          cancelled: true,
          ok: false,
        }
      }
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      session.stopping = false
      activeTask?.complete()
    }
  }

  async function discardEmbeddedBrowserHlsRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingDiscardPayload,
  ): Promise<EmbeddedBrowserHlsRecordingDiscardResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) {
      return {
        error: '缺少可清理的直播录制任务',
        ok: false,
      }
    }

    const session = embeddedBrowserHlsSessionOwner.getLive(requestId, normalizedTabId)
    if (!session) {
      return {
        ok: true,
      }
    }

    await clearEmbeddedBrowserHlsSessions({ requestId, tabId: normalizedTabId })
    return {
      ok: true,
    }
  }

  const activeHlsRetries = new Set<string>()
  async function retryEmbeddedBrowserHlsPlanFailedFragments(
    tabId: string,
    payload: EmbeddedBrowserHlsPlanRetryPayload,
  ): Promise<EmbeddedBrowserHlsPlanRetryResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) {
      return {
        error: '缺少可重试的 HLS 任务',
        ok: false,
      }
    }

    const session = embeddedBrowserHlsSessionOwner.getRetry(requestId, normalizedTabId)
    if (!session) {
      return {
        error: '这条 HLS 失败任务已经过期，请重新执行一次完整下载',
        ok: false,
      }
    }

    const number = payload.fragmentNumber
    const key = JSON.stringify([normalizedTabId, requestId])
    if (activeHlsRetries.has(key) || (number !== undefined && (!Number.isSafeInteger(number) || !session.failedFragments.includes(number)))) {
      return { ok: false, remainingOnly: true, failedFragments: session.failedFragments }
    }
    activeHlsRetries.add(key)
    try {
      return await runHlsFragmentRetry(session, number, number !== undefined || payload.onlyFailedFragments === true)
    } finally {
      activeHlsRetries.delete(key)
    }
  }

  async function runHlsFragmentRetry(
    session: EmbeddedBrowserHlsRetrySession,
    fragmentNumber: number | undefined,
    onlyRequestedFragments: boolean,
  ): Promise<EmbeddedBrowserHlsPlanRetryResponse> {
    const { tabId: normalizedTabId, requestId } = session
    const executablePath = await resolveEmbeddedBrowserFfmpegPath(session.ffmpegPath)
    if (embeddedBrowserHlsSessionOwner.getRetry(requestId, normalizedTabId) !== session) return { ok: false, cancelled: true }
    if (session.captureOutput?.signal.aborted) {
      session.captureOutput.failed(undefined, true)
      return { ok: false, cancelled: true }
    }
    if (!executablePath) {
      const error = 'HLS_FFMPEG_UNAVAILABLE'
      emitEmbeddedBrowserHlsTask({
        canRetry: true, error, failedFragments: session.failedFragments,
        manifestUrl: session.plan.manifestUrl, mode: 'local-plan', requestId, stage: 'error', status: 'error', tabId: normalizedTabId,
      })
      return { ok: false, error, failedFragments: session.failedFragments }
    }

    let latestFailedFragments: number[] | undefined = session.failedFragments
    let retainRetrySession = false
    let activeTask: {
      complete: () => void
      signal: AbortSignal
    } | undefined
    try {
      session.captureOutput?.signal.throwIfAborted()
      session.captureOutput?.resume()
      activeTask = embeddedBrowserHlsSessionOwner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = activeTask.signal
      let ffmpegPath = ''
      const published = await publishStagedOutput({
        fileName: path.basename(session.outputPath),
        mimeType: 'video/mp4',
        ownerTaskId: `hls-plan-retry-output-${randomUUID()}`,
        purpose: 'hls-plan-retry',
        uniqueName: session.uniqueName,
        store: getEmbeddedBrowserStagedOutputLeaseStore(),
        targetPath: session.outputPath,
        write: async (stagedPath) => {
          const result = await executeHlsOutput({
            audioPlan: session.audioPlan,
            fetch: createEmbeddedBrowserCapturedResourceFetch(normalizedTabId, session.resourceId),
            ffmpegPath: executablePath,
            fragmentIndexes: fragmentNumber === undefined ? session.failedFragments.map(value => value - 1) : [fragmentNumber - 1],
            onlyRequestedFragments,
            manualKeyBase64: session.manualKeyBase64,
            progress: createEmbeddedBrowserHlsPlanTaskEventForwarder({
              audioPlan: session.audioPlan,
              displayName: session.captureOutput?.fileName ?? path.basename(session.outputPath),
              onFailedFragments: failedFragments => {
                latestFailedFragments = failedFragments
              },
              previousStates: embeddedBrowserHlsSessionOwner.listTaskSnapshots({ tabId: normalizedTabId, requestId })[0]?.fragmentStates,
              plan: session.plan,
              requestId,
              tabId: normalizedTabId,
              usingManualKey: Boolean(session.manualKeyBase64),
            }),
            outputPath: stagedPath,
            plan: session.plan,
            runFfmpeg: input => downloadEmbeddedBrowserManifestResource({
              ...input,
              kind: 'hls',
            }),
            signal: activeSignal,
            workDirectoryPath: session.workDirectoryPath,
          })
          activeSignal.throwIfAborted()
          ffmpegPath = result.ffmpegPath
        },
      })
      const destination = session.captureOutput ? await session.captureOutput.deliver() : published.outputPath
      emitEmbeddedBrowserHlsTask({
        completedFragments: session.plan.fragmentCount + (session.audioPlan?.fragmentCount || 0),
        durationSeconds: session.plan.durationSeconds, manifestUrl: session.plan.manifestUrl,
        message: 'HLS 下载完成', mode: 'local-plan', outputPath: destination,
        requestId, stage: 'completed', status: 'success', tabId: normalizedTabId,
        totalFragments: session.plan.fragmentCount + (session.audioPlan?.fragmentCount || 0),
      })
      latestFailedFragments = undefined
      embeddedBrowserHlsSessionOwner.takeRetry(requestId, normalizedTabId)
      await rm(session.workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      return {
        ffmpegPath,
        ok: true,
        outputPath: destination,
      }
    } catch (error) {
      const wasAborted = session.captureOutput?.signal.aborted || activeTask?.signal.aborted
        || (error instanceof Error && error.name === 'AbortError')
      if (!wasAborted && latestFailedFragments?.length) {
        embeddedBrowserHlsSessionOwner.upsertRetry({
          ...session,
          failedFragments: latestFailedFragments,
        })
        retainRetrySession = true
      } else {
        embeddedBrowserHlsSessionOwner.takeRetry(requestId, normalizedTabId)
      }
      emitEmbeddedBrowserHlsTask({
        canRetry: retainRetrySession,
        durationSeconds: session.plan.durationSeconds,
        error: error instanceof Error ? error.message : String(error),
        failedFragments: latestFailedFragments,
        manifestUrl: session.plan.manifestUrl,
        message: error instanceof Error ? error.message : String(error),
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
        totalFragments: session.plan.fragmentCount + (session.audioPlan?.fragmentCount || 0),
        usingManualKey: Boolean(session.manualKeyBase64),
      })
      if (!retainRetrySession) {
        session.captureOutput?.failed(error instanceof Error ? error.message : String(error), wasAborted)
        await rm(session.workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      }
      if (wasAborted) {
        return {
          cancelled: true,
          ok: false,
        }
      }
      return {
        failedFragments: retainRetrySession ? latestFailedFragments : undefined,
        remainingOnly: error instanceof HlsPendingFragmentsError || undefined,
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      if (retainRetrySession) session.captureOutput?.suspend()
      else if (session.captureOutput) {
        if (!session.captureOutput.handoffPublished) {
          await session.captureOutput.cleanupUnpublished()
          downloadOwners.delete(requestId)
        }
        session.captureOutput.release()
      }
      activeTask?.complete()
    }
  }

  async function downloadEmbeddedBrowserMpdResource(
    tabId: string,
    payload: EmbeddedBrowserMpdDownloadPayload,
  ): Promise<EmbeddedBrowserMpdDownloadResponse> {
    const resourceId = String(payload.resourceId || '').trim()
    const grant = resourceId && captureRuntime?.access.redeem({ purpose: 'resource-download', resourceId, tabId })
    if (resourceId && !grant) return { ok: false, error: '捕捉资源已过期或不属于当前页面' }
    const manifestUrl = (grant && grant.resource.url) || payload.manifestUrl
    if (!tabId || !manifestUrl) return { ok: false, error: '缺少要下载的 mpd 地址' }
    try {
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName: payload.suggestedFileName || deriveEmbeddedBrowserManifestOutputFileName(manifestUrl, 'mpd'),
        filters: [{ extensions: ['mp4'], name: 'MP4 Video' }],
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) return { cancelled: true, ok: false }
      return await runRegisteredEmbeddedBrowserTransfer(tabId, async (signal, ownerTaskId) => {
        let ffmpegPath = ''
        const result = await publishStagedOutput({
          fileName: path.basename(outputPath), ownerTaskId, purpose: 'mpd-manifest-download',
          store: getEmbeddedBrowserStagedOutputLeaseStore(), targetPath: outputPath,
          write: async stagedPath => {
            const output = await downloadEmbeddedBrowserManifestResource({
              durationSeconds: payload.durationSeconds,
              ffmpegPath: payload.ffmpegPath,
              headers: grant ? Object.fromEntries(grant.headers) : payload.headers,
              kind: 'mpd', manifestUrl, outputPath: stagedPath, signal,
            })
            ffmpegPath = output.ffmpegPath
          },
        })
        return { ffmpegPath, ok: true, outputPath: result.outputPath }
      })
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      runtimeLogger.warn('embedded browser manifest download failed', { kind: 'mpd', tabId, error: String(error) })
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async function startEmbeddedBrowserDashRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserDashRecordingStartPayload,
  ): Promise<EmbeddedBrowserDashRecordingStartResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestedManifestUrl = String(payload.manifestUrl || '').trim()
    const requestedResourceId = String(payload.resourceId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId || !requestedResourceId || !/^https?:\/\//i.test(requestedManifestUrl)) {
      return { error: '缺少可录制的 DASH 直播 manifest', ok: false }
    }

    const exactResourceId = captureRuntime?.resolveResourceIdByUrl(normalizedTabId, requestedManifestUrl)
    const authorityResourceId = exactResourceId || requestedResourceId
    const manifestAuthority = resolveDashManifestAuthority(captureRuntime?.access || null, {
      manifestUrl: requestedManifestUrl,
      resourceId: authorityResourceId,
      tabId: normalizedTabId,
    })
    if (!manifestAuthority) {
      return { error: 'DASH 直播捕捉资源已过期或不属于当前页面', ok: false }
    }
    const manifestUrl = manifestAuthority.manifestUrl
    const manifestHeaders = manifestAuthority.headers
    if (embeddedBrowserDashSessionOwner.findLiveByTab(normalizedTabId)) {
      return { error: '当前 tab 仍有未完成的 DASH 直播录制，请先停止或清理', ok: false }
    }

    let workDirectoryPath = ''
    try {
      const suggestedFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(manifestUrl, 'mpd')
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName: suggestedFileName,
        filters: [{ extensions: ['mp4', 'm4a', 'webm'], name: '媒体文件' }],
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) return { cancelled: true, ok: false }

      workDirectoryPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-dash-live-'))
      const initializedRepresentations = new Set<string>()
      let selectedVideoId = String(payload.selectedVideoRepresentationId || '').trim() || undefined
      let selectedAudioId = String(payload.selectedAudioRepresentationId || '').trim() || undefined
      let trackBytes = 0
      let trackPromise = Promise.resolve()
      const task = new DashLiveTask({
        loadSnapshot: createDashLiveSnapshotLoader({
          fetch: createEmbeddedBrowserCapturedResourceFetch(normalizedTabId, authorityResourceId),
          headers: manifestHeaders,
          manifestUrl,
        }),
        onTerminalError: () => {
          void embeddedBrowserDashSessionOwner.clearLive({ requestId, tabId: normalizedTabId })
        },
        onEvent: (event) => emitEmbeddedBrowserDashTask({
          bytesReceived: trackBytes,
          completedSegments: event.completedSegments,
          durationSeconds: event.durationSeconds,
          error: event.error,
          manifestUrl,
          message: event.message,
          requestId,
          stage: event.stage,
          status: event.status,
          tabId: normalizedTabId,
          totalSegments: event.totalSegments,
        }),
        onNewSegments: async (delta, signal) => {
          const videoRepresentations = delta.plan.representations.filter(item => item.contentType === 'video')
          const audioRepresentations = delta.plan.representations.filter(item => item.contentType === 'audio')
          selectedVideoId = selectedVideoId || videoRepresentations[0]?.id
          selectedAudioId = selectedAudioId || audioRepresentations[0]?.id
          if (!selectedVideoId && !selectedAudioId) throw new Error('当前 DASH MPD 没有可录制的音视频轨道')
          if (selectedVideoId && !videoRepresentations.some(item => item.id === selectedVideoId)) {
            throw new Error(`请求的 DASH video Representation 不存在：${selectedVideoId}`)
          }
          if (selectedAudioId && !audioRepresentations.some(item => item.id === selectedAudioId)) {
            throw new Error(`请求的 DASH audio Representation 不存在：${selectedAudioId}`)
          }
          const selected = delta.representations.filter(item => item.id === selectedVideoId || item.id === selectedAudioId)
          trackPromise = trackPromise.then(async () => {
            for (const representation of selected) {
              const trackPath = path.join(workDirectoryPath, `${representation.contentType}-track.bin`)
              const result = await appendDashRepresentationSegments(representation, trackPath, {
                appendInitialization: !initializedRepresentations.has(representation.id),
                fetch: createEmbeddedBrowserCapturedResourceFetch(normalizedTabId, authorityResourceId),
                headers: manifestHeaders,
                signal,
              })
              initializedRepresentations.add(representation.id)
              trackBytes += result.bytesReceived
            }
          })
          await trackPromise
        },
      })
      const recorder = {
        discard: () => task.discard(),
        getCurrentWorkDirectoryPath: () => workDirectoryPath,
      }
      embeddedBrowserDashSessionOwner.upsertLive({
        audioRepresentationId: selectedAudioId,
        ffmpegPath: payload.ffmpegPath,
        manifestUrl,
        outputPath,
        recorder,
        requestId,
        task,
        tabId: normalizedTabId,
        videoRepresentationId: selectedVideoId,
        workDirectoryPath,
      })
      emitEmbeddedBrowserDashTask({
        manifestUrl,
        message: '开始准备 DASH 直播录制任务',
        requestId,
        stage: 'preparing',
        status: 'running',
        tabId: normalizedTabId,
      })
      await task.start()
      const currentPlan = task.getCurrentPlan()
      if (!currentPlan || (!selectedVideoId && !selectedAudioId)) {
        throw new Error('当前 DASH MPD 没有可录制的音视频轨道')
      }
      if (selectedVideoId && !currentPlan.representations.some(item => item.id === selectedVideoId && item.contentType === 'video' && item.segments.length > 0)) {
        throw new Error(`请求的 DASH video Representation 不存在：${selectedVideoId}`)
      }
      if (selectedAudioId && !currentPlan.representations.some(item => item.id === selectedAudioId && item.contentType === 'audio' && item.segments.length > 0)) {
        throw new Error(`请求的 DASH audio Representation 不存在：${selectedAudioId}`)
      }
      const session = embeddedBrowserDashSessionOwner.getLive(requestId, normalizedTabId)
      if (session) {
        session.audioRepresentationId = selectedAudioId
        session.videoRepresentationId = selectedVideoId
      }
      emitEmbeddedBrowserDashTask({
        bytesReceived: trackBytes,
        manifestUrl,
        message: 'DASH 直播录制已开始，继续等待你手动停止',
        requestId,
        stage: 'downloading',
        status: 'running',
        tabId: normalizedTabId,
      })
      return { ok: true, requestId }
    } catch (error) {
      await embeddedBrowserDashSessionOwner.clear({ requestId, tabId: normalizedTabId })
      if (workDirectoryPath) await rm(workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      const message = error instanceof Error ? error.message : String(error)
      emitEmbeddedBrowserDashTask({
        error: message,
        manifestUrl: requestedManifestUrl,
        message,
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
      })
      return { error: message, ok: false }
    }
  }

  async function stopEmbeddedBrowserDashRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserDashRecordingStopPayload,
  ): Promise<EmbeddedBrowserDashRecordingStopResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    const session = requestId ? embeddedBrowserDashSessionOwner.getLive(requestId, normalizedTabId) : undefined
    if (!normalizedTabId || !requestId || !session) return { error: 'DASH 直播录制任务不存在或已结束', ok: false }

    let activeTask: { complete: () => void; signal: AbortSignal } | undefined
    let stopped: Awaited<ReturnType<DashLiveTask['stop']>> | undefined
    try {
      activeTask = embeddedBrowserDashSessionOwner.beginActiveTask({ requestId, tabId: normalizedTabId })
      emitEmbeddedBrowserDashTask({
        manifestUrl: session.manifestUrl,
        message: '正在停止 DASH 直播录制并整理轨道',
        requestId,
        stage: 'stopped',
        status: 'running',
        tabId: normalizedTabId,
      })
      stopped = await session.task.stop()
      const plan = stopped.plan
      const videoRepresentation = session.videoRepresentationId
        ? plan.representations.find(item => item.id === session.videoRepresentationId)
        : undefined
      const audioRepresentation = session.audioRepresentationId
        ? plan.representations.find(item => item.id === session.audioRepresentationId)
        : undefined
      if (!videoRepresentation && !audioRepresentation) throw new Error('DASH 录制没有生成可合并的轨道')
      emitEmbeddedBrowserDashTask({
        completedSegments: stopped.totalSegments,
        durationSeconds: plan.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: 'DASH 轨道已完成，开始交给 ffmpeg',
        requestId,
        stage: 'merging',
        status: 'running',
        tabId: normalizedTabId,
        totalSegments: stopped.totalSegments,
      })
      const activeSignal = activeTask.signal
      let ffmpegPath: string | undefined
      const published = await publishStagedOutput({
        fileName: path.basename(session.outputPath),
        mimeType: 'video/mp4',
        ownerTaskId: `dash-live-output-${randomUUID()}`,
        purpose: 'mpd-live-recording',
        store: getEmbeddedBrowserStagedOutputLeaseStore(),
        targetPath: session.outputPath,
        write: async (stagedPath) => {
          const result = await mergeDashTaskTracksToOutput({
            audio: audioRepresentation ? { path: path.join(session.workDirectoryPath || '', 'audio-track.bin'), representation: audioRepresentation } : undefined,
            durationSeconds: plan.durationSeconds,
            ffmpegPath: session.ffmpegPath,
            outputPath: stagedPath,
            signal: activeSignal,
            video: videoRepresentation ? { path: path.join(session.workDirectoryPath || '', 'video-track.bin'), representation: videoRepresentation } : undefined,
          })
          ffmpegPath = result.ffmpegPath
        },
      })
      emitEmbeddedBrowserDashTask({
        completedSegments: stopped.totalSegments,
        durationSeconds: plan.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: 'DASH 直播录制文件已完成',
        outputPath: published.outputPath,
        requestId,
        stage: 'completed',
        status: 'success',
        tabId: normalizedTabId,
        totalSegments: stopped.totalSegments,
      })
      embeddedBrowserDashSessionOwner.takeLive(requestId, normalizedTabId)
      await rm(session.workDirectoryPath || '', { force: true, recursive: true }).catch(() => undefined)
      return { ffmpegPath, ok: true, outputPath: published.outputPath }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      emitEmbeddedBrowserDashTask({
        error: message,
        manifestUrl: session.manifestUrl,
        message,
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
      })
      if (!stopped) await embeddedBrowserDashSessionOwner.clear({ requestId, tabId: normalizedTabId })
      if (activeTask?.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return { cancelled: true, ok: false }
      return { error: message, ok: false }
    } finally {
      activeTask?.complete()
    }
  }

  async function discardEmbeddedBrowserDashRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserDashRecordingDiscardPayload,
  ): Promise<EmbeddedBrowserDashRecordingDiscardResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) return { error: '缺少可清理的 DASH 直播录制任务', ok: false }
    await embeddedBrowserDashSessionOwner.clear({ requestId, tabId: normalizedTabId })
    return { ok: true }
  }

  async function downloadEmbeddedBrowserMpdPlanResource(
    tabId: string,
    payload: EmbeddedBrowserMpdPlanDownloadPayload,
  ): Promise<EmbeddedBrowserMpdPlanDownloadResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim() || undefined
    const requestId = String(payload.requestId || '').trim() || undefined
    const plan = payload.plan
    if (!normalizedTabId || !plan || !Array.isArray(plan.representations) || plan.representations.length === 0) {
      return {
        error: '缺少可下载的 MPD 计划',
        ok: false,
      }
    }
    if (
      resourceId
      && /^https?:\/\//i.test(String(plan.manifestUrl || ''))
      && (!captureRuntime || !captureRuntime.access.redeem({
        purpose: 'resource-download',
        resourceId,
        tabId: normalizedTabId,
      }))
    ) {
      return {
        error: 'MPD 捕捉资源已过期或不属于当前页面',
        ok: false,
      }
    }
    const taskPlan = toDashTaskPlan(plan)
    if (taskPlan.hasDrm) {
      return {
        error: '当前 DASH 检测到 DRM，暂不支持下载',
        ok: false,
      }
    }
    if (taskPlan.unsupportedReasons?.length) {
      return {
        error: `当前 DASH 计划暂不可下载：${taskPlan.unsupportedReasons[0]}`,
        ok: false,
      }
    }
    const selectedVideoRepresentation = String(payload.selectedVideoRepresentationId || '').trim()
      ? taskPlan.representations.find((item) => item.contentType === 'video' && item.id === String(payload.selectedVideoRepresentationId || '').trim())
      : undefined
    const selectedAudioRepresentation = String(payload.selectedAudioRepresentationId || '').trim()
      ? taskPlan.representations.find((item) => item.contentType === 'audio' && item.id === String(payload.selectedAudioRepresentationId || '').trim())
      : undefined

    if (!selectedVideoRepresentation && !selectedAudioRepresentation) {
      return {
        error: '至少需要选择一条 MPD 轨道',
        ok: false,
      }
    }

    let completedSegments: number | undefined
    let totalSegments: number | undefined
    let activeTask: {
      complete: () => void
      signal: AbortSignal
    } | undefined
    try {
      const defaultFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(plan.manifestUrl, 'mpd')
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName,
        filters: [
          { extensions: ['mp4', 'm4a', 'webm'], name: '媒体文件' },
        ],
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }

      activeTask = embeddedBrowserDashSessionOwner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = activeTask.signal
      let ffmpegPath: string | undefined
      const published = await publishStagedOutput({
        fileName: path.basename(outputPath),
        mimeType: 'video/mp4',
        ownerTaskId: `dash-plan-output-${randomUUID()}`,
        purpose: 'mpd-plan-download',
        store: getEmbeddedBrowserStagedOutputLeaseStore(),
        targetPath: outputPath,
        uniqueName: savingToDirectory(payload),
        write: async (stagedPath) => {
          const result = await new DashTaskExecutor({
            fetch: createEmbeddedBrowserCapturedResourceFetch(normalizedTabId, resourceId),
            onEvent: event => {
              completedSegments = event.completedFragments ?? completedSegments
              totalSegments = event.totalFragments ?? totalSegments
              if (requestId && event.status === 'running') emitEmbeddedBrowserDashTask({
                completedSegments: event.completedFragments,
                totalSegments: event.totalFragments,
                manifestUrl: plan.manifestUrl,
                message: event.message,
                requestId,
                stage: event.stage,
                status: event.status,
                tabId: normalizedTabId,
              })
            },
            mergeTracks: input => mergeDashTaskTracksToOutput({
              ...input,
              durationSeconds: taskPlan.durationSeconds,
              ffmpegPath: payload.ffmpegPath,
            }),
            outputPath: stagedPath,
            plan: taskPlan,
            selectedAudioRepresentation,
            selectedVideoRepresentation,
            signal: activeSignal,
          }).run()
          ffmpegPath = result.ffmpegPath
        },
      })
      if (requestId) emitEmbeddedBrowserDashTask({
        completedSegments, totalSegments, manifestUrl: plan.manifestUrl, message: 'DASH 输出已完成', requestId,
        stage: 'completed', status: 'success', tabId: normalizedTabId,
      })
      return {
        ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      runtimeLogger.warn('embedded browser mpd plan download failed', {
        error: error instanceof Error ? error.message : String(error),
        manifestUrl: plan.manifestUrl,
        requestId,
        tabId: normalizedTabId,
      })
      const message = error instanceof Error ? error.message : String(error)
      if (activeTask?.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        if (requestId) emitEmbeddedBrowserDashTask({
          completedSegments, totalSegments, manifestUrl: plan.manifestUrl, message: 'DASH 下载已取消', requestId,
          stage: 'stopped', status: 'success', tabId: normalizedTabId,
        })
        return {
          cancelled: true,
          ok: false,
        }
      }
      if (requestId) emitEmbeddedBrowserDashTask({
        completedSegments, totalSegments, error: message, manifestUrl: plan.manifestUrl, message, requestId,
        stage: 'error', status: 'error', tabId: normalizedTabId,
      })
      return {
        error: message,
        ok: false,
      }
    } finally {
      activeTask?.complete()
    }
  }

  function openPageTab(sourceTabId: string, view: WebContentsView, url: string, background: boolean, openerSite?: string) {
    const owner = tabOwners.get(sourceTabId)
    const tabId = `browser-tab:${randomUUID()}`
    if (!owner || !tabOwners.claim(owner, tabId)) return false
    try {
      if (createEmbeddedBrowserView(tabId, view, openerSite) === view && sendTabEvent(tabId, BROWSER_PAGE_TAB, {
        type: 'open', tabId, sourceTabId, url, background,
      } satisfies BrowserPageTabEvent)) {
        // Only script-initiated closes leave this exact view registered. A reset
        // or a workspace close has already removed it before destroying the guest.
        view.webContents.once('destroyed', () => {
          if (embeddedBrowserViews.get(tabId) !== view) return
          sendTabEvent(tabId, BROWSER_PAGE_TAB, { type: 'close', tabId } satisfies BrowserPageTabEvent)
          void closeEmbeddedBrowserTab(tabId)
        })
        return true
      }
    } catch {
      runtimeLogger.warn('embedded browser page tab registration failed', { tabId, sourceTabId })
    }
    // Leave native disposal to createWindow after it returns the rejected guest.
    embeddedBrowserViews.delete(tabId)
    void closeEmbeddedBrowserTab(tabId)
    return false
  }

  function createEmbeddedBrowserView(tabId: string, adoptedView?: WebContentsView, openerSite?: string): WebContentsView | null {
    const owner = tabOwners.get(tabId)
    if (!owner || owner.isDestroyed()) return null
    const recorder = historyRecorders.get(tabId) ?? history.createRecorder(owner)
    historyRecorders.set(tabId, recorder)
    const getPopupParent = () => browserWindowForTab(tabId)
    const initiatingSites = new WeakMap<Electron.WebContents, () => string>()
    const googleSignIn = { getLocale: () => options.getLocale?.(owner), openInChrome: openEmbeddedBrowserSiteInChrome }
    const view = createEmbeddedBrowserManagedView({
      adoptedView,
      pageTabs: {
        preload: options.credentialPreloadPath,
        canOpen: () => viewHosts.activeTab(viewHosts.host(tabId) ?? null) === tabId,
        open: (child, url, background) => openPageTab(tabId, child, url, background, initiatingSites.get(view.webContents)?.()),
      },
      getPopupParent,
      history: {
        start: () => historyRecorders.get(tabId)?.start(),
        commit: (...args) => historyRecorders.get(tabId)?.commit(...args),
        title: (...args) => historyRecorders.get(tabId)?.title(...args),
        favicon: (...args) => historyRecorders.get(tabId)?.favicon(...args),
      },
      historyMappedUrl: () => embeddedBrowserPendingOpenFiles.get(tabId)?.pageUrl,
      onOpenHistory: () => {
        const host = viewHosts.host(tabId)
        return Boolean(host && viewHosts.activeTab(host) === tabId && sendTabEvent(tabId, 'embedded-browser:history:open', tabId))
      },
      onPopupCreated: (popup, source) => {
        const popups = tabPopups.get(tabId) ?? new Set<BrowserWindow>()
        tabPopups.set(tabId, popups)
        popups.add(popup)
        popup.once('closed', () => {
          popups.delete(popup)
          if (!popups.size && tabPopups.get(tabId) === popups) tabPopups.delete(tabId)
        })
        const getSite = bindGoogleSignInRefusal(popup.webContents, {
          ...googleSignIn, siteUrl: initiatingSites.get(source)?.() ?? source.getURL(), getParent: () => popup,
        })
        initiatingSites.set(popup.webContents, getSite)
      },
      bindCurrentProbeFrame: (frameTabId, frameView, frame) => {
        if (suspendingProbeViews.has(frameView)) return
        const doc = captureRuntime?.bindProbeDocument(frameTabId)
        if (doc) void frame.executeJavaScript(doc.script, true).catch(() => undefined)
      },
      createIfMissingProbe: tryInstallEmbeddedBrowserResourceProbe,
      currentUrls: embeddedBrowserLastCommittedUrls,
      debugEnabled: options.debugEnabled,
      emitTabState: emitEmbeddedBrowserTabState,
      getOwner: () => tabOwners.get(tabId) ?? null,
      iconSourceUrls: embeddedBrowserIconSourceUrls,
      iconUrls: embeddedBrowserIconUrls,
      credentialPreloadPath: options.credentialPreloadPath,
      onDocumentNavigated: (navigatedTabId) => {
        hlsPreviews.release(navigatedTabId)
        mediaPreviews.close(navigatedTabId)
        const navigatedView = getEmbeddedBrowserView(navigatedTabId)
        if (navigatedView) setLastEmbeddedBrowserDownload(navigatedView.webContents)
        cancelEmbeddedBrowserLibraryFileDropRequests(navigatedTabId)
        cleanupEmbeddedBrowserDroppedFilesForTab(navigatedTabId)
        void enqueueEmbeddedBrowserMseControl(navigatedTabId, async () => {
          await clearEmbeddedBrowserMseSpoolFiles({ tabId: navigatedTabId })
        })
        void embeddedBrowserHlsHostLifecycle.onDocumentNavigated(navigatedTabId)
        void embeddedBrowserDashHostLifecycle.onDocumentNavigated(navigatedTabId)
      },
      onLibraryFileDropPayload: (dropTabId, payload) => {
        void handleLibraryFileDropPayload(dropTabId, payload)
      },
      onPageDragPayload: (pageDragTabId, payload) => {
        const sourceUrl = typeof payload.sourceUrl === 'string' ? payload.sourceUrl : ''
        const resourceId = captureRuntime?.resolveResourceIdByUrl(pageDragTabId, sourceUrl)
        recordEmbeddedBrowserPageDragSource(
          pageDragTabId,
          resourceId ? { ...payload, resourceId } : payload,
        )
      },
      onViewDestroyed: (destroyedTabId) => {
        forgetBufferedPlayer(view)
        hlsPreviews.release(destroyedTabId)
        mediaPreviews.close(destroyedTabId)
        cancelEmbeddedBrowserLibraryFileDropRequests(destroyedTabId)
        cleanupEmbeddedBrowserDroppedFilesForTab(destroyedTabId)
        void defaultProcessingTaskRegistry.cancel({ tabId: destroyedTabId })
        void enqueueEmbeddedBrowserMseControl(destroyedTabId, async () => {
          await clearEmbeddedBrowserMseSpoolFiles({ tabId: destroyedTabId })
        })
        void embeddedBrowserHlsHostLifecycle.onViewDestroyed(destroyedTabId)
        void embeddedBrowserDashHostLifecycle.onViewDestroyed(destroyedTabId)
      },
      onViewRenderProcessGone: (crashedTabId) => {
        hlsPreviews.release(crashedTabId)
        mediaPreviews.close(crashedTabId)
        void defaultProcessingTaskRegistry.cancel({ tabId: crashedTabId })
        void enqueueEmbeddedBrowserMseControl(crashedTabId, async () => {
          await clearEmbeddedBrowserMseSpoolFiles({ tabId: crashedTabId })
        })
        void embeddedBrowserHlsHostLifecycle.onViewRenderProcessGone(crashedTabId)
        void embeddedBrowserDashHostLifecycle.onViewRenderProcessGone(crashedTabId)
      },
      tabId,
      tryDispatchPendingOpenFile: async (targetTabId, view) => tryDispatchPendingEmbeddedBrowserOpenFile({
        attachedOpenFiles: embeddedBrowserAttachedOpenFiles,
        currentUrls: embeddedBrowserLastCommittedUrls,
        pendingOpenFiles: embeddedBrowserPendingOpenFiles,
        tabId: targetTabId,
        view,
      }),
      views: embeddedBrowserViews,
    })
    initiatingSites.set(view.webContents, bindGoogleSignInRefusal(view.webContents, {
      ...googleSignIn,
      openerSite,
      getParent: () => {
        const host = getPopupParent()
        return host && viewHosts.activeTab(host) === tabId ? host : null
      },
    }))
    bindEmbeddedBrowserCredentialPage(view.webContents, tabId,
      () => Boolean(tabOwners.get(tabId) && view.webContents && !view.webContents.isDestroyed() && embeddedBrowserViews.get(tabId) === view),
      emitCredentialCaptured, emitCredentialAutoFilled)
    const binding = captureRuntime?.registerView({
      pageUrl: embeddedBrowserLastCommittedUrls.get(tabId) || view.webContents.getURL(),
      tabId,
      webContents: view.webContents,
    })
    if (!binding) {
      embeddedBrowserViews.delete(tabId)
      if (!adoptedView && !view.webContents.isDestroyed()) {
        view.webContents.close({ waitForBeforeUnload: false })
      }
      runtimeLogger.error('embedded browser capture owner registration failed', { tabId })
      return null
    }
    const origin = tabOwners.origin(tabId)
    if (origin) {
      browserMedia.bind(tabId, origin.libraryId, owner, view.webContents, () => (
        embeddedBrowserViews.get(tabId) === view && tabOwners.origin(tabId) === origin
      ))
    }
    if (origin && !siteSecurity.has(view.webContents)) {
      siteSecurity.set(view.webContents, bindBrowserSiteSecurity(view.webContents, () => {
        if (historyRecorders.get(tabId)?.hasSession()) sendTabEvent(tabId, 'embedded-browser:site-security:changed', tabId)
      }, certificates, origin, () => tabOwners.origin(tabId) === origin && !!history.accountScope(owner)))
    }
    playerAttributionModes.set(view, bindPlayerAttribution(view.webContents, () => captureRuntime?.bindPlayerDocument(view.webContents.id) ?? null))
    serviceWorkerTimingModes.set(view, bindServiceWorkerTiming(
      view.webContents,
      () => captureRuntime?.bindServiceWorkerTimingDocument(view.webContents.id) ?? null,
    ))
    memorySaver.track(tabId, owner, view.webContents)
    return view
  }

  function activateEmbeddedBrowserTab(
    targetWindow: BrowserWindow | null,
    tabId: string | null,
    activateOptions: { createIfMissing?: boolean } = {},
  ) {
    if (!targetWindow || targetWindow.isDestroyed()) {
      return null
    }
    if (!tabId) {
      viewHosts.deactivate(targetWindow)
      return null
    }
    const owner = tabOwners.get(tabId)
    if (!owner) return null
    if (historyRecorders.has(tabId) && !historyRecorders.get(tabId)?.hasSession()) {
      historyRecorders.set(tabId, history.createRecorder(owner))
    }
    // Explicit navigation supersedes an old document. Ordinary tab selection wakes it.
    const resume = memorySaver.resumeState(tabId, owner)
    const deferredUrl = resume && 'navigateTo' in resume && !activateOptions.createIfMissing ? resume.navigateTo : undefined
    const retainedView = getEmbeddedBrowserView(tabId)
    const nextView = retainedView
      ?? (resume || activateOptions.createIfMissing ? createEmbeddedBrowserView(tabId) : null)
    if (resume && nextView) {
      memorySaver.clearResumeState(tabId)
      if (!activateOptions.createIfMissing && !('navigateTo' in resume)) {
        restoreIdlePage(nextView.webContents, resume)
      } else if (!retainedView) {
        // A beforeunload veto retains the document and its metadata until the new navigation commits.
        embeddedBrowserLastCommittedUrls.delete(tabId)
        embeddedBrowserIconUrls.delete(tabId)
        embeddedBrowserIconSourceUrls.delete(tabId)
      }
    }
    if (nextView && viewsAwaitingFirstNavigation.has(nextView)) {
      if (!activateOptions.createIfMissing && !deferredUrl) {
        viewHosts.show(targetWindow, tabId, null)
        return null
      }
      viewsAwaitingFirstNavigation.delete(nextView)
    }
    viewHosts.show(targetWindow, tabId, nextView)
    if (nextView && deferredUrl) {
      // The original IPC already returned while close was pending. Load errors still reach the tab via state events.
      void navigateEmbeddedBrowserView(tabId, nextView, deferredUrl, 'navigate-exception').catch(() => undefined)
    }
    for (const popup of tabPopups.get(tabId) ?? []) {
      if (parkedPopups.delete(popup) && !popup.isDestroyed()) popup.showInactive()
    }
    return nextView
  }

  async function loadEmbeddedBrowserUrl(
    targetWindow: BrowserWindow | null,
    tabId: string,
    url: string,
    errorDetails: 'open-exception' | 'navigate-exception',
    activateOnly = false,
  ) {
    if (!targetWindow || targetWindow.isDestroyed()) {
      return
    }
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = activateEmbeddedBrowserTab(targetWindow, normalizedTabId, { createIfMissing: true })
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    const normalizedUrl = String(url || '').trim()
    if (!normalizedUrl) {
      emitEmbeddedBrowserTabState(normalizedTabId, view, {
        isLoading: false,
        state: 'ready',
        url: embeddedBrowserLastCommittedUrls.get(normalizedTabId) || undefined,
      })
      return
    }
    const currentUrl = embeddedBrowserLastCommittedUrls.get(normalizedTabId) || view.webContents.getURL()
    if (activateOnly) {
      let matchesDownload = matchesLastEmbeddedBrowserDownload(view.webContents, normalizedUrl)
      if (!matchesDownload && (!currentUrl || currentUrl === 'about:blank')) {
        const version = embeddedBrowserOpenFileRequestVersions.get(normalizedTabId)
        matchesDownload = await getEmbeddedBrowserDownloadHandoffStore().matchesNavigation(normalizedTabId, normalizedUrl)
          .catch(() => false)
        if (embeddedBrowserViews.get(normalizedTabId) !== view || view.webContents.isDestroyed()
          || embeddedBrowserOpenFileRequestVersions.get(normalizedTabId) !== version) return
        if (matchesDownload) setLastEmbeddedBrowserDownload(view.webContents, [normalizedUrl])
      }
      if (matchesDownload) {
        emitEmbeddedBrowserTabState(normalizedTabId, view, {
          details: 'download-handoff', isLoading: false, state: 'ready', url: normalizedUrl,
        })
        return
      }
    }
    if (activateOnly && currentUrl === normalizedUrl) {
      emitEmbeddedBrowserTabState(normalizedTabId, view, {
        isLoading: view.webContents.isLoading(),
        state: 'ready',
        url: currentUrl || undefined,
      })
      return
    }
    if (!activateOnly && memorySaver.deferNavigation(normalizedTabId, view.webContents, normalizedUrl)) return
    await navigateEmbeddedBrowserView(normalizedTabId, view, normalizedUrl, errorDetails)
  }

  async function navigateEmbeddedBrowserView(
    normalizedTabId: string,
    view: WebContentsView,
    normalizedUrl: string,
    errorDetails: 'open-exception' | 'navigate-exception',
  ) {
    setLastEmbeddedBrowserDownload(view.webContents)
    emitEmbeddedBrowserTabState(normalizedTabId, view, {
      details: 'load-url',
      state: 'loading',
      url: normalizedUrl,
    })
    try {
      await view.webContents.loadURL(normalizedUrl)
    } catch (error) {
      // Electron includes the entire attempted URL in loadURL errors, including secrets.
      // Rejected IPC handlers are automatically printed in the main process.
      const message = String(error instanceof Error ? error.message : error).match(/^(?:Error: )?(ERR_[A-Z_]+)/)?.[1] ?? 'ERR_FAILED'
      if (message === 'ERR_ABORTED') return
      if (embeddedBrowserViews.get(normalizedTabId) === view && !view.webContents.isDestroyed()) {
        emitEmbeddedBrowserTabState(normalizedTabId, view, {
          details: errorDetails,
          ...(view.webContents.isLoading() ? {} : { isLoading: false }),
          state: 'error',
          message: `页面加载失败：${message}`,
          url: normalizedUrl,
        })
      }
      throw new Error(message)
    }
  }

  async function closeEmbeddedBrowserTab(tabId: string, forgetOwner = true) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    memorySaver.forget(normalizedTabId)
    browserMedia.release(normalizedTabId)
    captureSaveOutputs.cancelTab(normalizedTabId)
    const transferCleanupPromise = defaultProcessingTaskRegistry.cancel({ tabId: normalizedTabId })
    const hlsCleanupPromise = embeddedBrowserHlsHostLifecycle.onTabClosed(normalizedTabId)
    cancelEmbeddedBrowserLibraryFileDropRequests(normalizedTabId)
    cleanupEmbeddedBrowserDroppedFilesForTab(normalizedTabId)
    const host = viewHosts.host(normalizedTabId)
    if (host) viewHosts.deactivate(host)
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (view) forgetBufferedPlayer(view)
    embeddedBrowserViews.delete(normalizedTabId)
    embeddedBrowserLastCommittedUrls.delete(normalizedTabId)
    embeddedBrowserIconUrls.delete(normalizedTabId)
    embeddedBrowserIconSourceUrls.delete(normalizedTabId)
    clearEmbeddedBrowserPageDragSources(normalizedTabId)
    mediaPreviews.close(normalizedTabId)
    captureRuntime?.closeTab(normalizedTabId)
    if (forgetOwner) {
      historyRecorders.delete(normalizedTabId)
      tabOwners.forget(normalizedTabId)
    }
    bumpEmbeddedBrowserOpenFileRequestVersion({
      requestVersions: embeddedBrowserOpenFileRequestVersions,
      tabId: normalizedTabId,
    })
    cleanupEmbeddedBrowserOpenFileForTab({
      attachedOpenFiles: embeddedBrowserAttachedOpenFiles,
      pendingOpenFiles: embeddedBrowserPendingOpenFiles,
      tabId: normalizedTabId,
    })
    // Closing the guest releases its native media session even if spool cleanup stalls.
    const contents = view?.webContents
    if (contents && !contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
    await enqueueEmbeddedBrowserMseControl(normalizedTabId, async () => {
      await clearEmbeddedBrowserMseSpoolFiles({ tabId: normalizedTabId })
    })
    await transferCleanupPromise
    await hlsCleanupPromise
  }

  async function handleOpenTab(sender: Electron.WebContents, tabId: string, url?: string, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !tabOwners.claim(sender, tabId)) return
    const normalizedTabId = String(tabId || '').trim()
    const retained = activateEmbeddedBrowserTab(targetWindow, normalizedTabId)
    if (retained) {
      const handoff = url && matchesLastEmbeddedBrowserDownload(retained.webContents, url)
      emitEmbeddedBrowserTabSnapshot(normalizedTabId, retained, {
        state: 'ready', isLoading: retained.webContents.isLoading(), ...(handoff ? { url, details: 'download-handoff' } : {}),
      })
      return
    }
    bumpEmbeddedBrowserOpenFileRequestVersion({
      requestVersions: embeddedBrowserOpenFileRequestVersions,
      tabId: normalizedTabId,
    })
    cleanupEmbeddedBrowserOpenFileForTab({
      attachedOpenFiles: embeddedBrowserAttachedOpenFiles,
      pendingOpenFiles: embeddedBrowserPendingOpenFiles,
      tabId: normalizedTabId,
    })
    const normalizedUrl = String(url || '').trim()
    if (!normalizedUrl) {
      activateEmbeddedBrowserTab(targetWindow, normalizedTabId, { createIfMissing: false })
      emitEmbeddedBrowserState({
        canGoBack: false,
        canGoForward: false,
        isLoading: false,
        state: 'ready',
        tabId: normalizedTabId,
        titleSource: 'system',
      })
      return
    }
    await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, normalizedUrl, 'open-exception', true)
  }

  function handleActivateTab(sender: Electron.WebContents, tabId: string | null, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || (tabId !== null && !tabOwners.claim(sender, tabId))) return
    const retained = activateEmbeddedBrowserTab(targetWindow, tabId, { createIfMissing: false })
    if (retained && tabId) emitEmbeddedBrowserTabSnapshot(tabId, retained, { state: 'ready', isLoading: retained.webContents.isLoading() })
  }

  async function handleNavigate(sender: Electron.WebContents, tabId: string, url: string, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !tabOwners.claim(sender, tabId)) return
    const normalizedTabId = String(tabId || '').trim()
    cancelEmbeddedBrowserLibraryFileDropRequests(normalizedTabId)
    cleanupEmbeddedBrowserDroppedFilesForTab(normalizedTabId)
    bumpEmbeddedBrowserOpenFileRequestVersion({
      requestVersions: embeddedBrowserOpenFileRequestVersions,
      tabId: normalizedTabId,
    })
    cleanupEmbeddedBrowserOpenFileForTab({
      attachedOpenFiles: embeddedBrowserAttachedOpenFiles,
      pendingOpenFiles: embeddedBrowserPendingOpenFiles,
      tabId: normalizedTabId,
    })
    await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, url, 'navigate-exception')
  }

  async function handleOpenMappedFile(
    sender: Electron.WebContents,
    tabId: string,
    pageUrl: string,
    sourceUrl: string,
    fileName: string,
    host?: BrowserWorkspaceHost,
  ) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !tabOwners.claim(sender, tabId)) return
    const normalizedTabId = String(tabId || '').trim()
    const normalizedPageUrl = String(pageUrl || '').trim()
    const normalizedSourceUrl = String(sourceUrl || '').trim()
    const normalizedFileName = String(fileName || '').trim() || 'file'
    if (!normalizedTabId || !normalizedPageUrl || !normalizedSourceUrl) {
      return
    }

    cancelEmbeddedBrowserLibraryFileDropRequests(normalizedTabId)
    cleanupEmbeddedBrowserDroppedFilesForTab(normalizedTabId)

    const requestVersion = bumpEmbeddedBrowserOpenFileRequestVersion({
      requestVersions: embeddedBrowserOpenFileRequestVersions,
      tabId: normalizedTabId,
    })
    cleanupEmbeddedBrowserOpenFileForTab({
      attachedOpenFiles: embeddedBrowserAttachedOpenFiles,
      pendingOpenFiles: embeddedBrowserPendingOpenFiles,
      tabId: normalizedTabId,
    })
    // Bind the view while this action is authorized. Finishing the staging copy in
    // another workspace must neither attach A over B nor drop the file-open request.
    const view = getEmbeddedBrowserView(normalizedTabId) ?? createEmbeddedBrowserView(normalizedTabId)
    if (!view) return
    const stagedPath = await stageEmbeddedBrowserOpenFile(normalizedSourceUrl, normalizedFileName)
    if (!isEmbeddedBrowserOpenFileRequestCurrent({
      requestVersions: embeddedBrowserOpenFileRequestVersions,
      tabId: normalizedTabId,
      version: requestVersion,
    })) {
      void cleanupEmbeddedBrowserOpenFile(stagedPath).catch(() => undefined)
      return
    }
    embeddedBrowserPendingOpenFiles.set(normalizedTabId, {
      fileName: normalizedFileName,
      pageUrl: normalizedPageUrl,
      stagedPath,
    })

    if (tabOwners.get(normalizedTabId) === sender && !targetWindow.isDestroyed()) {
      await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, normalizedPageUrl, 'navigate-exception')
    } else if (getEmbeddedBrowserView(normalizedTabId) === view) {
      viewsAwaitingFirstNavigation.delete(view)
      // The page is parked. Its normal load listeners deliver the staged file.
      await view.webContents.loadURL(normalizedPageUrl).catch(() => { throw new Error('ERR_FAILED') })
    }
    if (!isEmbeddedBrowserOpenFileRequestCurrent({
      requestVersions: embeddedBrowserOpenFileRequestVersions,
      tabId: normalizedTabId,
      version: requestVersion,
    })) {
      return
    }

    if (getEmbeddedBrowserView(normalizedTabId) === view) {
      void tryDispatchPendingEmbeddedBrowserOpenFile({
        attachedOpenFiles: embeddedBrowserAttachedOpenFiles,
        currentUrls: embeddedBrowserLastCommittedUrls,
        pendingOpenFiles: embeddedBrowserPendingOpenFiles,
        tabId: normalizedTabId,
        view,
      })
    }
  }

  async function handleReload(tabId: string, useHttpCache = false) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    emitEmbeddedBrowserTabState(normalizedTabId, view, {
      details: 'reload',
      state: 'loading',
      url: embeddedBrowserLastCommittedUrls.get(normalizedTabId) || view.webContents.getURL() || undefined,
    })
    if (useHttpCache) view.webContents.reload()
    else view.webContents.reloadIgnoringCache()
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'reload-requested',
    })
  }

  async function handleClearCacheAndReload(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return false
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return false
    }
    const browserSession = view.webContents.session
    await browserSession.clearCache()
    await browserSession.clearStorageData({
      storages: ['cachestorage', 'serviceworkers'],
    }).catch(() => undefined)
    const clearHostResolverCache = (browserSession as any).clearHostResolverCache
    if (typeof clearHostResolverCache === 'function') {
      await clearHostResolverCache.call(browserSession).catch(() => undefined)
    }
    if (getEmbeddedBrowserView(normalizedTabId) !== view) return false
    emitEmbeddedBrowserTabState(normalizedTabId, view, {
      details: 'clear-cache-reload',
      state: 'loading',
      url: embeddedBrowserLastCommittedUrls.get(normalizedTabId) || view.webContents.getURL() || undefined,
    })
    view.webContents.reloadIgnoringCache()
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'clear-cache-reload-requested',
    })
    return true
  }

  async function handleResetPageStorageAndReload(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return false
    }
    const currentView = getEmbeddedBrowserView(normalizedTabId)
    if (!currentView || currentView.webContents.isDestroyed()) {
      return false
    }
    const owner = tabOwners.get(normalizedTabId)
    const targetWindow = viewHosts.host(normalizedTabId) ?? (owner && resolveBrowserHost(owner))
    if (!targetWindow || targetWindow.isDestroyed()) {
      return false
    }
    const reloadUrl = embeddedBrowserLastCommittedUrls.get(normalizedTabId) || currentView.webContents.getURL() || ''
    if (!reloadUrl) {
      return false
    }
    let reloadOrigin = ''
    try {
      const parsedUrl = new URL(reloadUrl)
      reloadOrigin = parsedUrl.origin === 'null' ? '' : parsedUrl.origin
    } catch {
      reloadOrigin = ''
    }
    if (!reloadOrigin) {
      return false
    }
    const previousCaptureSnapshot = getEmbeddedBrowserCaptureSnapshot(normalizedTabId)
    const previousCaptureMode = previousCaptureSnapshot?.status === 'active'
      ? previousCaptureSnapshot.captureMode
      : 'off'
    const browserSession = currentView.webContents.session
    await browserSession.clearStorageData({
      origin: reloadOrigin,
      storages: ['cachestorage', 'serviceworkers', 'indexdb'],
    }).catch(() => undefined)
    emitEmbeddedBrowserTabState(normalizedTabId, currentView, {
      details: 'reset-page-storage',
      state: 'loading',
      url: reloadUrl,
    })
    await closeEmbeddedBrowserTab(normalizedTabId, false)
    if (!owner || tabOwners.get(normalizedTabId) !== owner) return false
    const nextView = activateEmbeddedBrowserTab(targetWindow, normalizedTabId, { createIfMissing: true })
    if (!nextView) {
      return false
    }
    setEmbeddedBrowserCaptureMode(normalizedTabId, previousCaptureMode)
    if (isCaptureFeatureEnabled(previousCaptureMode, 'buffered')) startBufferedPlayer(normalizedTabId, nextView)
    if (hasPageCapture(previousCaptureMode)) {
      await tryInstallEmbeddedBrowserResourceProbe(normalizedTabId, nextView)
    }
    await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, reloadUrl, 'navigate-exception')
    return true
  }

  async function handleGoBack(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    if (view.webContents.canGoBack()) {
      view.webContents.goBack()
    }
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'history-back',
    })
  }

  async function handleGoForward(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    if (view.webContents.canGoForward()) {
      view.webContents.goForward()
    }
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'history-forward',
    })
  }

  function previewLabels(tabId: string) {
    const owner = tabOwners.get(tabId)
    const t = getTranslator((owner && options.getLocale?.(owner)) || DEFAULT_LOCALE)
    return { closeLabel: t('capture.preview.close'), errorLabel: t('capture.card.previewFailed') }
  }

  async function handleOpenResource(tabId: string, resourceId: string) {
    const resolvedResourceKey = captureRuntime?.resolvePageResourceKey(tabId, resourceId)
    if (!resolvedResourceKey) return false
    return withEmbeddedBrowserView(tabId, async (view) => {
      try {
        const normalizedTabId = String(tabId || '').trim()
        const normalizedResourceKey = resolvedResourceKey
        if (normalizedResourceKey.startsWith('mse-stream:')) {
          const resource = await extractEmbeddedBrowserMseResourceFromFrames(normalizedTabId, view, normalizedResourceKey, 'original')
          if (resource?.base64) {
            const script = createBufferedTrackPreviewScript({ ...resource, base64: resource.base64 }, previewLabels(tabId))
            return Boolean(await view.webContents.executeJavaScript(script, true))
          }
          if (resource && 'filePath' in resource && resource.filePath) {
            let opened = false
            try {
              if (path.extname(resource.filePath) === '.bin') return false
              opened = !(await shell.openPath(resource.filePath))
              return opened
            } finally {
              if (!opened) await releaseMseSnapshots([resource])
              else if (resource.mseSnapshotLeaseId) {
                // No player-close callback exists for a system application. Give
                // it time to read/seek, then release even if OmniFlow stays open.
                const timer = setTimeout(() => {
                  msePreviewExpiryTimers.delete(timer)
                  void releaseMseSnapshots([resource])
                }, 12 * 60 * 60 * 1000)
                timer.unref()
                msePreviewExpiryTimers.add(timer)
              }
            }
          }
          return false
        }
        const frames = getEmbeddedBrowserFrameList(view)
        if (!frames.length) {
          return await runEmbeddedBrowserResourceProbeAction(
            (script) => view.webContents.executeJavaScript(script, true),
            'openResource',
            resolvedResourceKey,
          )
        }
        const results = await Promise.all(frames.map(async (frame) => {
          try {
            return await runEmbeddedBrowserResourceProbeAction(
              (script) => frame.executeJavaScript(script, true),
              'openResource',
              resolvedResourceKey,
            )
          } catch {
            return false
          }
        }))
        return results.some(Boolean)
      } catch (error) {
        runtimeLogger.warn('embedded browser resource probe action failed', {
          action: 'openResource',
          error: error instanceof Error ? error.message : String(error),
          resourceId: String(resourceId || '').trim(),
          tabId: String(tabId || '').trim(),
          url: view.webContents.getURL() || embeddedBrowserLastCommittedUrls.get(String(tabId || '').trim()) || '',
        })
        return false
      }
    }).then((result) => Boolean(result))
  }

  async function handleExportResource(tabId: string, resourceId: string) {
    const resolvedResourceKey = captureRuntime?.resolvePageResourceKey(tabId, resourceId)
    if (!resolvedResourceKey) return false
    if (resolvedResourceKey.startsWith('mse-stream:')) return (await saveEmbeddedBrowserCapturedResourceForRenderer(tabId, { resourceId })).ok
    return withEmbeddedBrowserView(tabId, async (view) => {
      try {
        const frames = getEmbeddedBrowserFrameList(view)
        if (!frames.length) {
          return await runEmbeddedBrowserResourceProbeAction(
            (script) => view.webContents.executeJavaScript(script, true),
            'exportResource',
            resolvedResourceKey,
          )
        }
        const results = await Promise.all(frames.map(async (frame) => {
          try {
            return await runEmbeddedBrowserResourceProbeAction(
              (script) => frame.executeJavaScript(script, true),
              'exportResource',
              resolvedResourceKey,
            )
          } catch {
            return false
          }
        }))
        return results.some(Boolean)
      } catch (error) {
        runtimeLogger.warn('embedded browser resource probe action failed', {
          action: 'exportResource',
          error: error instanceof Error ? error.message : String(error),
          resourceId: String(resourceId || '').trim(),
          tabId: String(tabId || '').trim(),
          url: view.webContents.getURL() || embeddedBrowserLastCommittedUrls.get(String(tabId || '').trim()) || '',
        })
        return false
      }
    }).then((result) => Boolean(result))
  }

  async function handleReadResource(tabId: string, resourceId: string) {
    const resolvedResourceKey = captureRuntime?.resolvePageResourceKey(tabId, resourceId)
    if (!resolvedResourceKey) return null
    return withEmbeddedBrowserView(tabId, async (view) => {
      const snapshots: EmbeddedBrowserExtractedResourceFile[] = []
      try {
        const resource = await extractEmbeddedBrowserResourceFromFrames(String(tabId || '').trim(), view, resolvedResourceKey)
        if (!resource) {
          return null
        }
        snapshots.push(resource)
        if (typeof resource.base64 === 'string') {
          return {
            base64: resource.base64,
            fileName: resource.fileName,
            manifestBaseUrl: 'manifestBaseUrl' in resource ? resource.manifestBaseUrl : undefined,
            pageUrl: view.webContents.getURL(),
            mimeType: resource.mimeType,
            streamType: resource.streamType,
          }
        }
        if (!('filePath' in resource) || !resource.filePath) {
          return null
        }
        const fileBuffer = await readFile(resource.filePath)
        return {
          base64: fileBuffer.toString('base64'),
          fileName: resource.fileName,
          pageUrl: view.webContents.getURL(),
          mimeType: resource.mimeType,
          streamType: resource.streamType,
        }
      } catch (error) {
        runtimeLogger.warn('embedded browser resource read failed', {
          error: error instanceof Error ? error.message : String(error),
          resourceId: String(resourceId || '').trim(),
          tabId: String(tabId || '').trim(),
          url: view.webContents.getURL() || embeddedBrowserLastCommittedUrls.get(String(tabId || '').trim()) || '',
        })
        return null
      } finally {
        await releaseMseSnapshots(snapshots)
      }
    })
  }

  function startBufferedPlayer(tabId: string, view: WebContentsView, status: 'idle' | 'released' = 'idle') {
    bufferedPlayerTargets.set(view, new BufferedPlayerTarget(status))
    scheduleBufferedPlayerRefresh(tabId, view)
  }

  function startBufferedPlayerAfterNavigation(tabId: string, view: WebContentsView, expectedUrl?: string) {
    // Capture installs its probe before reloading. Polls in the outgoing document
    // can read preferences, but only the document that survives the reload gets a player target.
    const cancel = afterBufferedCaptureNavigation(view.webContents, url => {
      cancelBufferedPlayerStarts.delete(view)
      if (getEmbeddedBrowserView(tabId) !== view) return
      const changedPage = expectedUrl !== undefined && url !== expectedUrl
      startBufferedPlayer(tabId, view, changedPage ? 'released' : 'idle')
    })
    cancelBufferedPlayerStarts.set(view, cancel)
  }

  function forgetBufferedPlayer(view: WebContentsView) {
    cancelBufferedPlayerStarts.get(view)?.()
    cancelBufferedPlayerStarts.delete(view)
    bufferedPlayerTargets.get(view)?.dispose()
    bufferedPlayerTargets.delete(view)
    pendingPlayerRefresh.delete(view)
    clearTimeout(playerRefreshTimers.get(view))
    playerRefreshTimers.delete(view)
  }

  function scheduleBufferedPlayerRefresh(tabId: string, view: WebContentsView) {
    const target = bufferedPlayerTargets.get(view)
    if (!target) return
    if (playerRefreshTimers.has(view)) {
      pendingPlayerRefresh.add(view)
      return
    }
    // Page hints only request a fresh observation. They never supply a command or a target.
    const timer = setTimeout(() => {
      if (bufferedPlayerTargets.get(view) !== target || getEmbeddedBrowserView(tabId) !== view) {
        playerRefreshTimers.delete(view)
        return
      }
      pendingPlayerRefresh.delete(view)
      void inspectBufferedPlayers(tabId, 'observe').finally(() => {
        if (playerRefreshTimers.get(view) !== timer) return
        playerRefreshTimers.delete(view)
        if (pendingPlayerRefresh.delete(view)) scheduleBufferedPlayerRefresh(tabId, view)
      })
    }, 120)
    playerRefreshTimers.set(view, timer)
  }

  async function inspectBufferedPlayers(
    tabId: string,
    request: BufferedPlayerRequest,
    preferences?: Partial<EmbeddedBrowserCatchToolkitStatePayload>,
  ) {
    const view = getEmbeddedBrowserView(tabId)
    if (!view) return null
    const target = bufferedPlayerTargets.get(view)
    const inspect = async () => {
      if (getEmbeddedBrowserView(tabId) !== view || bufferedPlayerTargets.get(view) !== target) return null
      const frames = getEmbeddedBrowserFrameList(view)
      const top = view.webContents.mainFrame
      const entries = await Promise.all(frames.map(async frame => {
        try {
          const id = frame.processId + ':' + frame.frameToken
          const execute = (script: string) => frame.executeJavaScript(script)
          const state = preferences
            ? await updateEmbeddedBrowserCatchToolkitState(execute, preferences)
            : await getEmbeddedBrowserCatchToolkitState(execute)
          if (!state) return null
          return { id, state, frame, execute }
        } catch {
          return null // A subframe can detach between enumeration and inspection.
        }
      }))
      if (view.webContents.isDestroyed() || top !== view.webContents.mainFrame || bufferedPlayerTargets.get(view) !== target) return null
      const current = entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null && !entry.frame.detached)
      const merged = mergeCatchToolkitStatePayloads(current.map(entry => entry.state))
      if (!merged || !target) return { state: merged, performed: false }
      const activeFrames: BufferedPlayerFrame[] = current.map(({ id, state, execute, frame }) => ({
        id, state,
        setMode: async mode => {
          if (frame.detached || bufferedPlayerTargets.get(view) !== target) return false
          const needsPreferences = (mode === 'auto' || mode === 'confirm') && (
            state.autoSeekToBufferedEnd !== merged.autoSeekToBufferedEnd ||
            state.restartAlwaysFromBeginning !== merged.restartAlwaysFromBeginning ||
            state.muteWhileAutoSeeking !== merged.muteWhileAutoSeeking
          )
          const script = createEmbeddedBrowserPlayerTargetModeScript(mode, state.diagnostics.installedAt, needsPreferences ? {
            autoSeekToBufferedEnd: merged.autoSeekToBufferedEnd,
            restartAlwaysFromBeginning: merged.restartAlwaysFromBeginning,
            muteWhileAutoSeeking: merged.muteWhileAutoSeeking,
          } : undefined)
          return (await execute(script)) === true
        },
        restart: () => runEmbeddedBrowserCatchToolkitAction(
          script => frame.executeJavaScript(script, true), 'restartCatchMediaCapture', state.diagnostics.installedAt,
        ),
      }))
      const { performed, ...selection } = await target.reconcile(activeFrames, request)
      return { state: { ...merged, ...selection }, performed }
    }
    try {
      return target ? await target.serialize(inspect) : await inspect()
    } catch (error) {
      runtimeLogger.warn('embedded browser buffered player inspection failed', { error: String(error), tabId, request })
      return null
    }
  }

  async function handleGetCatchToolkitState(tabId: string) {
    const result = await inspectBufferedPlayers(tabId, 'observe')
    if (result?.state) return result.state
    return withEmbeddedBrowserView(tabId, createMissingCatchToolkitProbeState)
  }

  async function handleUpdateCatchToolkitState(tabId: string, payload: Partial<EmbeddedBrowserCatchToolkitStatePayload>) {
    const toggling = typeof payload.autoSeekToBufferedEnd === 'boolean' || typeof payload.restartAlwaysFromBeginning === 'boolean'
    const request = !toggling ? 'observe' : payload.autoSeekToBufferedEnd || payload.restartAlwaysFromBeginning ? 'enable' : 'disable'
    return (await inspectBufferedPlayers(tabId, request, payload))?.state ?? null
  }

  async function handleClearCatchMediaCache(tabId: string) {
    return withEmbeddedBrowserView(tabId, async (view) => {
      try {
        const snapshot = captureRuntime?.getSnapshot(tabId)
        const clearKeys = snapshot?.status === 'active'
          ? snapshot.resources.filter(item => item.resourceType === 'mse-stream').map(item => captureRuntime?.resolvePageResourceKey(tabId, item.id)).filter((key): key is string => Boolean(key))
          : []
        const frames = getEmbeddedBrowserFrameList(view)
        const executors = frames.length
          ? frames.map(frame => (script: string) => frame.executeJavaScript(script, true))
          : [(script: string) => view.webContents.executeJavaScript(script, true)]
        const results = await Promise.all(executors.map(execute => runEmbeddedBrowserCatchToolkitAction(execute, 'clearCatchMediaCache').catch(() => false)))
        if (clearKeys.length) {
          for (const key of clearKeys) captureRuntime?.removeMseTrack(tabId, key)
          await enqueueEmbeddedBrowserMseControl(tabId, async () => {
            for (const resourceKey of clearKeys) await clearEmbeddedBrowserMseSpoolFiles({ tabId, resourceKey })
          })
        }
        return results.some(Boolean) || clearKeys.length > 0
      } catch (error) {
        runtimeLogger.warn('embedded browser catch toolkit clear cache failed', {
          error: error instanceof Error ? error.message : String(error),
          tabId: String(tabId || '').trim(),
          url: view.webContents.getURL() || embeddedBrowserLastCommittedUrls.get(String(tabId || '').trim()) || '',
        })
        return false
      }
    }).then((result) => Boolean(result))
  }

  function handleSetBounds(sender: Electron.WebContents, bounds: EmbeddedBrowserBounds, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return
    const zoom = targetWindow.webContents.getZoomFactor()
    const toDip = (value: number) => Math.min(0x7fffffff, Math.max(0, Math.round(value * zoom)))
    viewHosts.setBounds(targetWindow, {
      x: toDip(bounds.x), y: toDip(bounds.y), width: toDip(bounds.width), height: toDip(bounds.height),
    })
  }

  async function handleCloseTab(sender: Electron.WebContents, tabId: string) {
    if (tabOwners.get(tabId) === sender) await closeEmbeddedBrowserTab(tabId)
  }

  async function handleCleanupDownloadFile(sender: Electron.WebContents, tempPath: string) {
    const owner = downloadFiles.get(tempPath)
    if (owner && ((sender.id !== owner.senderId && webContents.fromId(owner.senderId))
      || (owner.accountScope && history.accountScope(sender) !== owner.accountScope))) return false
    const removed = await cleanupEmbeddedBrowserDownloadFile(tempPath).catch(() => false)
    if (removed) downloadFiles.delete(tempPath)
    return removed
  }

  async function handleListDownloadHandoff(sender: Electron.WebContents) {
    const accountScope = history.accountScope(sender)
    const pending = await getEmbeddedBrowserDownloadHandoffStore().list(accountScope)
    if (sender.isDestroyed() || history.accountScope(sender) !== accountScope) return []
    return pending.filter(download => {
      const binding = downloadOwners.get(download.downloadId)
      const owner = binding ? webContents.fromId(binding.senderId) : tabOwners.origin(download.tabId)?.sender
      // Recovery across app restarts belongs to the same account's primary workspace.
      if ((owner ?? options.getMainWindow()?.webContents) !== sender || (binding?.accountScope && binding.accountScope !== accountScope)) return false
      downloadOwners.set(download.downloadId, { senderId: sender.id, accountScope, libraryId: download.libraryId })
      rememberDownloadFile(sender, download.tempPath)
      return true
    })
  }

  function ownsDownload(sender: Electron.WebContents, id: string) {
    const owner = downloadOwners.get(id)
    return owner?.senderId === sender.id && (!owner.accountScope || history.accountScope(sender) === owner.accountScope)
  }

  async function handleAcknowledgeDownloadHandoff(sender: Electron.WebContents, downloadId: string) {
    if (!ownsDownload(sender, downloadId)) return false
    if (!await getEmbeddedBrowserDownloadHandoffStore().acknowledge(downloadId)) return false
    downloadOwners.delete(downloadId)
    return true
  }

  async function handleStagePageDrag(sender: Electron.WebContents, input: EmbeddedBrowserStagePageDragRequest) {
    const tabId = input?.tabId || viewHosts.activeTab(resolveBrowserHost(sender)) || undefined
    if ((tabId && tabOwners.get(tabId) !== sender) || (input?.sessionId && !tabId)) throw new Error('网页不属于当前工作区')
    const request = { ...input, tabId }
    return stageEmbeddedBrowserPageDrag(request, {
      browserSession: getEmbeddedBrowserSession(),
      fetchCapturedResource: async ({ resourceId, signal, tabId: resourceTabId }) => {
        if (!captureRuntime) {
          throw new Error('捕捉资源 authority 不可用，请重新拖拽')
        }
        const result = await captureRuntime.access.fetch({
          purpose: 'page-drag-stage',
          resourceId,
          signal,
          tabId: resourceTabId,
        })
        return {
          resource: {
            mimeType: result.resource.mimeType,
            name: result.resource.name,
            url: result.resource.url,
          },
          response: result.response,
        }
      },
      readPageBlob: async (tabId, sourceUrl, maxBytes) => {
        const view = getEmbeddedBrowserView(tabId)
        if (!view || view.webContents.isDestroyed()) {
          throw new Error('网页已关闭，请重新拖拽')
        }
        return readEmbeddedBrowserPageBlob(view, sourceUrl, maxBytes)
      },
    })
  }

  function handleDeactivate(sender: Electron.WebContents, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (targetWindow) viewHosts.deactivate(targetWindow)
  }

  async function closeLibrary(libraryId: number, sender?: Electron.WebContents) {
    for (const [id, owner] of downloadOwners) {
      if (owner.libraryId === libraryId && (!sender || owner.senderId === sender.id)) cancelEmbeddedBrowserDownload(id)
    }
    const [count] = await Promise.all([tabOwners.closeAll(sender, libraryId), cancelWorkspaceMediaTasks({ owner: sender, libraryId })])
    return count
  }

  async function handleCloseAll(sender: Electron.WebContents) {
    if (!resolveBrowserHost(sender)) return
    await Promise.all([tabOwners.closeAll(sender), cancelWorkspaceMediaTasks({ owner: sender })])
    if (!sender.isDestroyed()) sender.send('embedded-browser:state', { state: 'idle' })
  }

  function registerIpcHandlers() {
    void bufferedImportJobs.initialize()
    history.start()
    registerEmbeddedBrowserMainIpcHandlers({
      setMemorySaver: (sender, settings, visible) => memorySaver.configure(sender, settings, visible),
      getPagePrivateBytes: (sender, tabId) => memorySaver.getPagePrivateBytes(sender, tabId),
      media: browserMedia,
      readSiteSecurity: (sender, tabId) => activeSiteSecurity(sender, tabId)?.security.read(embeddedBrowserFileSystemOriginDecisions) ?? null,
      readSiteCookieCount,
      processMediaSelection,
      history,
      getOwner: sender => resolveBrowserHost(sender)?.webContents ?? null,
      ownsTab: (sender, tabId) => tabOwners.get(tabId) === sender,
      ownsLibraryTab: (sender, tabId, libraryId) => {
        const origin = tabOwners.origin(tabId)
        return origin?.sender === sender && origin.libraryId === libraryId
      },
      listActiveDownloads: sender => [...listActiveEmbeddedBrowserDownloads(), ...captureSaveOutputs.active.values()].flatMap(download => {
        const owner = downloadOwners.get(download.downloadId)
        return ownsDownload(sender, download.downloadId)
          ? [{ ...download, libraryId: owner?.libraryId }] : []
      }),
      keepCaptureUploadQueued: (sender, id) => ownsDownload(sender, id)
        && (captureUploads.renewQueueWait(id) || captureStreamUploads.renewQueueWait(id)),
      stageCaptureStream: (sender, id) => ownsDownload(sender, id) && captureStreamUploads.stage(id),
      sendCaptureStreamPart: async (sender, ticket) => {
        if (!ownsDownload(sender, ticket?.downloadId)) throw new Error('CAPTURE_STREAM_UNAVAILABLE')
        return captureStreamUploads.send(ticket)
      },
      sendCaptureUploadParts: async (sender, batch) => {
        if (!ownsDownload(sender, batch?.downloadId)) throw new Error('CAPTURE_STREAM_UNAVAILABLE')
        return captureUploads.send(batch)
      },
      cancelDownload: async (sender, id) => {
        if (!ownsDownload(sender, id)) return false
        const tabId = captureSaveOutputs.cancel(id)
        if (!tabId) return cancelEmbeddedBrowserDownload(id)
        await defaultProcessingTaskRegistry.cancel({ requestId: id, tabId })
        await clearEmbeddedBrowserHlsRetrySessions({ requestId: id, tabId })
        return true
      },
      activateTab: handleActivateTab,
      cleanupDownloadFile: handleCleanupDownloadFile,
      acknowledgeDownloadHandoff: handleAcknowledgeDownloadHandoff,
      clearBrowserCache: handleClearCacheAndReload,
      clearCapturedResources: clearEmbeddedBrowserCaptureResources,
      inspectResource: inspectEmbeddedBrowserCapturedResource,
      probeCapturedVideoSize: probeEmbeddedBrowserVideoSize,
      openCapturedMediaPreview: async (tabId, resourceId) => {
        if (!captureRuntime) throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
        return mediaPreviews.open(tabId, resourceId, captureRuntime.access)
      },
      closeCapturedMediaPreview: async (tabId, id) => { if (typeof id === 'string') mediaPreviews.close(tabId, id) },
      cancelResourcePreview: (tabId, requestId) => requestId
        ? defaultProcessingTaskRegistry.cancel({ kind: 'capture-inline-preview', tabId, requestId })
        : Promise.resolve(0),
      clearCatchMediaCache: handleClearCatchMediaCache,
      closeAll: handleCloseAll,
      reserveTaskStart: (sender, tabId, requestId) => tabOwners.reserveTaskStart(sender, tabId, requestId),
      takeTaskStart: (sender, tabId, requestId) => tabOwners.takeTaskStart(sender, tabId, requestId),
      closeLibrary: (sender, libraryId) => closeLibrary(libraryId, sender),
      closeTab: handleCloseTab,
      deactivate: handleDeactivate,
      openHlsPreview,
      readHlsPreview: (tabId, request) => hlsPreviews.read(tabId, request),
      closeHlsPreview: async (tabId, sessionId, requestId) => { if (typeof sessionId === 'string') hlsPreviews.release(tabId, sessionId, requestId) },
      inspectHlsSelection: inspectEmbeddedBrowserHlsSelection,
      downloadHlsManifest: downloadEmbeddedBrowserHlsResource,
      startHlsRecording: startEmbeddedBrowserHlsRecordingResource,
      stopHlsRecording: stopEmbeddedBrowserHlsRecordingResource,
      discardHlsRecording: discardEmbeddedBrowserHlsRecordingResource,
      startDashRecording: startEmbeddedBrowserDashRecordingResource,
      stopDashRecording: stopEmbeddedBrowserDashRecordingResource,
      discardDashRecording: discardEmbeddedBrowserDashRecordingResource,
      downloadHlsTracks: downloadEmbeddedBrowserHlsTracksResource,
      downloadHlsPlan: handleEmbeddedBrowserHlsPlanDownload,
      retryHlsPlanFailed: (tabId, payload) => payload.requestId?.startsWith('hls-save-')
        ? runQuickHlsSave(tabId, payload.requestId, () => retryEmbeddedBrowserHlsPlanFailedFragments(tabId, payload))
        : retryEmbeddedBrowserHlsPlanFailedFragments(tabId, payload),
      downloadMpdManifest: downloadEmbeddedBrowserMpdResource,
      downloadMpdPlan: downloadEmbeddedBrowserMpdPlanResource,
      downloadDirectFile: downloadEmbeddedBrowserDirectFile,
      downloadCapturedResource: saveCapturedResourceToDestination,
      exportResource: handleExportResource,
      getCatchToolkitState: handleGetCatchToolkitState,
      goBack: handleGoBack,
      goForward: handleGoForward,
      listCapturedResources: getEmbeddedBrowserCaptureSnapshot,
      listDownloadHandoff: handleListDownloadHandoff,
      listHlsTaskSnapshots: (tabId) => embeddedBrowserHlsSessionOwner.listTaskSnapshots({ tabId }),
      listDashTaskSnapshots: (tabId) => embeddedBrowserDashSessionOwner.listTaskSnapshots({ tabId }),
      mergeMseResources: mergeEmbeddedBrowserCapturedMseResources,
      navigate: handleNavigate,
      openMappedFile: handleOpenMappedFile,
      openResource: handleOpenResource,
      openTab: handleOpenTab,
      readResource: handleReadResource,
      reload: handleReload,
      resetPageStorage: handleResetPageStorageAndReload,
      resolveFavicon: resolveEmbeddedBrowserBookmarkFavicon,
      pickCatchMediaPlayer: async (tabId, picking = true) => (await inspectBufferedPlayers(tabId, picking ? 'pick' : 'cancel'))?.performed ?? false,
      restartCatchMediaCapture: async tabId => (await inspectBufferedPlayers(tabId, 'restart'))?.performed ?? false,
      saveResource: saveEmbeddedBrowserCapturedResourceForRenderer,
      inspectCaptureTempFiles: () => bufferedImportJobs.inspect(),
      clearCaptureTempFiles: () => bufferedImportJobs.clear(),
      openLegacyCaptureTempFolder: async () => {
        const [directory] = await bufferedImportJobs.legacyImportDirectories()
        return Boolean(directory && !await shell.openPath(path.dirname(directory)))
      },
      openLegacyCaptureWorkFolder: async () => {
        const directory = await bufferedImportJobs.nextLegacyWorkDirectory()
        if (!directory) return false
        shell.showItemInFolder(directory)
        return true
      },
      releaseBufferedImportForCleanup: (sender, directory) => bufferedImportJobs.releaseForCleanup(sender, directory),
      stageBufferedLibraryExport,
      finishBufferedLibraryExport,
      setBounds: handleSetBounds,
      stagePageDrag: handleStagePageDrag,
      setCaptureFeature,
      reloadWithDeepSearch,
      // Older renderers selected a complete mode with these three IPCs.
      startCapturedResources: tabId => changeResourceCaptureMode(tabId, () => 'network'),
      startDeepResourceCapture: tabId => changeResourceCaptureMode(tabId, () => 'deep'),
      stopCapturedResources: tabId => changeResourceCaptureMode(tabId, () => 'off'),
      transcodeResource: transcodeEmbeddedBrowserCapturedResourceForRenderer,
      updateCatchToolkitState: handleUpdateCatchToolkitState,
      getCookies: getEmbeddedBrowserCookies,
      removeCookie: removeEmbeddedBrowserCookie,
      removeCookiesByDomain: removeEmbeddedBrowserCookiesByDomain,
      removeAllCookies: removeAllEmbeddedBrowserCookies,
      getResourceCaptureRules: async () => listEmbeddedBrowserCaptureSettings(),
      updateResourceCaptureRules: async (ruleSet) => {
        const next = updateEmbeddedBrowserCaptureSettings(ruleSet)
        captureRuntime?.updateCaptureSettings(compileOmniFlowCaptureSettings(next))
        return next
      },
      resetResourceCaptureRules: async () => {
        const next = resetEmbeddedBrowserCaptureSettings()
        captureRuntime?.updateCaptureSettings(compileOmniFlowCaptureSettings(next))
        return next
      },
      getExternalToolSettings: async () => listEmbeddedBrowserExternalToolSettings(),
      updateExternalToolSettings: async (settings) => updateEmbeddedBrowserExternalToolSettings(settings),
      resetExternalToolSettings: async () => resetEmbeddedBrowserExternalToolSettings(),
      listEnabledExternalTools: async () => listEnabledEmbeddedBrowserExternalToolOptions(),
      dispatchExternalTool: dispatchCapturedResourceToExternalTool,
      listPasswords: listEmbeddedBrowserPasswords,
      getDecryptedPassword: (id, sender) => getEmbeddedBrowserDecryptedPassword(id, options.getPasswordRevealReason(sender)),
      saveCapturedCredential: async (id, sender) => saveCapturedBrowserPassword(id, tabId => tabOwners.get(tabId) === sender),
      deletePassword: deleteEmbeddedBrowserPassword,
      deleteSitePasswords: deleteEmbeddedBrowserSitePasswords,
      deleteAllPasswords: deleteAllEmbeddedBrowserPasswords,
      blacklistDomain: addEmbeddedBrowserBlacklistedDomain,
      isBlacklistedDomain: isEmbeddedBrowserBlacklistedDomain,
      listBlacklistedDomains: listEmbeddedBrowserBlacklistedDomains,
      removeBlacklistedDomain: removeEmbeddedBrowserBlacklistedDomain,
      autoFillPassword: async (autoFillTabId, passwordId, documentId) => {
        const contents = getEmbeddedBrowserView(autoFillTabId)?.webContents
        return contents && !contents.isDestroyed() ? switchEmbeddedBrowserAccount(contents, passwordId, documentId) : null
      },
    })
  }

  async function dispose() {
    memorySaver.dispose()
    const historyCleanup = history.close().catch(() => runtimeLogger.warn('Browser history shutdown failed'))
    await Promise.all([tabOwners.closeAll(), cancelWorkspaceMediaTasks({})])
    // Stop every tab-scoped output before tearing down capture and MSE owners.
    await defaultProcessingTaskRegistry.cancel({ all: true })
    const hlsCleanupPromise = embeddedBrowserHlsHostLifecycle.dispose()
    const dashCleanupPromise = embeddedBrowserDashHostLifecycle.dispose()
    mediaPreviews.dispose()
    captureRuntime?.dispose()
    captureRuntime = null
    await Promise.allSettled([...embeddedBrowserMseControlQueues.values(), ...embeddedBrowserMseSaveQueues.values()])
    embeddedBrowserMseControlQueues.clear()
    embeddedBrowserMseSaveQueues.clear()
    await embeddedBrowserMseSpoolStore.dispose()
    for (const tabId of embeddedBrowserLibraryFileDropRequests.keys()) {
      cancelEmbeddedBrowserLibraryFileDropRequests(tabId)
    }
    embeddedBrowserDroppedFileStore.disposeSync()
    const openFilePaths = new Set([
      ...[...embeddedBrowserPendingOpenFiles.values()].map(file => file.stagedPath),
      ...embeddedBrowserAttachedOpenFiles.values(),
    ])
    openFilePaths.forEach((stagedPath) => {
      try {
        cleanupEmbeddedBrowserOpenFileSync(stagedPath)
      } catch {
        // A later stale-file sweep retries failed shutdown cleanup.
      }
    })
    embeddedBrowserPendingOpenFiles.clear()
    embeddedBrowserAttachedOpenFiles.clear()
    await embeddedBrowserDownloadHandoffStore?.flush().catch(() => undefined)
    for (const view of playerRefreshTimers.keys()) forgetBufferedPlayer(view)
    for (const timer of msePreviewExpiryTimers) clearTimeout(timer)
    msePreviewExpiryTimers.clear()
    await embeddedBrowserStagedOutputLeaseStore?.dispose().catch((error) => {
      runtimeLogger.warn('embedded browser staged output lease shutdown cleanup failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    await hlsCleanupPromise
    await dashCleanupPromise
    await bufferedImportJobs.dispose()
    await historyCleanup
  }

  return {
    closeLibrary,
    history,
    installAddressPopup,
    configureSession,
    dispose,
    handleActiveViewInputShortcut,
    initializeBridges,
    registerIpcHandlers,
    toggleActiveViewDevTools,
  }
}
