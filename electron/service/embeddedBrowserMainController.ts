import { CaptureStreamUploads } from './embedded-browser/processing/capture-stream-upload'
import { CapturedMediaPreviewSessions } from './embedded-browser/processing/captured-media-preview'
import { cancelWorkspaceMediaTasks } from './embedded-browser/processing/workspace-media-tasks'
import path from 'node:path'
import { shell, type WebContentsView } from 'electron'
import { bufferedImportJobs } from './embedded-browser/processing/buffered-import-jobs'
import { runtimeLogger } from '../runtimeLogger'
import { getFileTransferDownloadUrlBroker } from './fileTransferRuntime'
import { registerEmbeddedBrowserMainIpcHandlers } from './embeddedBrowserMainIpc'
import type { EmbeddedBrowserMainControllerOptions } from './embeddedBrowserMainTypes'
import { initializeEmbeddedBrowserMainBridges, resolveEmbeddedBrowserBookmarkFavicon } from './embeddedBrowserMainSupport'
import {
  cancelEmbeddedBrowserDownload,
  getEmbeddedBrowserSession,
  listActiveEmbeddedBrowserDownloads,
  setLastEmbeddedBrowserDownload,
} from './embeddedBrowserService'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser/orchestration/embedded-browser-capture-runtime'
import type { ResourceStateChange } from './embedded-browser/contracts/captured-resource'
import { MseSpoolStore } from './embedded-browser/processing/mse-spool'
import { defaultProcessingTaskRegistry } from './embedded-browser/processing/task-registry'
import { createEmbeddedBrowserTabViews } from './embeddedBrowserTabViews'
import { createEmbeddedBrowserNavigation } from './embeddedBrowserNavigation'
import { createBrowserCaptureRuntime, createBrowserResourceFetch } from './embeddedBrowserCaptureBridge'
import { createEmbeddedBrowserSessionBridge, createBrowserSettingsHandlers } from './embeddedBrowserSessionBridge'
import { createMseQueues } from './embedded-browser/orchestration/mse-queues'
import { createBrowserDownloads } from './embedded-browser/orchestration/browser-downloads'
import { createLibraryDrops } from './embedded-browser/orchestration/library-file-drops'
import { createPageDrag } from './embedded-browser/orchestration/page-drag'
import { createBufferedPlayers } from './embedded-browser/orchestration/buffered-players'
import { createCaptureModes } from './embedded-browser/orchestration/capture-modes'
import { createCaptureInspection } from './embedded-browser/orchestration/capture-inspection'
import { createPageResources } from './embedded-browser/orchestration/captured-page-resources'
import { createCaptureFrames } from './embedded-browser/orchestration/capture-frames'
import { createCaptureOutput } from './embedded-browser/orchestration/capture-output'
import { createMseDownload } from './embedded-browser/orchestration/mse-download'
import { createBufferedExport } from './embedded-browser/orchestration/buffered-export'
import { createCaptureMedia } from './embedded-browser/orchestration/capture-media'
import { createCaptureDelivery } from './embedded-browser/orchestration/capture-save'
import { createHlsOperations } from './embedded-browser/orchestration/hls-operations'
import { createDashOperations } from './embedded-browser/orchestration/dash-operations'

export function createEmbeddedBrowserMainController(
  options: EmbeddedBrowserMainControllerOptions,
) {
  let captureRuntime: EmbeddedBrowserCaptureRuntime | null = null
  const getCaptureRuntime = () => captureRuntime
  const tabs = createEmbeddedBrowserTabViews(options, {
    getCaptureRuntime,
    canRelease(tabId) {
      if (libraryDrops.hasTab(tabId) || mediaPreviews.hasTab(tabId) || hlsPreviews.hasTab(tabId)
        || !captureRuntime || captureRuntime.hasCapture(tabId) || captureModes.hasTransition(tabId)
        || hasDocumentWork(tabId)) return false
      return !listActiveEmbeddedBrowserDownloads().some(item => item.tabId === tabId)
        && !captureDelivery.hasActive(tabId)
    },
    isProbeSuspended: view => captureModes.isSuspending(view),
    installProbe: (tabId, view) => tryInstallEmbeddedBrowserResourceProbe(tabId, view),
    onFileDrop: (tabId, payload) => { void handleLibraryFileDropPayload(tabId, payload) },
    cancelFileDrop: tabId => cancelEmbeddedBrowserLibraryFileDropRequests(tabId),
    onDocumentNavigated: tabId => releaseDocument('onDocumentNavigated', tabId),
    onViewDestroyed: (tabId, view) => releaseDocument('onViewDestroyed', tabId, view),
    onViewRenderProcessGone: tabId => releaseDocument('onViewRenderProcessGone', tabId),
  }, {
    begin(tabId) {
      captureDelivery.cancelTab(tabId)
      const transferCleanupPromise = defaultProcessingTaskRegistry.cancel({ tabId })
      const hlsCleanupPromise = embeddedBrowserHlsHostLifecycle.onTabClosed(tabId)
      releaseDrops(tabId)
      return { transferCleanupPromise, hlsCleanupPromise }
    },
    forgetPlayer: view => forgetBufferedPlayer(view),
    closePreview: tabId => mediaPreviews.close(tabId),
    clearSpool,
  })
  const {
    history, browserMedia, sendTabEvent, readSiteCookieCount, installAddressPopup,
    handleActiveViewInputShortcut, toggleActiveViewDevTools, handleSetBounds, handleCloseTab, handleDeactivate,
  } = tabs
  const {
    tabOwners, ownsTab, viewHosts, memorySaver, openFiles,
    resolveBrowserHost, getEmbeddedBrowserView, getLastCommittedUrl,
  } = tabs.navigation
  const { resolveEmbeddedBrowserTabIdByWebContents, browserWindowForTab } = tabs.permissions

  const embeddedBrowserMseSpoolStore = new MseSpoolStore()
  const downloads = createBrowserDownloads(
    tabId => tabOwners.origin(tabId), owner => history.accountScope(owner), () => options.getMainWindow()?.webContents,
  )
  const {
    emitEmbeddedBrowserDownload, ownsDownload, forgetDownload,
    handleCleanupDownloadFile, handleListDownloadHandoff, handleAcknowledgeDownloadHandoff,
  } = downloads
  const mseQueues = createMseQueues(options => embeddedBrowserMseSpoolStore.clear(options))
  const { enqueueEmbeddedBrowserMseControl, pendingMseWrites, clearEmbeddedBrowserMseSpoolFiles } = mseQueues
  const captureStreamUploads = new CaptureStreamUploads()
  const mediaPreviews = new CapturedMediaPreviewSessions(getFileTransferDownloadUrlBroker)
  const libraryDrops = createLibraryDrops(
    getEmbeddedBrowserView,
    tabId => viewHosts.activeTab(viewHosts.host(tabId) ?? null) === tabId,
    payload => sendTabEvent(payload.tabId, 'embedded-browser:library-file-drop-result', payload),
  )
  const { handleLibraryFileDropPayload, cancelEmbeddedBrowserLibraryFileDropRequests, cleanupEmbeddedBrowserDroppedFilesForTab } = libraryDrops

  function hasStreamWork(tabId: string) {
    return embeddedBrowserHlsSessionOwner.hasDocumentWork(tabId) || embeddedBrowserDashSessionOwner.hasDocumentWork(tabId)
  }

  function hasDocumentWork(tabId: string) {
    return hasStreamWork(tabId) || mseQueues.hasPending(tabId)
      || tabOwners.hasPendingTaskStart(tabId) || defaultProcessingTaskRegistry.getSnapshot().some(task => task.tabId === tabId)
  }

  function releaseDrops(tabId: string) {
    cancelEmbeddedBrowserLibraryFileDropRequests(tabId)
    cleanupEmbeddedBrowserDroppedFilesForTab(tabId)
  }

  function clearSpool(tabId: string) {
    return enqueueEmbeddedBrowserMseControl(tabId, async () => {
      await clearEmbeddedBrowserMseSpoolFiles({ tabId })
    })
  }

  function releaseDocument(
    event: 'onDocumentNavigated' | 'onViewDestroyed' | 'onViewRenderProcessGone',
    tabId: string,
    destroyedView?: WebContentsView,
  ) {
    if (destroyedView) forgetBufferedPlayer(destroyedView)
    hlsPreviews.release(tabId)
    mediaPreviews.close(tabId)
    if (event === 'onDocumentNavigated') {
      const view = getEmbeddedBrowserView(tabId)
      if (view) setLastEmbeddedBrowserDownload(view.webContents)
    }
    if (event !== 'onViewRenderProcessGone') releaseDrops(tabId)
    if (event !== 'onDocumentNavigated') void defaultProcessingTaskRegistry.cancel({ tabId })
    void clearSpool(tabId)
    void embeddedBrowserHlsHostLifecycle[event](tabId)
    void embeddedBrowserDashHostLifecycle[event](tabId)
  }

  function emitEmbeddedBrowserResourceChange(payload: ResourceStateChange) {
    mediaPreviews.resourceChanged(payload)
    sendTabEvent(payload.tabId, 'embedded-browser:resource-state-change', payload)
  }

  function sendTaskEvent(tabId: string, channel: string, payload: { requestId?: string; tabId: string }) {
    const origin = tabOwners.origin(tabId)
    if (origin && !origin.sender.isDestroyed()) origin.sender.send(channel, { ...payload, libraryId: origin.libraryId })
  }

  const createEmbeddedBrowserCapturedResourceFetch = createBrowserResourceFetch(getCaptureRuntime)

  const captureOutput = createCaptureOutput(browserWindowForTab)
  const { getEmbeddedBrowserStagedOutputLeaseStore, resolveEmbeddedBrowserOutputPath, disposeStagedOutput } = captureOutput
  const captureFrames = createCaptureFrames({
    getEmbeddedBrowserView, getRuntime: getCaptureRuntime, embeddedBrowserMseSpoolStore,
    pendingMseWrites, getEmbeddedBrowserStagedOutputLeaseStore,
  })
  const {
    withEmbeddedBrowserView, extractEmbeddedBrowserMseResourceFromFrames,
    extractEmbeddedBrowserResourceFromFrames, releaseMseSnapshots,
  } = captureFrames

  const bufferedPlayers = createBufferedPlayers({
    getView: getEmbeddedBrowserView,
    withView: withEmbeddedBrowserView,
    lastUrl: getLastCommittedUrl,
  }, getCaptureRuntime, mseQueues)
  const {
    startBufferedPlayer, forgetBufferedPlayer, scheduleBufferedPlayerRefresh, inspectBufferedPlayers,
    handleGetCatchToolkitState, handleUpdateCatchToolkitState, handleClearCatchMediaCache,
  } = bufferedPlayers
  const { probeEmbeddedBrowserVideoSize, inspectEmbeddedBrowserCapturedResource } = createCaptureInspection(
    getCaptureRuntime, getEmbeddedBrowserView,
    (tabId, resourceId) => createEmbeddedBrowserCapturedResourceFetch(tabId, resourceId, true),
  )

  const runEmbeddedBrowserMseDownloadTask = createMseDownload({
    getRuntime: getCaptureRuntime, getLastCommittedUrl,
    emitEmbeddedBrowserDownload, frames: captureFrames,
  })
  const {
    mergeEmbeddedBrowserCapturedMseResources, saveEmbeddedBrowserCapturedResourceForRenderer,
    stageBufferedLibraryExport, finishBufferedLibraryExport,
  } = createBufferedExport({
    getRuntime: getCaptureRuntime, getEmbeddedBrowserView, tabOwners, frames: captureFrames, output: captureOutput,
    handleGetCatchToolkitState,
  })
  const pageResources = createPageResources({
    withEmbeddedBrowserView, extractEmbeddedBrowserMseResourceFromFrames,
    extractEmbeddedBrowserResourceFromFrames, releaseMseSnapshots,
  }, (tabId, resourceId) => captureRuntime?.resolvePageResourceKey(tabId, resourceId),
  saveEmbeddedBrowserCapturedResourceForRenderer, tabId => {
    const owner = tabOwners.get(tabId)
    return owner && options.getLocale?.(owner)
  }, getLastCommittedUrl)
  const { handleOpenResource, handleExportResource, handleReadResource } = pageResources

  const { processMediaSelection, transcodeEmbeddedBrowserCapturedResourceForRenderer } = createCaptureMedia({
    getRuntime: getCaptureRuntime, tabOwners, frames: captureFrames, output: captureOutput,
  })

  const manifestHost = {
    capture: getCaptureRuntime,
    capturedFetch: createEmbeddedBrowserCapturedResourceFetch,
    getStore: getEmbeddedBrowserStagedOutputLeaseStore,
    resolvePath: resolveEmbeddedBrowserOutputPath,
    sendTaskEvent,
  }
  const {
    embeddedBrowserHlsSessionOwner, embeddedBrowserHlsHostLifecycle, hlsPreviews, clearEmbeddedBrowserHlsRetrySessions,
    openHlsPreview, inspectEmbeddedBrowserHlsSelection, runQuickHlsSave, saveCapturedHlsResource,
    downloadEmbeddedBrowserHlsResource, downloadEmbeddedBrowserHlsTracksResource,
    handleEmbeddedBrowserHlsPlanDownload, retryEmbeddedBrowserHlsPlanFailedFragments,
    startEmbeddedBrowserHlsRecordingResource, stopEmbeddedBrowserHlsRecordingResource, discardEmbeddedBrowserHlsRecordingResource,
  } = createHlsOperations(manifestHost, { tabOwners, uploads: captureStreamUploads, forgetDownload }, {
    readResource: handleReadResource,
    getPageUrl: tabId => getEmbeddedBrowserView(tabId)?.webContents.getURL(),
  })
  const {
    embeddedBrowserDashSessionOwner, embeddedBrowserDashHostLifecycle, downloadEmbeddedBrowserMpdResource,
    downloadEmbeddedBrowserMpdPlanResource, startEmbeddedBrowserDashRecordingResource,
    stopEmbeddedBrowserDashRecordingResource, discardEmbeddedBrowserDashRecordingResource,
  } = createDashOperations(manifestHost)

  const captureDelivery = createCaptureDelivery({
    getRuntime: getCaptureRuntime, captureStreamUploads, emitEmbeddedBrowserDownload, output: captureOutput,
    forgetDownload, saveEmbeddedBrowserCapturedResourceForRenderer,
    saveQuickHls: (tabId, payload, output, mode) =>
      runQuickHlsSave(tabId, payload.requestId, () => saveCapturedHlsResource(tabId, payload, output, mode)),
  })
  const { downloadEmbeddedBrowserDirectFile, saveCapturedResourceToDestination } = captureDelivery

  const captureModes = createCaptureModes(getCaptureRuntime, tabs.capturePage, bufferedPlayers, {
    pendingMseWrites,
    hasStreamWork,
    hasDocumentWork,
  })
  const {
    getEmbeddedBrowserCaptureSnapshot, setEmbeddedBrowserCaptureMode, changeResourceCaptureMode,
    tryInstallEmbeddedBrowserResourceProbe, setCaptureFeature, reloadWithDeepSearch, clearEmbeddedBrowserCaptureResources,
  } = captureModes

  const handleStagePageDrag = createPageDrag(
    sender => viewHosts.activeTab(resolveBrowserHost(sender)) || undefined,
    ownsTab,
    getEmbeddedBrowserView, getCaptureRuntime,
  )

  const {
    handleOpenTab, handleActivateTab, handleNavigate, handleOpenMappedFile,
    handleClearCacheAndReload, handleResetPageStorageAndReload, handleGoBack, handleGoForward,
  } = createEmbeddedBrowserNavigation(tabs.navigation, {
    getSnapshot: getEmbeddedBrowserCaptureSnapshot,
    setMode: setEmbeddedBrowserCaptureMode,
    startBufferedPlayer,
    installProbe: tryInstallEmbeddedBrowserResourceProbe,
  }, releaseDrops, downloads.matchesNavigation)

  const { configureSession, readSiteSecurity } = createEmbeddedBrowserSessionBridge(tabs.permissions, {
    ensureOutputReady: () => getEmbeddedBrowserStagedOutputLeaseStore().ensureReady(),
    ensureHandoffReady: downloads.ensureReady,
    sweepStale: () => embeddedBrowserMseSpoolStore.sweepStale(),
    protect: id => memorySaver.protect(id),
  })

  function initializeBridges() {
    const browserSession = getEmbeddedBrowserSession()
    initializeEmbeddedBrowserMainBridges({
      emitDownload: emitEmbeddedBrowserDownload,
      resolveTabIdByWebContents: resolveEmbeddedBrowserTabIdByWebContents,
    })
    if (captureRuntime) {
      return
    }
    captureRuntime = createBrowserCaptureRuntime(browserSession, {
      runtime: getCaptureRuntime,
      getView: getEmbeddedBrowserView,
      pageTitle: tabs.pageTitle,
      refreshPlayer: scheduleBufferedPlayerRefresh,
      requestActivity: (id, request, activity) => memorySaver.requestActivity(id, request, activity),
      emitChange: emitEmbeddedBrowserResourceChange,
    }, embeddedBrowserMseSpoolStore, mseQueues, (tabId, settings) =>
      withEmbeddedBrowserView(tabId, async view => {
        const downloaded = await runEmbeddedBrowserMseDownloadTask(tabId, view, settings)
        if (!downloaded) {
          runtimeLogger.warn('embedded browser MSE automatic save produced no output', { tabId, resourceKey: settings.triggerKey })
        }
      }))
  }

  async function closeLibrary(libraryId: number, sender?: Electron.WebContents) {
    downloads.cancelLibrary(libraryId, sender)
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
      readSiteSecurity,
      readSiteCookieCount,
      processMediaSelection,
      history,
      getOwner: sender => resolveBrowserHost(sender)?.webContents ?? null,
      ownsTab,
      ownsLibraryTab: (sender, tabId, libraryId) => {
        const origin = tabOwners.origin(tabId)
        return origin?.sender === sender && origin.libraryId === libraryId
      },
      listActiveDownloads: sender => downloads.listActive(sender, captureDelivery.activeDownloads()),
      keepCaptureUploadQueued: (sender, id) => ownsDownload(sender, id)
        && captureDelivery.renewQueueWait(id),
      stageCaptureStream: (sender, id) => ownsDownload(sender, id) && captureDelivery.stage(id),
      sendCaptureStreamPart: async (sender, ticket) => {
        if (!ownsDownload(sender, ticket?.downloadId)) throw new Error('CAPTURE_STREAM_UNAVAILABLE')
        return captureDelivery.sendStream(ticket)
      },
      sendCaptureUploadParts: async (sender, batch) => {
        if (!ownsDownload(sender, batch?.downloadId)) throw new Error('CAPTURE_STREAM_UNAVAILABLE')
        return captureDelivery.sendParts(batch)
      },
      cancelDownload: async (sender, id) => {
        if (!ownsDownload(sender, id)) return false
        const tabId = captureDelivery.cancel(id)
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
      reload: tabs.capturePage.reload,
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
      ...createBrowserSettingsHandlers({
        getCaptureRuntime,
        getPasswordRevealReason: sender => options.getPasswordRevealReason(sender),
        ownsTab,
        getEmbeddedBrowserView,
      }),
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
    await mseQueues.pending()
    mseQueues.clear()
    await embeddedBrowserMseSpoolStore.dispose()
    libraryDrops.disposeSync()
    openFiles.disposeSync()
    await downloads.flush()
    bufferedPlayers.dispose()
    pageResources.dispose()
    await disposeStagedOutput()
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
