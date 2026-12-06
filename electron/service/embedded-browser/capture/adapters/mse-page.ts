import {
  createMseRuntimeInstallerSource,
  type InstallMseRuntimeInput,
  type MseFlushEvent,
  type MseRuntime,
  type MseStreamSnapshot,
} from '../../cat-catch-port/mse/runtime'
import { createUmpDecoder } from '../../cat-catch-port/ump/decoder'
import { createUmpPageCaptureSource, installUmpPageCapture } from './ump-page'
import { createMsePlayerControl } from './mse-player-control'
import type { PlayerTargetMode } from '../../../embeddedBrowserCatchToolkitPageBridge'

type MsePageToolkitPreferences = {
  autoDownloadOnComplete: boolean
  autoSeekToBufferedEnd: boolean
  muteWhileAutoSeeking?: boolean
  clearCacheOnComplete: boolean
  manualFileName: string
  regexRule: string
  regexWarning: string
  restartAlwaysFromBeginning: boolean
  saveEveryGigabyte: boolean
  selectorRule: string
  selectorWarning: string
  trimExtraMediaHeaders: boolean
}

type MsePageHostProbe = {
  clearCatchMediaCache?: () => boolean
  exportResource?: (resourceKey: string) => boolean
  getCatchToolkitState?: () => Record<string, unknown>
  openResource?: (resourceKey: string) => boolean
  readResource?: (resourceKey: string) => Promise<Record<string, unknown> | null>
  restartCatchMediaCapture?: () => boolean | Promise<boolean>
}

type MsePageScope = typeof globalThis & {
  MediaSource?: InstallMseRuntimeInput['scope']['MediaSource']
}

export type MsePageAdapter = {
  clear: (groupId?: string) => boolean
  clearSavedTracks: (tracks: { resourceKey: string; revision: number }[], force?: boolean) => void
  dispose: () => void
  syncPlayerPreferences: () => void
  exportResource: (resourceKey: string) => boolean
  getState: () => Record<string, unknown>
  isDisposed: () => boolean
  setPlayerTargetMode: (mode: PlayerTargetMode) => boolean
  setCaptureEnabled: (enabled: boolean) => void
  publishTracks: () => void
  readResource: (resourceKey: string) => Promise<Record<string, unknown> | null>
  restart: () => boolean | Promise<boolean>
  runtime: MseRuntime
}

export type InstallMsePageAdapterInput = {
  arrayBufferToBase64: (buffer: ArrayBuffer) => string
  captureYouTube?: boolean
  combineArrayBuffers: (buffers: ArrayBuffer[]) => ArrayBuffer
  document?: Document
  emitCapture: (payload: Record<string, unknown>) => void
  emitControl: (payload: Record<string, unknown>) => void
  guessExtension: (mimeType: string, streamType?: 'audio' | 'video') => string
  hostProbe: MsePageHostProbe
  largeOutputThresholdBytes?: number
  installRuntime: (input: InstallMseRuntimeInput) => MseRuntime
  preferences: MsePageToolkitPreferences
  resolveFileName: () => string
  scope: MsePageScope
}

/** Thin page adapter for the fixed Cat Catch MSE runtime. */
export function installMsePageAdapter(
  input: InstallMsePageAdapterInput,
  createPlayerControl = createMsePlayerControl,
  createUmpCapture = installUmpPageCapture,
  createDecoder = createUmpDecoder,
): MsePageAdapter {
  const adapterSentinel = '__OMNIFLOW_CAT_CATCH_MSE_PAGE_ADAPTER_V1__'
  // Keep each console relay small enough to serialize within a frame during playback.
  const flushThresholdBytes = 512 * 1024
  const largeOutputThresholdBytes = Number.isFinite(Number(input.largeOutputThresholdBytes))
    && Number(input.largeOutputThresholdBytes) > 0
    ? Math.floor(Number(input.largeOutputThresholdBytes))
    : 1024 * 1024 * 1024
  const scopeRecord = input.scope as unknown as Record<string, unknown>
  const current = scopeRecord[adapterSentinel] as MsePageAdapter | undefined
  if (current && !current.isDisposed()) return current

  const blobUrls = new Map<string, string>()
  const lastReports = new Map<string, { bufferCount: number; mseComplete: boolean; totalBytes: number }>()
  let disposed = false
  let lastAppendAt = 0
  let lastError = ''
  let captureEnabled = true
  const checkpointByGroup = new Map<string, number>()
  const pendingCuts = new Set<string>()
  const spooled = new Map<string, { size: number; revision: number }>()
  const lastFlushSizes = new Map<string, number>()
  const playerControl = createPlayerControl(input.scope, input.document, input.preferences, () => {
    if (captureEnabled && !disposed) input.emitControl({ event: 'mse-player-change' })
  })

  const createResourceKey = (streamId: string) => `mse-stream:${streamId}`
  const resolveStreamId = (resourceKey: string) => {
    const normalized = String(resourceKey || '')
    return normalized.startsWith('mse-stream:')
      ? normalized.slice('mse-stream:'.length)
      : ''
  }
  const streamFileName = (stream: Pick<MseStreamSnapshot, 'mimeType' | 'streamType' | 'part'>) => {
    const suffix = stream.streamType ? `-${stream.streamType}` : ''
    const part = stream.part > 1 || input.preferences.saveEveryGigabyte ? `-part${String(stream.part).padStart(2, '0')}` : ''
    return `${input.resolveFileName()}${part}${suffix}.${input.guessExtension(stream.mimeType, stream.streamType)}`
  }
  const revokeBlobUrl = (streamId: string) => {
    const blobUrl = blobUrls.get(streamId)
    if (!blobUrl) return
    blobUrls.delete(streamId)
    try {
      input.scope.URL.revokeObjectURL(blobUrl)
    } catch {
      // The document may already have released its URL registry.
    }
  }
  const emitStream = (stream: MseStreamSnapshot) => {
    input.emitCapture({
      contentLength: stream.totalBytes,
      ext: input.guessExtension(stream.mimeType, stream.streamType),
      kind: 'media',
      mimeType: stream.mimeType,
      mseComplete: stream.mseComplete,
      mseGroupId: stream.mseGroupId,
      resourceKey: createResourceKey(stream.streamId),
      resourceType: 'mse-stream',
      source: 'probe',
      streamType: stream.streamType,
      url: blobUrls.get(stream.streamId) || `mse://capturing/${stream.streamId}`,
    })
  }
  const shouldReport = (stream: MseStreamSnapshot) => {
    const previous = lastReports.get(stream.streamId)
    return !previous
      || stream.mseComplete !== previous.mseComplete
      || stream.bufferCount <= 3
      || stream.bufferCount - previous.bufferCount >= 8
      || stream.totalBytes - previous.totalBytes >= 512 * 1024
  }
  const reportStream = (stream: MseStreamSnapshot, force = false) => {
    if (!force && !shouldReport(stream)) return
    lastReports.set(stream.streamId, {
      bufferCount: stream.bufferCount,
      mseComplete: stream.mseComplete,
      totalBytes: stream.totalBytes,
    })
    emitStream(stream)
  }
  const flushToMain = (event: MseFlushEvent) => {
    const chunks = event.chunks
    const combined = chunks.length === 1 ? chunks[0] : input.combineArrayBuffers(chunks)
    if (!combined?.byteLength) return false
    const metadata = {
      capturedAt: Date.now(),
      event: 'mse-flush',
      mseRevision: event.revision,
      fileName: streamFileName(event),
      mimeType: event.mimeType,
      resourceKey: createResourceKey(event.streamId),
      streamType: event.streamType,
    }
    for (let offset = 0; offset < combined.byteLength; offset += flushThresholdBytes) {
      const part = combined.byteLength <= flushThresholdBytes ? combined : combined.slice(offset, offset + flushThresholdBytes)
      input.emitControl({ ...metadata, spoolOffset: event.flushedBytes + offset, base64: input.arrayBufferToBase64(part) })
    }
    spooled.set(event.streamId, {
      size: event.flushedBytes + combined.byteLength,
      revision: event.revision,
    })
    return true
  }

  function maybeEmitLargeOutputSave(stream: MseStreamSnapshot) {
    if (stream.mseComplete || !input.preferences.saveEveryGigabyte || !stream.flushedBytes || lastFlushSizes.get(stream.streamId) === stream.flushedBytes) return
    lastFlushSizes.set(stream.streamId, stream.flushedBytes)
    const group = runtime.getSnapshot().streams.filter(item => item.mseGroupId === stream.mseGroupId)
    const groupBytes = group.reduce((sum, item) => sum + item.totalBytes, 0)
    const checkpoint = Math.floor(groupBytes / largeOutputThresholdBytes)
    if (checkpoint <= (checkpointByGroup.get(stream.mseGroupId) || 0)) return
    checkpointByGroup.set(stream.mseGroupId, checkpoint)
    if (group.length === 1 && stream.splitCandidate) pendingCuts.add(stream.mseGroupId)
    else emitCheckpoint(stream, checkpoint)
  }
  function emitCheckpoint(stream: MseStreamSnapshot, checkpoint?: number) {
    input.emitControl({
      event: 'mse-save', resourceKey: createResourceKey(stream.streamId), streamType: stream.streamType,
      ...(checkpoint ? { checkpoint } : {}),
    })
  }

  const runtime: MseRuntime = input.installRuntime({
    flushThresholdBytes,
    isCaptureEnabled: () => captureEnabled,
    periodicSplitsEnabled: () => input.preferences.saveEveryGigabyte,
    onBeforeAppend(stream, chunk) {
      if (!pendingCuts.delete(stream.mseGroupId)) return
      const sealed = runtime.sealGroup(stream.mseGroupId, chunk)
      emitCheckpoint(stream, sealed ? undefined : checkpointByGroup.get(stream.mseGroupId))
      if (sealed) checkpointByGroup.delete(stream.mseGroupId)
    },
    onComplete: ({ streamIds }) => {
      const tracks = runtime.getSnapshot().streams.filter(stream => streamIds.includes(stream.streamId))
      const first = tracks[0]
      if (!first) return
      pendingCuts.delete(first.mseGroupId)
      for (const stream of tracks) reportStream(stream, true)
      if (input.preferences.autoDownloadOnComplete || input.preferences.saveEveryGigabyte) {
        input.emitControl({
          event: input.preferences.saveEveryGigabyte ? 'mse-save' : 'mse-complete',
          resourceKey: createResourceKey(first.streamId),
        })
      }
    },
    onError: (error) => {
      lastError = error instanceof Error ? error.message : String(error)
    },
    onFlush: flushToMain,
    onReset: (event) => {
      spooled.delete(event.streamId)
      lastFlushSizes.delete(event.streamId)
      lastReports.delete(event.streamId)
      revokeBlobUrl(event.streamId)
      input.emitControl({
        capturedAt: Date.now(),
        event: 'mse-reset',
        removed: event.removed,
        resourceKey: createResourceKey(event.streamId),
      })
    },
    onStreamChanged: (stream) => {
      if (stream.bufferCount > (lastReports.get(stream.streamId)?.bufferCount || 0)) {
        lastAppendAt = Date.now()
        revokeBlobUrl(stream.streamId)
      }
      reportStream(stream)
      maybeEmitLargeOutputSave(stream)
    },
    scope: {
      ArrayBuffer: input.scope.ArrayBuffer,
      MediaSource: input.scope.MediaSource,
      SourceBuffer: input.scope.SourceBuffer,
      Uint8Array: input.scope.Uint8Array,
    },
  })

  const ump = createUmpCapture({ ...input, observeResponses: input.captureYouTube === true, createDecoder })
  const getStream = (streamId: string) => (
    runtime.getSnapshot().streams.find(stream => stream.streamId === streamId) || null
  )
  const buildState = () => {
    const snapshot = runtime.getSnapshot()
    const sortedStreams = [...snapshot.streams, ...ump.summaries()].sort((left, right) => (
      right.totalBytes - left.totalBytes || left.streamId.localeCompare(right.streamId)
    ))
    const primaryStream = sortedStreams[0]
    const singleGroup = sortedStreams.every(stream => stream.mseGroupId === primaryStream?.mseGroupId)
    const audioTracks = sortedStreams.filter(stream => stream.streamType === 'audio')
    const videoTracks = sortedStreams.filter(stream => stream.streamType === 'video')
    const unambiguous = singleGroup && audioTracks.length + videoTracks.length === sortedStreams.length
      && audioTracks.length <= 1 && videoTracks.length <= 1
    const audioStream = unambiguous ? audioTracks[0] : undefined
    const videoStream = unambiguous ? videoTracks[0] : undefined
    return {
      audioResourceKey: audioStream ? createResourceKey(audioStream.streamId) : '',
      audioSizeBytes: audioStream?.totalBytes || 0,
      autoDownloadOnComplete: input.preferences.autoDownloadOnComplete,
      autoSeekToBufferedEnd: input.preferences.autoSeekToBufferedEnd,
      muteWhileAutoSeeking: input.preferences.muteWhileAutoSeeking !== false,
      ...playerControl.getState(),
      capturedMediaSizeBytes: sortedStreams.reduce((sum, stream) => sum + stream.totalBytes, 0),
      clearCacheOnComplete: input.preferences.clearCacheOnComplete,
      currentFileName: input.resolveFileName(),
      diagnostics: {
        appendBufferCount: snapshot.appendBufferCount,
        frameUrl: String(input.scope.location?.href || ''),
        hookErrors: lastError ? 1 : 0,
        installedAt: Number((input.hostProbe as { installedAt?: number }).installedAt || Date.now()),
        lastAppendAt,
        lastError,
        mediaSourceAvailable: typeof input.scope.MediaSource !== 'undefined',
        mediaSourceHooked: Boolean(runtime.nativeAddSourceBuffer),
        sourceBufferCount: snapshot.sourceBufferCount,
      },
      isCaptureComplete: sortedStreams.length > 0 && sortedStreams.every(stream => stream.mseComplete),
      manualFileName: input.preferences.manualFileName,
      primaryResourceKey: primaryStream ? createResourceKey(primaryStream.streamId) : '',
      regexWarning: input.preferences.regexWarning,
      regexRule: input.preferences.regexRule,
      restartAlwaysFromBeginning: input.preferences.restartAlwaysFromBeginning,
      saveEveryGigabyte: input.preferences.saveEveryGigabyte,
      selectorWarning: input.preferences.selectorWarning,
      selectorRule: input.preferences.selectorRule,
      streamCount: sortedStreams.length,
      trimExtraMediaHeaders: input.preferences.trimExtraMediaHeaders,
      videoResourceKey: videoStream ? createResourceKey(videoStream.streamId) : '',
      videoSizeBytes: videoStream?.totalBytes || 0,
    }
  }
  const createBlobUrl = (streamId: string) => {
    revokeBlobUrl(streamId)
    const stream = getStream(streamId)
    const buffers = runtime.readStream(streamId)
    if (!stream || !buffers?.length || stream.flushedBytes > 0) return ''
    const original = new input.scope.Blob(buffers, { type: stream.mimeType })
    const selected = input.preferences.trimExtraMediaHeaders && stream.lastHeaderOffset
      ? original.slice(stream.lastHeaderOffset, undefined, stream.mimeType) : original
    const blobUrl = input.scope.URL.createObjectURL(selected)
    blobUrls.set(streamId, blobUrl)
    reportStream(stream, true)
    return blobUrl
  }
  const readResource = async (resourceKey: string) => {
    if (resourceKey.startsWith('mse-stream:ump-')) return ump.read(resourceKey)
    const streamId = resolveStreamId(resourceKey)
    const stream = getStream(streamId)
    const buffers = runtime.readStream(streamId)
    if (!stream || !buffers || (!buffers.length && !stream.flushedBytes)) return null
    const combined = buffers.length ? input.combineArrayBuffers(buffers) : null
    const prefix = spooled.get(streamId)
    return {
      base64: combined ? input.arrayBufferToBase64(combined) : '',
      mseRevision: stream.revision,
      spoolBytes: prefix?.size || 0,
      spoolRevision: prefix?.revision,
      mseReinitialized: stream.lastHeaderOffset > 0,
      mseExportOffset: input.preferences.trimExtraMediaHeaders ? stream.lastHeaderOffset : 0,
      fileName: streamFileName(stream),
      mimeType: stream.mimeType,
      resourceKey,
      streamType: stream.streamType,
    }
  }
  const exportResource = (resourceKey: string) => {
    if (!input.document) return false
    const streamId = resolveStreamId(resourceKey)
    const stream = getStream(streamId)
    const blobUrl = createBlobUrl(streamId)
    if (!stream || !blobUrl) return false
    const anchor = input.document.createElement('a')
    anchor.href = blobUrl
    anchor.download = streamFileName(stream)
    anchor.click()
    anchor.remove()
    return true
  }
  const clear = (groupId?: string) => {
    const tracks = runtime.getSnapshot().streams.filter(track => !groupId || track.mseGroupId === groupId)
    for (const track of tracks) {
      pendingCuts.delete(track.mseGroupId)
      checkpointByGroup.delete(track.mseGroupId)
      runtime.clearSaved(track.streamId, track.revision)
    }
    return ump.clear(groupId) || tracks.length > 0
  }
  const adapter: MsePageAdapter = {
    clear,
    clearSavedTracks(tracks, force) {
      if (!force && !input.preferences.clearCacheOnComplete) return
      for (const track of tracks) {
        ump.clearSaved(track.resourceKey, track.revision)
        const stream = getStream(resolveStreamId(track.resourceKey))
        if (!stream || !runtime.clearSaved(stream.streamId, track.revision)) continue
        if (!runtime.getSnapshot().streams.some(item => item.mseGroupId === stream.mseGroupId)) {
          pendingCuts.delete(stream.mseGroupId)
          checkpointByGroup.delete(stream.mseGroupId)
        }
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      captureEnabled = false
      playerControl.setEnabled(false)
      for (const streamId of blobUrls.keys()) revokeBlobUrl(streamId)
      ump.dispose()
      runtime.dispose()
      if (scopeRecord[adapterSentinel] === adapter) delete scopeRecord[adapterSentinel]
    },
    syncPlayerPreferences: () => { if (captureEnabled) playerControl.syncPreferences() },
    exportResource,
    getState: buildState,
    publishTracks() {
      ump.publish()
      for (const stream of runtime.getSnapshot().streams) reportStream(stream, true)
    },
    isDisposed: () => disposed,
    setPlayerTargetMode: mode => (mode === 'off' || (captureEnabled && !disposed)) && playerControl.setMode(mode),
    setCaptureEnabled(enabled) {
      if (disposed) return
      if (captureEnabled === enabled) {
        if (enabled) playerControl.syncPreferences()
        return
      }
      captureEnabled = enabled
      ump.setEnabled(enabled)
      playerControl.setEnabled(enabled)
      if (!enabled) {
        // Publish the last few appends even when they fell below the regular update threshold.
        adapter.publishTracks()
      }
    },
    readResource,
    restart: () => captureEnabled && playerControl.restart(),
    runtime,
  }
  Object.defineProperty(scopeRecord, adapterSentinel, {
    configurable: true,
    value: adapter,
  })
  return adapter
}

export function createMsePageAdapterBodySource() {
  return [
    createUmpPageCaptureSource(),
    `const createMsePlayerControl = (${createMsePlayerControl.toString()});`,
    `const installMseRuntime = ${createMseRuntimeInstallerSource()};`,
    `const installMsePageAdapter = (${installMsePageAdapter.toString()});`,
    'const msePageAdapter = installMsePageAdapter({',
    '  captureYouTube: youtubePlayerDocument,',
    '  arrayBufferToBase64,',
    '  combineArrayBuffers,',
    "  document: typeof document === 'undefined' ? undefined : document,",
    '  emitCapture: emit,',
    '  emitControl: emitProbeConsolePayload,',
    '  guessExtension: guessExtensionFromMimeType,',
    '  hostProbe: globalScope.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__,',
    '  installRuntime: installMseRuntime,',
    '  preferences: catchToolkitProjection,',
    '  resolveFileName: resolveMseCaptureFileName,',
    '  scope: globalScope,',
    '}, createMsePlayerControl, installUmpPageCapture, createUmpDecoder);',
  ].join('\n')
}
