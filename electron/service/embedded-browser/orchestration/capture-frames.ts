import type { WebContentsView, WebFrameMain } from 'electron'
import type { EmbeddedBrowserCatchToolkitStatePayload } from '../../embeddedBrowserCatchToolkitPageBridge'
import { extractEmbeddedBrowserResourceFromPage } from '../../embeddedBrowserResourceActionService'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import type { SavedBufferedTrack } from '../processing/buffered-library-export'
import { EMBEDDED_BROWSER_RESOURCE_INSTALL_ERROR_KEY } from '../../embeddedBrowserResourceProbeScriptTemplate'
import type { EmbeddedBrowserExtractedResourceFile } from '../../embeddedBrowserResourceMergeService'
import { type MseSpoolStore, writeMseSpoolSnapshot } from '../processing/mse-spool'
import type { StagedOutputLeaseStore } from '../processing/staged-output-lease'

export function getEmbeddedBrowserFrameList(view: WebContentsView): WebFrameMain[] {
  const mainFrame = view.webContents.mainFrame
  if (!mainFrame) {
    return []
  }
  return [mainFrame, ...mainFrame.framesInSubtree.filter((frame) => frame !== mainFrame)]
}

export function mergeCatchToolkitStatePayloads(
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

export async function createMissingCatchToolkitProbeState(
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

export async function acknowledgeSavedMseTracks(view: WebContentsView, files: SavedBufferedTrack[], force = false) {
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

export type CaptureFrames = ReturnType<typeof createCaptureFrames>

export function createCaptureFrames({
  getEmbeddedBrowserView, getRuntime, pendingMseWrites, embeddedBrowserMseSpoolStore, getEmbeddedBrowserStagedOutputLeaseStore,
}: {
  getEmbeddedBrowserView: (tabId: string) => WebContentsView | null
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'getMseTrack'> | null
  pendingMseWrites: (tabId: string) => Promise<void> | undefined
  embeddedBrowserMseSpoolStore: Pick<MseSpoolStore, 'get'>
  getEmbeddedBrowserStagedOutputLeaseStore: () => Pick<StagedOutputLeaseStore, 'create' | 'release'>
}) {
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

  async function extractEmbeddedBrowserMseResourceFromFrames(
    tabId: string,
    view: WebContentsView,
    resourceKey: string,
    selection: 'export' | 'original' = 'export',
  ): Promise<EmbeddedBrowserExtractedResourceFile | null> {
    const runtime = getRuntime()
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
        await pendingMseWrites(tabId)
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

  return {
    withEmbeddedBrowserView, extractEmbeddedBrowserMseResourceFromFrames,
    extractEmbeddedBrowserResourceFromFrames, releaseMseSnapshots,
  }
}
