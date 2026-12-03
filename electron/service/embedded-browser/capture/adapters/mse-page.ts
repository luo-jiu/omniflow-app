import {
  createMseRuntimeInstallerSource,
  type InstallMseRuntimeInput,
  type MseFlushEvent,
  type MseRuntime,
  type MseStreamSnapshot,
} from '../../cat-catch-port/mse/runtime'

type MsePageToolkitPreferences = {
  autoDownloadOnComplete: boolean
  autoSeekToBufferedEnd: boolean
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
  restartCatchMediaCapture?: () => boolean
}

type MsePageScope = typeof globalThis & {
  MediaSource?: InstallMseRuntimeInput['scope']['MediaSource']
}

export type MsePageAdapter = {
  clear: (groupId?: string) => boolean
  clearSavedTracks: (tracks: { resourceKey: string; revision: number }[], force?: boolean) => void
  dispose: () => void
  ensureTrackedMediaObserver: () => void
  exportResource: (resourceKey: string) => boolean
  getState: () => Record<string, unknown>
  isDisposed: () => boolean
  setCaptureEnabled: (enabled: boolean) => void
  publishTracks: () => void
  readResource: (resourceKey: string) => Promise<Record<string, unknown> | null>
  restart: () => boolean
  runtime: MseRuntime
}

export type InstallMsePageAdapterInput = {
  arrayBufferToBase64: (buffer: ArrayBuffer) => string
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
export function installMsePageAdapter(input: InstallMsePageAdapterInput): MsePageAdapter {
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
  const restartTimers = new Map<HTMLMediaElement, {
    expiryTimer: ReturnType<typeof input.scope.setTimeout>
    pollTimer: ReturnType<typeof input.scope.setInterval>
  }>()
  const trackedMediaElements = new WeakSet<HTMLMediaElement>()
  const restartedMediaElements = new WeakSet<HTMLMediaElement>()
  let disposed = false
  let lastAppendAt = 0
  let lastError = ''
  let captureEnabled = true
  const checkpointByGroup = new Map<string, number>()
  const pendingCuts = new Set<string>()
  const spooled = new Map<string, { size: number; revision: number }>()
  const lastFlushSizes = new Map<string, number>()
  let observer: MutationObserver | null = null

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
  const getBytes = (chunk: ArrayBuffer) => new input.scope.Uint8Array(chunk)
  const isHeaderChunk = (chunk: ArrayBuffer) => {
    const data = getBytes(chunk)
    return (
      data.length > 8
      && data[4] === 0x66
      && data[5] === 0x74
      && data[6] === 0x79
      && data[7] === 0x70
    ) || (
      data.length > 4
      && data[0] === 0x1A
      && data[1] === 0x45
      && data[2] === 0xDF
      && data[3] === 0xA3
    )
  }
  const normalizeBuffers = (buffers: ArrayBuffer[]) => {
    if (!input.preferences.trimExtraMediaHeaders || buffers.length <= 1) return buffers
    let lastHeaderIndex = -1
    buffers.forEach((chunk, index) => {
      if (isHeaderChunk(chunk)) lastHeaderIndex = index
    })
    return lastHeaderIndex > 0 ? buffers.slice(lastHeaderIndex) : buffers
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
    const chunks = normalizeBuffers(event.chunks)
    const combined = chunks.length === 1 ? chunks[0] : input.combineArrayBuffers(chunks)
    if (!combined?.byteLength) return false
    const trimBeforeHeader = input.preferences.trimExtraMediaHeaders && event.chunks.some(isHeaderChunk)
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
      input.emitControl({ ...metadata, base64: input.arrayBufferToBase64(part), trimBeforeHeader: offset === 0 && trimBeforeHeader })
    }
    spooled.set(event.streamId, {
      size: (trimBeforeHeader ? 0 : spooled.get(event.streamId)?.size || 0) + combined.byteLength,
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

  const getStream = (streamId: string) => (
    runtime.getSnapshot().streams.find(stream => stream.streamId === streamId) || null
  )
  const buildState = () => {
    const snapshot = runtime.getSnapshot()
    const sortedStreams = [...snapshot.streams].sort((left, right) => (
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
      capturedMediaSizeBytes: snapshot.totalBytes,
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
      isCaptureComplete: snapshot.isComplete,
      manualFileName: input.preferences.manualFileName,
      primaryResourceKey: primaryStream ? createResourceKey(primaryStream.streamId) : '',
      regexWarning: input.preferences.regexWarning,
      regexRule: input.preferences.regexRule,
      restartAlwaysFromBeginning: input.preferences.restartAlwaysFromBeginning,
      saveEveryGigabyte: input.preferences.saveEveryGigabyte,
      selectorWarning: input.preferences.selectorWarning,
      selectorRule: input.preferences.selectorRule,
      streamCount: snapshot.streamCount,
      trimExtraMediaHeaders: input.preferences.trimExtraMediaHeaders,
      videoResourceKey: videoStream ? createResourceKey(videoStream.streamId) : '',
      videoSizeBytes: videoStream?.totalBytes || 0,
    }
  }
  const createBlobUrl = (streamId: string) => {
    const currentUrl = blobUrls.get(streamId)
    if (currentUrl) return currentUrl
    const stream = getStream(streamId)
    const buffers = runtime.readStream(streamId)
    if (!stream || !buffers?.length || stream.flushedBytes > 0) return ''
    const blobUrl = input.scope.URL.createObjectURL(new input.scope.Blob(
      normalizeBuffers(buffers),
      { type: stream.mimeType },
    ))
    blobUrls.set(streamId, blobUrl)
    reportStream(stream, true)
    return blobUrl
  }
  const readResource = async (resourceKey: string) => {
    const streamId = resolveStreamId(resourceKey)
    const stream = getStream(streamId)
    const buffers = runtime.readStream(streamId)
    if (!stream || !buffers || (!buffers.length && !stream.flushedBytes)) return null
    const combined = buffers.length ? input.combineArrayBuffers(normalizeBuffers(buffers)) : null
    const prefix = input.preferences.trimExtraMediaHeaders && buffers.some(isHeaderChunk) ? undefined : spooled.get(streamId)
    return {
      base64: combined ? input.arrayBufferToBase64(combined) : '',
      mseRevision: stream.revision,
      spoolBytes: prefix?.size || 0,
      spoolRevision: prefix?.revision,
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
  const clearRestartTimer = (element: HTMLMediaElement) => {
    const timers = restartTimers.get(element)
    if (!timers) return
    input.scope.clearInterval(timers.pollTimer)
    input.scope.clearTimeout(timers.expiryTimer)
    restartTimers.delete(element)
  }
  const resetMediaElementForCapture = (element: HTMLMediaElement) => {
    if (!captureEnabled || !input.preferences.restartAlwaysFromBeginning || restartedMediaElements.has(element)) return
    restartedMediaElements.add(element)
    clearRestartTimer(element)
    try {
      element.currentTime = 0
    } catch {
      // Some page-owned media elements reject programmatic seeking.
    }
  }
  const clear = (groupId?: string) => {
    const tracks = runtime.getSnapshot().streams.filter(track => !groupId || track.mseGroupId === groupId)
    for (const track of tracks) {
      pendingCuts.delete(track.mseGroupId)
      checkpointByGroup.delete(track.mseGroupId)
      runtime.clearSaved(track.streamId, track.revision)
    }
    return tracks.length > 0
  }
  const attachMediaElement = (element: HTMLMediaElement) => {
    if (!input.preferences.restartAlwaysFromBeginning) return
    const pollTimer = input.scope.setInterval(() => {
      if (!element.paused) resetMediaElementForCapture(element)
    }, 500)
    const expiryTimer = input.scope.setTimeout(() => {
      clearRestartTimer(element)
    }, 5000)
    restartTimers.set(element, { expiryTimer, pollTimer })
    element.addEventListener('play', () => {
      resetMediaElementForCapture(element)
    }, { once: true })
  }
  const attachProgressObserver = (element: HTMLMediaElement) => {
    element.addEventListener('progress', () => {
      if (!captureEnabled || !input.preferences.autoSeekToBufferedEnd) return
      try {
        if (!element.buffered?.length) return
        const bufferedEnd = element.buffered.end(0)
        const duration = Number.isFinite(element.duration) ? element.duration : 0
        if (duration > 0 && bufferedEnd >= duration) return
        const targetTime = Math.max(bufferedEnd - 5, 0)
        if (Math.abs(element.currentTime - targetTime) > 1) element.currentTime = targetTime
      } catch {
        // Sparse buffer ranges can disappear while they are inspected.
      }
    })
  }
  const attachMediaObservers = (element: HTMLMediaElement) => {
    if (trackedMediaElements.has(element)) return
    trackedMediaElements.add(element)
    attachProgressObserver(element)
    attachMediaElement(element)
  }
  const ensureTrackedMediaObserver = () => {
    if (!captureEnabled || !input.document || observer || typeof input.scope.MutationObserver === 'undefined') return
    input.document.querySelectorAll('video, audio').forEach((node) => {
      if (node instanceof input.scope.HTMLMediaElement) attachMediaObservers(node)
    })
    const target = input.document.body || input.document.documentElement
    if (!target) return
    observer = new input.scope.MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof input.scope.Element)) continue
          if (node instanceof input.scope.HTMLMediaElement) attachMediaObservers(node)
          node.querySelectorAll('video, audio').forEach((child) => {
            if (child instanceof input.scope.HTMLMediaElement) attachMediaObservers(child)
          })
        }
      }
    })
    observer.observe(target, { childList: true, subtree: true })
  }
  const restart = () => {
    if (!captureEnabled || !input.document) return false
    let restarted = false
    input.document.querySelectorAll('video, audio').forEach((node) => {
      if (!(node instanceof input.scope.HTMLMediaElement)) return
      try {
        node.currentTime = 0
        if (!restarted) clear()
        restarted = true
        void node.play().catch(() => undefined)
      } catch {
        // Ignore elements that cannot be controlled by the page runtime.
      }
    })
    return restarted
  }

  const adapter: MsePageAdapter = {
    clear,
    clearSavedTracks(tracks, force) {
      if (!force && !input.preferences.clearCacheOnComplete) return
      for (const track of tracks) {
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
      observer?.disconnect()
      observer = null
      for (const element of restartTimers.keys()) clearRestartTimer(element)
      for (const streamId of blobUrls.keys()) revokeBlobUrl(streamId)
      runtime.dispose()
      if (scopeRecord[adapterSentinel] === adapter) delete scopeRecord[adapterSentinel]
    },
    ensureTrackedMediaObserver,
    exportResource,
    getState: buildState,
    publishTracks() {
      for (const stream of runtime.getSnapshot().streams) reportStream(stream, true)
    },
    isDisposed: () => disposed,
    setCaptureEnabled(enabled) {
      if (disposed || captureEnabled === enabled) return
      captureEnabled = enabled
      if (enabled) {
        ensureTrackedMediaObserver()
      } else {
        // Publish the last few appends even when they fell below the regular update threshold.
        adapter.publishTracks()
        observer?.disconnect()
        observer = null
        for (const element of restartTimers.keys()) clearRestartTimer(element)
      }
    },
    readResource,
    restart,
    runtime,
  }
  ensureTrackedMediaObserver()
  Object.defineProperty(scopeRecord, adapterSentinel, {
    configurable: true,
    value: adapter,
  })
  return adapter
}

export function createMsePageAdapterBodySource() {
  return [
    `const installMseRuntime = ${createMseRuntimeInstallerSource()};`,
    `const installMsePageAdapter = (${installMsePageAdapter.toString()});`,
    'const msePageAdapter = installMsePageAdapter({',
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
    '});',
  ].join('\n')
}
