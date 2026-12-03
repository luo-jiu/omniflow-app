/**
 * Ported from xifangczy/cat-catch@2cb981d7c2f4614732edccc167c4b5793d1cb138
 * catch-script/catch.js#proxyMediaSourceMethods/clearCache.
 *
 * The port owns MediaSource observation and Cat Catch's per-track reset
 * semantics. Page transport, filenames, DOM actions, and Electron spool files
 * remain adapter concerns.
 */

export type MseStreamType = 'audio' | 'video'

type MseSourceBuffer = {
  appendBuffer: (value: AllowSharedBufferSource) => unknown
}

type MseMediaSource = object

type MseMediaSourceConstructor = {
  prototype: {
    addSourceBuffer?: (mimeType: string) => MseSourceBuffer
    endOfStream?: (...argumentsList: unknown[]) => unknown
  }
}

export type MseRuntimeScope = {
  ArrayBuffer: typeof ArrayBuffer
  SourceBuffer?: { prototype: MseSourceBuffer }
  MediaSource?: MseMediaSourceConstructor
  Uint8Array: typeof Uint8Array
}

export type MseStreamSnapshot = {
  lastHeaderOffset: number
  mseComplete: boolean
  mseGroupId: string
  part: number
  splitCandidate: boolean
  revision: number
  bufferCount: number
  flushedBytes: number
  mimeType: string
  retainedBytes: number
  streamId: string
  streamType?: MseStreamType
  totalBytes: number
}

export type MseRuntimeSnapshot = {
  appendBufferCount: number
  isComplete: boolean
  retainedBytes: number
  sourceBufferCount: number
  streamCount: number
  streams: MseStreamSnapshot[]
  totalBytes: number
}

export type MseFlushEvent = MseStreamSnapshot & {
  chunks: ArrayBuffer[]
}

export type MseResetEvent = Pick<
  MseStreamSnapshot,
  'mimeType' | 'streamId' | 'streamType'
> & { removed: boolean }

export type MseCompleteEvent = {
  streamIds: string[]
}

export type InstallMseRuntimeInput = {
  createStreamId?: () => string
  flushThresholdBytes?: number
  isCaptureEnabled?: () => boolean
  maxInitialRetentionBytes?: number
  maxStreamCount?: number
  periodicSplitsEnabled?: () => boolean
  onBeforeAppend?: (stream: MseStreamSnapshot, chunk: ArrayBuffer) => void
  onComplete?: (event: MseCompleteEvent) => void
  onError?: (error: unknown) => void
  onFlush?: (event: MseFlushEvent) => boolean | void
  onReset?: (event: MseResetEvent) => void
  onStreamChanged?: (stream: MseStreamSnapshot) => void
  scope: MseRuntimeScope
}

export type MseRuntime = {
  clear: (groupId?: string) => boolean
  clearSaved: (streamId: string, revision: number) => boolean
  sealGroup: (groupId: string, nextChunk: ArrayBuffer) => boolean
  dispose: () => void
  flush: () => number
  getSnapshot: () => MseRuntimeSnapshot
  isDisposed: () => boolean
  nativeAddSourceBuffer?: MseMediaSourceConstructor['prototype']['addSourceBuffer']
  nativeEndOfStream?: MseMediaSourceConstructor['prototype']['endOfStream']
  readStream: (streamId: string) => ArrayBuffer[] | null
}

type TrackBinding = {
  group: { id: string; part: number }
  id: string
  mimeType: string
  streamType?: MseStreamType
  init: ArrayBuffer | null
}
type MseStreamState = MseStreamSnapshot & {
  binding: TrackBinding
  buffers: ArrayBuffer[]
  initialBuffer: ArrayBuffer | null
}

export function installMseRuntime(input: InstallMseRuntimeInput): MseRuntime {
  const runtimeSentinel = '__OMNIFLOW_CAT_CATCH_MSE_RUNTIME_V1__'
  const defaultFlushThresholdBytes = 8 * 1024 * 1024
  const defaultMaxInitialRetentionBytes = 8 * 1024 * 1024
  const defaultMaxStreamCount = 64
  const normalizePositiveInteger = (value: unknown, fallback: number) => {
    const number = Number(value)
    return Number.isFinite(number) && number > 0
      ? Math.max(1, Math.floor(number))
      : fallback
  }
  const flushThresholdBytes = normalizePositiveInteger(
    input.flushThresholdBytes,
    defaultFlushThresholdBytes,
  )
  const maxInitialRetentionBytes = normalizePositiveInteger(
    input.maxInitialRetentionBytes,
    defaultMaxInitialRetentionBytes,
  )
  const maxStreamCount = normalizePositiveInteger(
    input.maxStreamCount,
    defaultMaxStreamCount,
  )
  const scopeRecord = input.scope as unknown as Record<string, unknown>
  const current = scopeRecord[runtimeSentinel] as MseRuntime | undefined
  if (current && !current.isDisposed()) return current

  const mediaSourceConstructor = input.scope.MediaSource
  const nativeAddSourceBuffer = mediaSourceConstructor?.prototype?.addSourceBuffer
  const nativeEndOfStream = mediaSourceConstructor?.prototype?.endOfStream
  const streams = new Map<string, MseStreamState>()
  const groups = new WeakMap<MseMediaSource, TrackBinding['group']>()
  const bufferStreams = new WeakMap<MseSourceBuffer, TrackBinding>()
  // A tab may host multiple frames, each with its own page runtime and sequence.
  const namespace = globalThis.crypto?.getRandomValues
    ? Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)), word => word.toString(16).padStart(8, '0')).join('')
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  const sourceBufferPrototype = input.scope.SourceBuffer?.prototype
  const nativeAppendBuffer = sourceBufferPrototype?.appendBuffer
  const capturing = () => !disposed && (!input.isCaptureEnabled || input.isCaptureEnabled())
  let appendBufferCount = 0
  let disposed = false
  let initialRetainedBytes = 0
  let groupSequence = 0
  let retainedBytes = 0
  let revision = 0
  let sequence = 0
  let sourceBufferCount = 0

  const reportError = (error: unknown) => {
    try {
      input.onError?.(error)
    } catch {
      // Observation errors must never alter page playback.
    }
  }
  const cloneChunk = (value: unknown) => {
    if (value instanceof input.scope.ArrayBuffer) {
      return value.slice(0)
    }
    if (input.scope.ArrayBuffer.isView(value)) {
      return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
    }
    return null
  }
  const streamSnapshot = (stream: MseStreamState): MseStreamSnapshot => ({
    revision: stream.revision,
    lastHeaderOffset: stream.lastHeaderOffset,
    part: stream.part,
    splitCandidate: stream.splitCandidate,
    mseComplete: stream.mseComplete,
    mseGroupId: stream.mseGroupId,
    bufferCount: stream.bufferCount,
    flushedBytes: stream.flushedBytes,
    mimeType: stream.mimeType,
    retainedBytes: stream.retainedBytes,
    streamId: stream.streamId,
    streamType: stream.streamType,
    totalBytes: stream.totalBytes,
  })
  const emitStreamChanged = (stream: MseStreamState) => {
    try {
      input.onStreamChanged?.(streamSnapshot(stream))
    } catch (error) {
      reportError(error)
    }
  }
  const getSnapshot = (): MseRuntimeSnapshot => ({
    appendBufferCount,
    isComplete: streams.size > 0 && Array.from(streams.values()).every(stream => stream.mseComplete),
    retainedBytes,
    sourceBufferCount,
    streamCount: streams.size,
    streams: Array.from(streams.values(), streamSnapshot),
    totalBytes: Array.from(streams.values()).reduce(
      (total, stream) => total + stream.totalBytes,
      0,
    ),
  })
  const flushStream = (stream: MseStreamState) => {
    if (stream.buffers.length === 0 || stream.retainedBytes === 0) return 0
    if (typeof input.onFlush !== 'function') return 0
    const event = {
      ...streamSnapshot(stream),
      chunks: stream.buffers.map(chunk => chunk.slice(0)),
    }
    let accepted = false
    try {
      accepted = input.onFlush(event) !== false
    } catch (error) {
      reportError(error)
    }
    if (!accepted) return 0
    const flushedBytes = stream.retainedBytes
    stream.buffers = []
    stream.retainedBytes = 0
    stream.flushedBytes += flushedBytes
    retainedBytes = Math.max(0, retainedBytes - flushedBytes)
    emitStreamChanged(stream)
    return flushedBytes
  }
  const flush = () => {
    let flushedBytes = 0
    for (const stream of streams.values()) {
      flushedBytes += flushStream(stream)
    }
    return flushedBytes
  }
  const readStream = (streamId: string) => {
    const stream = streams.get(String(streamId || ''))
    return stream ? stream.buffers.map(chunk => chunk.slice(0)) : null
  }
  const clear = (groupId?: string, savedId?: string, retire = false) => {
    let cleared = false
    for (const stream of streams.values()) {
      if ((groupId && stream.mseGroupId !== groupId) || (savedId && stream.streamId !== savedId)) continue
      stream.revision = ++revision
      cleared = true
      try {
        input.onReset?.({
          removed: retire || stream.mseComplete,
          mimeType: stream.mimeType,
          streamId: stream.streamId,
          streamType: stream.streamType,
        })
      } catch (error) {
        reportError(error)
      }
      retainedBytes -= stream.retainedBytes
      if (retire || stream.mseComplete) {
        if (stream.binding.id === stream.streamId) stream.binding.id = ''
        streams.delete(stream.streamId)
        initialRetainedBytes -= stream.initialBuffer?.byteLength || 0
        stream.initialBuffer = null
        stream.buffers = []
        continue
      }
      stream.lastHeaderOffset = 0
      stream.buffers = stream.initialBuffer ? [stream.initialBuffer] : []
      stream.bufferCount = stream.buffers.length
      stream.flushedBytes = 0
      stream.retainedBytes = stream.initialBuffer?.byteLength || 0
      stream.totalBytes = stream.retainedBytes
      retainedBytes += stream.retainedBytes
      emitStreamChanged(stream)
    }
    return cleared
  }

  const reopenGroup = (groupId: string) => {
    for (const other of streams.values()) {
      if (other.mseGroupId === groupId && other.mseComplete) {
        other.mseComplete = false
        emitStreamChanged(other)
      }
    }
  }
  const openTrack = (binding: TrackBinding) => {
    if (streams.size >= maxStreamCount) return null
    const streamId = String(input.createStreamId?.() || `${namespace}-t${++sequence}`)
    if (!streamId || streams.has(streamId)) return null
    binding.id = streamId
    const header = binding.init
    const size = header?.byteLength || 0
    const stream: MseStreamState = {
      binding, bufferCount: header ? 1 : 0, buffers: header ? [header] : [],
      flushedBytes: 0, lastHeaderOffset: 0, initialBuffer: header, mimeType: binding.mimeType,
      mseComplete: false, mseGroupId: binding.group.id, retainedBytes: size,
      part: binding.group.part, splitCandidate: false, revision: ++revision, streamId, streamType: binding.streamType, totalBytes: size,
    }
    initialRetainedBytes += size
    retainedBytes += size
    streams.set(streamId, stream)
    return stream
  }
  // Keep only initialization data when the next part starts. The first append
  // can contain both the init boxes and media, notably with fragmented MP4.
  const initializationData = (chunk: ArrayBuffer) => {
    const bytes = new Uint8Array(chunk)
    if (bytes.length < 8) return null
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
      for (let i = 4; i + 3 < bytes.length; i++) {
        if (bytes[i] === 0x1f && bytes[i + 1] === 0x43 && bytes[i + 2] === 0xb6 && bytes[i + 3] === 0x75) return chunk.slice(0, i)
      }
      return chunk
    }
    if (String.fromCharCode(...bytes.subarray(4, 8)) !== 'ftyp') return null
    const view = new DataView(chunk)
    for (let i = 0; i + 8 <= bytes.length;) {
      const length = view.getUint32(i)
      if (length < 8 || i + length > bytes.length) break
      if (String.fromCharCode(...bytes.subarray(i + 4, i + 8)) === 'moov') return i + length === bytes.length ? chunk : chunk.slice(0, i + length)
      i += length
    }
    return null
  }
  type Box = { data: number; end: number; type: string }
  const boxes = (view: DataView, start: number, end: number): Box[] => {
    const entries: Box[] = []
    for (let offset = start; offset < end;) {
      if (offset + 8 > end) return []
      const length = view.getUint32(offset)
      if (length < 8 || offset + length > end) return []
      const type = String.fromCharCode(view.getUint8(offset + 4), view.getUint8(offset + 5), view.getUint8(offset + 6), view.getUint8(offset + 7))
      entries.push({ type, data: offset + 8, end: offset + length })
      offset += length
    }
    return entries
  }
  // A video cut needs an independent first sample and relative addressing.
  // Missing metadata, multiple traf boxes and extended-size boxes are ambiguous.
  const startsIndependentFragment = (chunk: ArrayBuffer, role?: MseStreamType) => {
    const view = new DataView(chunk)
    const top = boxes(view, 0, chunk.byteLength)
    const moof = top.find(box => box.type === 'moof')
    if (!moof || top.some(box => box.end <= moof.data && !['styp', 'sidx', 'emsg', 'prft'].includes(box.type))) return false
    const trafs = boxes(view, moof.data, moof.end).filter(box => box.type === 'traf')
    if (trafs.length !== 1) return false
    const children = boxes(view, trafs[0].data, trafs[0].end)
    const tfhd = children.find(box => box.type === 'tfhd')
    const trun = children.find(box => box.type === 'trun')
    if (!tfhd || tfhd.data + 8 > tfhd.end || !trun || trun.data + 8 > trun.end || !view.getUint32(trun.data + 4)) return false
    const tfFlags = view.getUint32(tfhd.data) & 0xffffff
    if (tfFlags & 1 || !(tfFlags & 0x020000)) return false
    if (role === 'audio') return true
    const trFlags = view.getUint32(trun.data) & 0xffffff
    let pos = trun.data + 8 + (trFlags & 1 ? 4 : 0)
    let flags: number
    if (trFlags & 4) {
      if (pos + 4 > trun.end) return false
      flags = view.getUint32(pos)
    } else if (trFlags & 0x400) {
      pos += (trFlags & 0x100 ? 4 : 0) + (trFlags & 0x200 ? 4 : 0)
      if (pos + 4 > trun.end) return false
      flags = view.getUint32(pos)
    } else {
      pos = tfhd.data + 8 + (tfFlags & 2 ? 4 : 0) + (tfFlags & 8 ? 4 : 0) + (tfFlags & 16 ? 4 : 0)
      if (!(tfFlags & 32) || pos + 4 > tfhd.end) return false
      flags = view.getUint32(pos)
    }
    return !(flags & 0x10000) && ((flags >>> 24) & 3) === 2
  }
  const sealGroup = (groupId: string, nextChunk: ArrayBuffer) => {
    const tracks = [...streams.values()].filter(item => item.mseGroupId === groupId)
    if (tracks.length !== 1 || tracks[0].binding.group.id !== groupId || !tracks[0].splitCandidate
      || !startsIndependentFragment(nextChunk, tracks[0].streamType)) return false
    // Give subsequent native appends separate IDs before notifying the host.
    tracks[0].binding.group.id = `${namespace}-g${++groupSequence}`
    tracks[0].binding.group.part += 1
    for (const track of tracks) {
      if (track.binding.id === track.streamId) track.binding.id = ''
      track.mseComplete = true
      flushStream(track)
      emitStreamChanged(track)
    }
    return true
  }
  const observeAppend = (target: MseSourceBuffer['appendBuffer']) => new Proxy(target, {
    apply(appendTarget, receiver, args) {
      const result = Reflect.apply(appendTarget, receiver, args)
      try {
        if (!capturing()) return result
        const binding = bufferStreams.get(receiver)
        let stream = binding && (streams.get(binding.id) || openTrack(binding))
        if (!stream || !binding) return result
        const chunk = cloneChunk(args[0])
        if (!chunk || !chunk.byteLength) return result
        const periodic = input.periodicSplitsEnabled?.()
        if (periodic) input.onBeforeAppend?.(streamSnapshot(stream), chunk)
        if (binding.id !== stream.streamId) {
          stream = openTrack(binding)
          if (!stream) return result
        }
        if (stream.mseComplete) reopenGroup(stream.mseGroupId)
        if (stream.bufferCount === 1 && !stream.binding.init && stream.initialBuffer && initialRetainedBytes + chunk.byteLength <= maxInitialRetentionBytes) {
          // Some players append ftyp and moov separately.
          const header = new Uint8Array(stream.initialBuffer)
          const next = new Uint8Array(chunk)
          if (header.length >= 8 && String.fromCharCode(...header.subarray(4, 8)) === 'ftyp'
            && next.length >= 8 && String.fromCharCode(...next.subarray(4, 8)) === 'moov') {
            const joined = new Uint8Array(header.length + next.length)
            joined.set(header)
            joined.set(next, header.length)
            stream.binding.init = initializationData(joined.buffer)
          }
        }
        if (!stream.initialBuffer && initialRetainedBytes + chunk.byteLength <= maxInitialRetentionBytes) {
          stream.initialBuffer = chunk
          stream.binding.init = initializationData(chunk)
          initialRetainedBytes += chunk.byteLength
        }
        const prefix = new Uint8Array(chunk, 0, Math.min(chunk.byteLength, 8))
        if (prefix[4] === 0x66 && prefix[5] === 0x74 && prefix[6] === 0x79 && prefix[7] === 0x70
          || prefix[0] === 0x1a && prefix[1] === 0x45 && prefix[2] === 0xdf && prefix[3] === 0xa3) {
          stream.lastHeaderOffset = stream.totalBytes
        }
        stream.splitCandidate = false
        // After a new initialization segment, the first header is no longer
        // guaranteed to describe later fragments. Use cumulative backups.
        if (periodic && !stream.lastHeaderOffset && stream.binding.init && /^(video|audio)\/mp4/i.test(stream.mimeType)) {
          const entries = boxes(new DataView(chunk), 0, chunk.byteLength)
          stream.splitCandidate = entries.length > 0 && entries[entries.length - 1].type === 'mdat'
        }
        stream.revision = ++revision
        stream.buffers.push(chunk)
        stream.bufferCount += 1
        stream.retainedBytes += chunk.byteLength
        stream.totalBytes += chunk.byteLength
        appendBufferCount += 1
        retainedBytes += chunk.byteLength
        emitStreamChanged(stream)
        if (retainedBytes >= flushThresholdBytes) flush()
      } catch (error) {
        reportError(error)
      }
      return result
    },
  })
  const installedAppendBuffer = nativeAppendBuffer && observeAppend(nativeAppendBuffer)
  if (installedAppendBuffer && sourceBufferPrototype) sourceBufferPrototype.appendBuffer = installedAppendBuffer

  let installedAddSourceBuffer: typeof nativeAddSourceBuffer
  let installedEndOfStream: typeof nativeEndOfStream

  if (nativeAddSourceBuffer && mediaSourceConstructor) {
    installedAddSourceBuffer = new Proxy(nativeAddSourceBuffer, {
      apply(target, thisArg, argumentsList) {
        const sourceBuffer = Reflect.apply(target, thisArg, argumentsList) as MseSourceBuffer
        try {
          if (!capturing() || !sourceBuffer || typeof sourceBuffer.appendBuffer !== 'function') return sourceBuffer
          if (streams.size >= maxStreamCount) return sourceBuffer
          const mimeType = String(argumentsList[0] || '').trim()
          const normalizedMimeType = mimeType.split(';')[0]?.trim().toLowerCase() || ''
          const streamType = normalizedMimeType.startsWith('audio/')
            ? 'audio'
            : normalizedMimeType.startsWith('video/')
              ? 'video'
              : undefined
          const mediaSource = thisArg as MseMediaSource
          let group = groups.get(mediaSource)
          if (!group) {
            group = { id: `${namespace}-g${++groupSequence}`, part: 1 }
            groups.set(mediaSource, group)
          } else {
            reopenGroup(group.id)
          }
          const binding: TrackBinding = { group, id: '', init: null, mimeType, streamType }
          const stream = openTrack(binding)
          if (!stream) return sourceBuffer
          sourceBufferCount += 1
          bufferStreams.set(sourceBuffer, binding)
          if (!installedAppendBuffer) sourceBuffer.appendBuffer = observeAppend(sourceBuffer.appendBuffer)
          emitStreamChanged(stream)
        } catch (error) {
          reportError(error)
        }
        return sourceBuffer
      },
    })
    mediaSourceConstructor.prototype.addSourceBuffer = installedAddSourceBuffer
  }

  if (nativeEndOfStream && mediaSourceConstructor) {
    installedEndOfStream = new Proxy(nativeEndOfStream, {
      apply(target, thisArg, argumentsList) {
        const result = Reflect.apply(target, thisArg, argumentsList)
        try {
          if (!capturing() || argumentsList[0]) return result
          const groupId = groups.get(thisArg as MseMediaSource)?.id
          if (!groupId) return result
          const tracks = Array.from(streams.values()).filter(stream => stream.mseGroupId === groupId)
          if (!tracks.length || tracks.every(stream => stream.mseComplete)) return result
          for (const stream of tracks) {
            stream.mseComplete = true
            emitStreamChanged(stream)
          }
          input.onComplete?.({ streamIds: tracks.map(stream => stream.streamId) })
        } catch (error) {
          reportError(error)
        }
        return result
      },
    })
    mediaSourceConstructor.prototype.endOfStream = installedEndOfStream
  }

  const runtime: MseRuntime = {
    clear,
    clearSaved(streamId, savedRevision) {
      const stream = streams.get(streamId)
      return Boolean(stream && stream.revision === savedRevision && clear(undefined, streamId, true))
    },
    sealGroup,
    dispose() {
      if (disposed) return
      disposed = true
      if (sourceBufferPrototype && nativeAppendBuffer && sourceBufferPrototype.appendBuffer === installedAppendBuffer) {
        sourceBufferPrototype.appendBuffer = nativeAppendBuffer
      }
      if (
        mediaSourceConstructor
        && installedAddSourceBuffer
        && mediaSourceConstructor.prototype.addSourceBuffer === installedAddSourceBuffer
      ) {
        mediaSourceConstructor.prototype.addSourceBuffer = nativeAddSourceBuffer
      }
      if (
        mediaSourceConstructor
        && installedEndOfStream
        && mediaSourceConstructor.prototype.endOfStream === installedEndOfStream
      ) {
        mediaSourceConstructor.prototype.endOfStream = nativeEndOfStream
      }
      streams.clear()
      initialRetainedBytes = 0
      retainedBytes = 0
      if (scopeRecord[runtimeSentinel] === runtime) delete scopeRecord[runtimeSentinel]
    },
    flush,
    getSnapshot,
    isDisposed: () => disposed,
    nativeAddSourceBuffer,
    nativeEndOfStream,
    readStream,
  }
  Object.defineProperty(scopeRecord, runtimeSentinel, {
    configurable: true,
    value: runtime,
  })
  return runtime
}

export function createMseRuntimeInstallerSource() {
  return `(${installMseRuntime.toString()})`
}
