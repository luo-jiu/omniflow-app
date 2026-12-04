/**
 * Concurrent fragment transfer ported from the pinned Cat Catch workflow.
 *
 * Upstream: xifangczy/cat-catch@2cb981d7c2f4614732edccc167c4b5793d1cb138
 * Source: js/m3u8.downloader.js#Downloader; js/downloader.js#Downloader
 * Reason: media fragments need bounded concurrency, range requests, retry,
 * cancellation and manifest-order delivery while preserving raw and processed
 * byte stages for the HLS/DASH adapters.
 * Adaptation: fetch and buffer processing are injected Web API boundaries;
 * filesystem, ffmpeg and product task ownership stay outside this port.
 * Fixtures: transfer.concurrent-retry-abort-order,
 * transfer.range-terminal-race
 */

import { FragmentHttpError, FragmentHttpRetryScope, type FragmentOriginRequests } from './fragment-http-retry'

export type EmbeddedBrowserDownloadByteRange = {
  length: number
  offset?: number
  raw?: string
}

export type EmbeddedBrowserDownloadFragment = {
  byteRange?: EmbeddedBrowserDownloadByteRange
  duration?: number
  index?: number
  url: string
}

export type EmbeddedBrowserFragmentDownloaderState =
  | 'waiting'
  | 'running'
  | 'done'
  | 'aborted'

export type EmbeddedBrowserFragmentDownloaderEventMap = {
  aborted: () => void
  allCompleted: (
    buffers: Array<ArrayBuffer | null>,
    fragments: EmbeddedBrowserDownloadFragment[],
  ) => void
  completed: (
    buffer: ArrayBuffer,
    fragment: EmbeddedBrowserDownloadFragment,
  ) => void
  downloadError: (
    fragment: EmbeddedBrowserDownloadFragment,
    error: Error,
    attempt: number,
    willRetry: boolean,
  ) => void
  error: (message: string) => void
  failed: (
    fragments: EmbeddedBrowserDownloadFragment[],
    errors: Set<EmbeddedBrowserDownloadFragment>,
    blockedBy?: Error,
  ) => void
  itemProgress: (
    fragment: EmbeddedBrowserDownloadFragment,
    done: boolean,
    receivedLength: number,
    contentLength: number,
    chunk?: Uint8Array,
  ) => void
  processedBuffer: (
    buffer: ArrayBuffer,
    fragment: EmbeddedBrowserDownloadFragment,
    processorIndex: number,
  ) => void
  bufferSinkError: (
    fragment: EmbeddedBrowserDownloadFragment,
    error: Error,
  ) => void
  rawBuffer: (
    buffer: ArrayBuffer,
    fragment: EmbeddedBrowserDownloadFragment,
  ) => void
  sequentialPush: (
    buffer: ArrayBuffer,
    fragment: EmbeddedBrowserDownloadFragment,
  ) => void
  start: (
    fragment: EmbeddedBrowserDownloadFragment,
    init: RequestInit,
    attempt: number,
  ) => void
  stop: (
    fragment: EmbeddedBrowserDownloadFragment,
    error: Error,
  ) => void
}

export type EmbeddedBrowserFragmentFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>

export type EmbeddedBrowserFragmentBufferProcessor = (
  buffer: ArrayBuffer,
  fragment: EmbeddedBrowserDownloadFragment,
  response: Response,
) => ArrayBuffer | Promise<ArrayBuffer>

export type EmbeddedBrowserFragmentBufferSink = (
  buffer: ArrayBuffer,
  fragment: EmbeddedBrowserDownloadFragment,
  signal: AbortSignal,
) => Promise<void> | void

export type EmbeddedBrowserFragmentDownloaderOptions = {
  bufferSink?: EmbeddedBrowserFragmentBufferSink
  bufferProcessor?: EmbeddedBrowserFragmentBufferProcessor
  bufferProcessors?: EmbeddedBrowserFragmentBufferProcessor[]
  fetch?: EmbeddedBrowserFragmentFetch
  fragments?: EmbeddedBrowserDownloadFragment[]
  headers?: Record<string, string>
  maxRetries?: number
  httpRetryScope?: FragmentHttpRetryScope
  signal?: AbortSignal
  thread?: number
}

type NormalizedEmbeddedBrowserDownloadFragment = EmbeddedBrowserDownloadFragment & {
  index: number
}

type EmbeddedBrowserFragmentDownloadTask = {
  readyAt: number
  origin?: FragmentOriginRequests
  attempt: number
  fragment: NormalizedEmbeddedBrowserDownloadFragment
}

function mergeHeaders(
  baseHeaders: HeadersInit | undefined,
  overrideHeaders: Record<string, string>,
) {
  const headers = new Headers(baseHeaders)
  Object.entries(overrideHeaders).forEach(([name, value]) => {
    const normalizedName = String(name || '').trim()
    const normalizedValue = String(value || '').trim()
    if (!normalizedName || !normalizedValue) return
    headers.set(normalizedName, normalizedValue)
  })
  return headers
}

function createRangeHeader(byteRange?: EmbeddedBrowserDownloadByteRange) {
  if (!byteRange || !Number.isFinite(byteRange.length) || byteRange.length <= 0) {
    return null
  }
  const start = Math.max(0, Number(byteRange.offset || 0))
  const end = start + Math.max(0, Number(byteRange.length || 0)) - 1
  if (!Number.isFinite(end) || end < start) return null
  return `bytes=${start}-${end}`
}

function createAbortError() {
  const error = new Error('Fragment transfer aborted')
  error.name = 'AbortError'
  return error
}

async function readResponseBuffer(
  response: Response,
  fragment: NormalizedEmbeddedBrowserDownloadFragment,
  emit: <Key extends keyof EmbeddedBrowserFragmentDownloaderEventMap>(
    eventName: Key,
    ...args: Parameters<EmbeddedBrowserFragmentDownloaderEventMap[Key]>
  ) => void,
) {
  const responseBody = response.body
  const contentLength = Number.parseInt(response.headers.get('content-length') || '0', 10) || 0
  if (!responseBody || typeof responseBody.getReader !== 'function') {
    const buffer = await response.arrayBuffer()
    emit('itemProgress', fragment, true, buffer.byteLength, buffer.byteLength)
    return buffer
  }

  const reader = responseBody.getReader()
  const chunks: Uint8Array[] = []
  let receivedLength = 0
  let reading = true
  while (reading) {
    const { value, done } = await reader.read()
    if (done) {
      reading = false
      continue
    }
    if (!value) continue
    const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
    chunks.push(chunk)
    receivedLength += chunk.byteLength
    emit('itemProgress', fragment, false, receivedLength, contentLength, chunk)
  }

  emit('itemProgress', fragment, true, receivedLength, contentLength)
  const mergedBuffer = new Uint8Array(receivedLength)
  let offset = 0
  chunks.forEach((chunk) => {
    mergedBuffer.set(chunk, offset)
    offset += chunk.byteLength
  })
  return mergedBuffer.buffer
}

/** The single pure owner for fragment transfer used by HLS and DASH adapters. */
export class TransferEngine {
  allFragments: EmbeddedBrowserDownloadFragment[]
  buffer: Array<ArrayBuffer | null>
  buffersize: number
  controller: Array<AbortController | null>
  duration: number
  errorList: Set<NormalizedEmbeddedBrowserDownloadFragment>
  headers?: Record<string, string>
  index: number
  pushIndex: number
  running: number
  state: EmbeddedBrowserFragmentDownloaderState
  success: number
  thread: number

  private events: Partial<Record<keyof EmbeddedBrowserFragmentDownloaderEventMap, Array<(...args: any[]) => void>>>
  private fragmentsInternal: NormalizedEmbeddedBrowserDownloadFragment[]
  private readonly fetchImpl: EmbeddedBrowserFragmentFetch
  private readonly bufferSink?: EmbeddedBrowserFragmentBufferSink
  private readonly bufferProcessors: EmbeddedBrowserFragmentBufferProcessor[]
  private readonly signal?: AbortSignal
  private externalAbortListener?: () => void
  private retryScope?: FragmentHttpRetryScope
  private unsubscribeRetryScope?: () => void
  private blockedBy?: Error
  private wakeTimer?: ReturnType<typeof setTimeout>
  private readonly maxRetries: number
  private pendingQueue: EmbeddedBrowserFragmentDownloadTask[]

  constructor(options?: EmbeddedBrowserFragmentDownloaderOptions) {
    this.events = {}
    this.thread = Math.max(1, Number(options?.thread || 6))
    this.maxRetries = Math.max(0, Number(options?.maxRetries ?? 2))
    this.retryScope = options?.httpRetryScope
    this.fetchImpl = options?.fetch || ((input, init) => fetch(input, init))
    this.bufferSink = options?.bufferSink
    this.bufferProcessors = (options?.bufferProcessors
      || (options?.bufferProcessor ? [options.bufferProcessor] : []))
      .filter((processor): processor is EmbeddedBrowserFragmentBufferProcessor => typeof processor === 'function')
    this.signal = options?.signal
    this.headers = options?.headers
    this.allFragments = []
    this.fragmentsInternal = []
    this.pendingQueue = []
    this.index = 0
    this.buffer = []
    this.state = 'waiting'
    this.success = 0
    this.errorList = new Set()
    this.buffersize = 0
    this.duration = 0
    this.pushIndex = 0
    this.controller = []
    this.running = 0
    this.setFragments(options?.fragments || [])
  }

  on<Key extends keyof EmbeddedBrowserFragmentDownloaderEventMap>(
    eventName: Key,
    callback: EmbeddedBrowserFragmentDownloaderEventMap[Key],
  ) {
    const listeners = (this.events[eventName] || []) as Array<(...args: any[]) => void>
    listeners.push(callback)
    this.events[eventName] = listeners
  }

  emit<Key extends keyof EmbeddedBrowserFragmentDownloaderEventMap>(
    eventName: Key,
    ...args: Parameters<EmbeddedBrowserFragmentDownloaderEventMap[Key]>
  ) {
    this.events[eventName]?.forEach((callback) => callback(...args))
  }

  setFragments(fragments: EmbeddedBrowserDownloadFragment[]) {
    this.allFragments = fragments.map(fragment => ({ ...fragment }))
    this.fragmentsInternal = this.allFragments.map((fragment, index) => ({ ...fragment, index }))
    this.resetRuntimeState()
  }

  get fragments() {
    return this.fragmentsInternal
  }

  get total() {
    return this.fragmentsInternal.length
  }

  get totalDuration() {
    return this.fragmentsInternal.reduce((total, fragment) => total + Number(fragment.duration || 0), 0)
  }

  get errorItem() {
    return this.errorList
  }

  push(fragment: EmbeddedBrowserDownloadFragment) {
    const nextFragment = { ...fragment, index: this.fragmentsInternal.length }
    this.allFragments.push({ ...fragment })
    this.fragmentsInternal.push(nextFragment)
    this.buffer.push(null)
    this.controller.push(null)
  }

  stop(index?: number) {
    if (typeof index === 'number') {
      this.controller[index]?.abort()
      return
    }
    const shouldEmitAborted = this.state === 'running' || this.running > 0 || this.pendingQueue.length > 0
    clearTimeout(this.wakeTimer)
    this.unsubscribeRetryScope?.()
    this.controller.forEach(controller => controller?.abort())
    this.detachExternalAbortListener()
    this.pendingQueue = []
    this.state = 'aborted'
    if (shouldEmitAborted) this.emit('aborted')
  }

  destroy() {
    this.stop()
    this.detachExternalAbortListener()
    this.events = {}
    this.allFragments = []
    this.fragmentsInternal = []
    this.pendingQueue = []
    this.resetRuntimeState()
  }

  range(start = 0, end = this.allFragments.length) {
    const normalizedStart = Math.max(0, Number(start || 0))
    const normalizedEnd = Math.max(0, Number(end || 0))
    if (normalizedStart > normalizedEnd) {
      this.emit('error', 'start > end')
      return false
    }
    if (normalizedEnd > this.allFragments.length) {
      this.emit('error', 'end > total')
      return false
    }
    if (normalizedStart >= this.allFragments.length) {
      this.emit('error', 'start >= total')
      return false
    }
    const selected = this.allFragments.slice(normalizedStart, normalizedEnd)
    this.fragmentsInternal = selected.map((fragment, index) => ({ ...fragment, index }))
    if (!this.fragmentsInternal.length) {
      this.emit('error', 'List is empty')
      return false
    }
    this.resetRuntimeState()
    return true
  }

  start(start = 0, end = this.allFragments.length) {
    if (this.state === 'running') {
      this.emit('error', 'state running')
      return
    }
    if (!this.range(start, end)) return
    this.state = 'running'
    this.unsubscribeRetryScope = this.retryScope?.subscribe(() => this.scheduleNext())
    this.pendingQueue = this.fragmentsInternal.map(fragment => this.createTask(fragment))
    if (this.signal) {
      this.externalAbortListener = () => this.stop()
      if (this.signal.aborted) {
        this.stop()
        return
      }
      this.signal.addEventListener('abort', this.externalAbortListener, { once: true })
    }
    this.scheduleNext()
  }

  retryErrors() {
    if (this.state === 'running') {
      this.emit('error', 'state running')
      return
    }
    if (this.signal?.aborted) return
    const retryFragments = Array.from(this.errorList)
    if (!retryFragments.length) return
    this.errorList.clear()
    this.blockedBy = undefined
    if (this.retryScope) {
      this.retryScope = new FragmentHttpRetryScope()
      this.unsubscribeRetryScope = this.retryScope.subscribe(() => this.scheduleNext())
    }
    retryFragments.forEach((fragment) => {
      this.buffer[fragment.index] = null
      this.pendingQueue.push(this.createTask(fragment))
    })
    this.state = 'running'
    this.scheduleNext()
  }

  private createTask(fragment: NormalizedEmbeddedBrowserDownloadFragment): EmbeddedBrowserFragmentDownloadTask {
    return { attempt: 1, fragment, origin: this.retryScope?.forUrl(fragment.url), readyAt: 0 }
  }

  private resetRuntimeState() {
    clearTimeout(this.wakeTimer)
    this.unsubscribeRetryScope?.()
    this.blockedBy = undefined
    this.index = 0
    this.pendingQueue = []
    this.buffer = Array.from({ length: this.fragmentsInternal.length }, () => null)
    this.state = 'waiting'
    this.success = 0
    this.errorList = new Set()
    this.buffersize = 0
    this.duration = 0
    this.pushIndex = 0
    this.controller = Array.from({ length: this.fragmentsInternal.length }, () => null)
    this.running = 0
  }

  private detachExternalAbortListener() {
    if (!this.externalAbortListener) return
    this.signal?.removeEventListener('abort', this.externalAbortListener)
    this.externalAbortListener = undefined
  }

  private scheduleNext() {
    if (this.state !== 'running') return
    clearTimeout(this.wakeTimer)
    const now = Date.now()
    let nextWake = Infinity
    let index = 0
    while (this.running < this.thread && index < this.pendingQueue.length) {
      const task = this.pendingQueue[index]
      if (task.origin?.blockedBy) {
        this.blockedBy ||= task.origin.blockedBy
        this.errorList.add(task.fragment)
        this.pendingQueue.splice(index, 1)
        continue
      }
      const readyAt = Math.max(task.readyAt, task.origin?.resumeAt || 0)
      if (readyAt > now) {
        nextWake = Math.min(nextWake, readyAt)
        index += 1
        continue
      }
      if (task.origin && task.origin.active >= task.origin.concurrency) {
        index += 1
        continue
      }
      this.pendingQueue.splice(index, 1)
      void this.downloadTask(task).finally(() => {
        if (this.retryScope) this.retryScope.wake()
        else this.scheduleNext()
      })
    }
    if (Number.isFinite(nextWake) && this.running < this.thread) {
      this.wakeTimer = setTimeout(() => this.scheduleNext(), Math.max(1, nextWake - Date.now()))
    }
    this.finishIfComplete()
  }

  private async downloadTask(task: EmbeddedBrowserFragmentDownloadTask) {
    const { fragment, attempt } = task
    this.running += 1
    const startedAt = Date.now()
    if (task.origin) task.origin.active += 1
    const controller = new AbortController()
    this.controller[fragment.index] = controller
    try {
      const initHeaders: Record<string, string> = {}
      const rangeHeader = createRangeHeader(fragment.byteRange)
      if (rangeHeader) initHeaders.Range = rangeHeader
      const requestInit: RequestInit = {
        headers: mergeHeaders(this.headers, initHeaders),
        signal: controller.signal,
      }
      this.emit('start', fragment, requestInit, attempt)
      if (controller.signal.aborted || this.state !== 'running') {
        this.finishStoppedFragment(fragment, createAbortError())
        return
      }

      let buffer: ArrayBuffer
      try {
        const response = await this.fetchImpl(fragment.url, requestInit)
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined)
          throw new FragmentHttpError(response)
        }
        const rawBuffer = await readResponseBuffer(response, fragment, this.emit.bind(this))
        this.emit('rawBuffer', rawBuffer, fragment)
        buffer = rawBuffer
        for (const [processorIndex, processor] of this.bufferProcessors.entries()) {
          buffer = await processor(buffer, fragment, response)
          this.emit('processedBuffer', buffer, fragment, processorIndex)
        }
      } catch (error) {
        const normalizedError = error instanceof Error ? error : new Error(String(error))
        if (controller.signal.aborted || this.state !== 'running') {
          this.finishStoppedFragment(fragment, normalizedError)
          return
        }
        // Chromium can abort a single response independently of the user's task signal.
        const requestError = normalizedError.name === 'AbortError'
          ? new Error(normalizedError.message)
          : normalizedError
        const delay = task.origin
          ? task.origin.retryDelay(requestError, attempt, this.maxRetries)
          : attempt <= this.maxRetries ? 0 : -1
        this.emit('downloadError', fragment, requestError, attempt, delay >= 0)
        if (controller.signal.aborted || this.state !== 'running') return
        if (delay >= 0) {
          const retry = { ...task, attempt: attempt + 1, readyAt: Date.now() + delay }
          if (task.origin?.concurrency === 1) this.pendingQueue.unshift(retry)
          else this.pendingQueue.push(retry)
        } else {
          this.errorList.add(fragment)
        }
        return
      }

      if (controller.signal.aborted || this.state !== 'running') {
        this.finishStoppedFragment(fragment, createAbortError())
        return
      }

      task.origin?.onSuccess(startedAt)
      if (this.bufferSink) {
        try {
          await this.bufferSink(buffer, fragment, controller.signal)
        } catch (error) {
          const normalizedError = error instanceof Error ? error : new Error(String(error))
          if (controller.signal.aborted || this.state !== 'running') {
            this.finishStoppedFragment(fragment, normalizedError)
            return
          }
          this.emit('bufferSinkError', fragment, normalizedError)
          this.errorList.add(fragment)
          return
        }
      } else {
        this.buffer[fragment.index] = buffer
      }

      if (controller.signal.aborted || this.state !== 'running') {
        this.buffer[fragment.index] = null
        this.finishStoppedFragment(fragment, createAbortError())
        return
      }

      this.success += 1
      this.buffersize += buffer.byteLength
      this.duration += Number(fragment.duration || 0)
      this.errorList.delete(fragment)
      if (!this.bufferSink) this.sequentialPush()
      this.emit('completed', buffer, fragment)
    } finally {
      if (task.origin) task.origin.active -= 1
      this.running = Math.max(0, this.running - 1)
      this.controller[fragment.index] = null
    }
  }

  private finishStoppedFragment(fragment: NormalizedEmbeddedBrowserDownloadFragment, error: Error) {
    // Cancelling a single item must still settle the containing batch.
    if (this.state === 'running') this.errorList.add(fragment)
    this.emit('stop', fragment, error)
  }

  private sequentialPush() {
    if (!this.events.sequentialPush?.length) return
    for (; this.pushIndex < this.fragmentsInternal.length; this.pushIndex += 1) {
      const buffer = this.buffer[this.pushIndex]
      if (!buffer) break
      const fragment = this.fragmentsInternal[this.pushIndex]
      if (!fragment) break
      this.emit('sequentialPush', buffer, fragment)
      this.buffer[this.pushIndex] = null
    }
  }

  private finishIfComplete() {
    if (this.state !== 'running' || this.running > 0 || this.pendingQueue.length > 0) return
    this.unsubscribeRetryScope?.()
    if (this.success === this.fragmentsInternal.length) {
      this.state = 'done'
      this.detachExternalAbortListener()
      this.emit('allCompleted', this.buffer, this.fragmentsInternal)
      return
    }
    if (this.errorList.size > 0) {
      this.state = 'waiting'
      this.emit('failed', this.fragmentsInternal, this.errorList, this.blockedBy)
    }
  }
}

/** Short-lived source-compatible name for adapters that still use the old symbol. */
export { TransferEngine as EmbeddedBrowserFragmentDownloader }
