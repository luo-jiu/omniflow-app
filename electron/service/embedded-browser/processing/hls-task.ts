import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import {
  EmbeddedBrowserFragmentDownloader,
  type EmbeddedBrowserDownloadByteRange,
  type EmbeddedBrowserDownloadFragment,
  type EmbeddedBrowserFragmentBufferProcessor,
  type EmbeddedBrowserFragmentFetch,
} from '../cat-catch-port/processing/transfer-engine'
import {
  createHlsDefaultIv,
  decryptHlsFullSegment,
  type HlsFullSegmentEncryptionMethod,
} from '../cat-catch-port/hls/decrypt'
import { FragmentHttpRetryScope } from '../cat-catch-port/processing/fragment-http-retry'
import { preprocessFragment } from '../cat-catch-port/hls/pipeline'
import type { EmbeddedBrowserHlsDownloadPlan } from '../contracts/hls'

export type EmbeddedBrowserHlsLocalDownloadKeyRef = {
  iv?: string
  keyFormat?: string
  method: string
  url?: string
}

export type EmbeddedBrowserHlsLocalDownloadMapRef = {
  byteRange?: EmbeddedBrowserDownloadByteRange
  key?: EmbeddedBrowserHlsLocalDownloadKeyRef
  url: string
}

export type EmbeddedBrowserHlsLocalDownloadFragment = EmbeddedBrowserDownloadFragment & {
  discontinuitySequence: number
  encrypted?: boolean
  initSegment?: EmbeddedBrowserHlsLocalDownloadMapRef
  key?: EmbeddedBrowserHlsLocalDownloadKeyRef
  outputRelativePath?: string
  part: boolean
  sequence: number
  sourceIndex?: number
  title?: string
}

export type EmbeddedBrowserHlsLocalDownloadPlan = {
  fragments: EmbeddedBrowserHlsLocalDownloadFragment[]
  headers?: Record<string, string>
  manifestUrl: string
  suggestedThreadCount?: number
}

export class HlsPendingFragmentsError extends Error {
  constructor() {
    super('HLS_INCOMPLETE')
    this.name = 'HlsPendingFragmentsError'
  }
}

export type EmbeddedBrowserHlsLocalDownloadRequest = {
  onlyRequestedFragments?: boolean
  requireAllFragments?: boolean
  /** Cat Catch cache-fallback compatibility for image-prefixed media bytes. */
  preprocessFragments?: boolean
  fetch?: EmbeddedBrowserFragmentFetch
  fragmentIndexes?: number[]
  manualKeyBase64?: string
  maxRetries?: number
  httpRetryScope?: FragmentHttpRetryScope
  signal?: AbortSignal
  onEvent?: (event: {
    bytesReceived?: number
    bytesTotal?: number
    completedFragments?: number
    etaSeconds?: number
    error?: string
    failedFragments?: number[]
    cachedFragmentNumbers?: number[]
    missingFragmentNumbers?: number[]
    fragmentNumber?: number
    fragmentState?: 'downloading' | 'retrying' | 'failed' | 'completed'
    message: string
    speedBps?: number
    stage: 'preparing' | 'downloading-fragments' | 'rewriting-playlist' | 'completed' | 'error'
    status: 'running' | 'success' | 'error'
    totalFragments?: number
  }) => void
  outputDirectoryPath?: string
  plan: EmbeddedBrowserHlsLocalDownloadPlan
  workDirectoryPath?: string
}

export type EmbeddedBrowserHlsLocalDownloadResult = {
  downloadedFragmentCount: number
  keyCount: number
  mapCount: number
  playlistPath: string
  workDirectoryPath: string
}

function getFragmentSourceIndex(fragment: EmbeddedBrowserDownloadFragment | EmbeddedBrowserHlsLocalDownloadFragment) {
  if ('sourceIndex' in fragment && typeof fragment.sourceIndex === 'number') {
    return fragment.sourceIndex
  }
  return typeof fragment.index === 'number' ? fragment.index : -1
}

type ResourceRefRecord = {
  bytes?: Uint8Array
  localPath: string
  playlistPath: string
}

function createHlsDownloadAbortError() {
  const error = new Error('HLS download aborted')
  error.name = 'AbortError'
  return error
}

function throwIfHlsDownloadAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw createHlsDownloadAbortError()
  }
}

function normalizeManualAes128KeyBase64(base64: string | undefined) {
  const normalizedBase64 = String(base64 || '').trim()
  if (!normalizedBase64) {
    return null
  }
  try {
    const decoded = Buffer.from(normalizedBase64, 'base64')
    return decoded.byteLength === 16 ? decoded.toString('base64') : null
  } catch {
    return null
  }
}

function applyManualAes128Key(
  fragments: EmbeddedBrowserHlsLocalDownloadFragment[],
  manualKeyBase64: string | null,
): EmbeddedBrowserHlsLocalDownloadFragment[] {
  if (!manualKeyBase64) return fragments
  const hasMediaKeySignal = fragments.some(fragment => (
    fragment.encrypted || Boolean(fragment.key)
  ))
  const hasAnyKeySignal = hasMediaKeySignal || fragments.some(fragment => (
    Boolean(fragment.initSegment?.key)
  ))
  return fragments.map((fragment) => {
    const shouldApply = fragment.encrypted
      || Boolean(fragment.key)
      || !hasAnyKeySignal
    if (!shouldApply) return fragment
    const key: EmbeddedBrowserHlsLocalDownloadKeyRef = {
      iv: fragment.key?.iv,
      method: 'AES-128',
    }
    return {
      ...fragment,
      encrypted: true,
      key,
    }
  })
}

function assertExecutableHlsKeys(
  fragments: EmbeddedBrowserHlsLocalDownloadFragment[],
  hasManualKey: boolean,
) {
  if (hasManualKey) return
  const fragment = fragments.find(item => (
    (item.encrypted && !item.key)
    || Boolean(item.key && item.key.method !== 'NONE' && !item.key.url)
  ))
  if (fragment) {
    throw new Error(
      `HLS fragment ${fragment.sequence} requires a key URI or manual AES-128 key`,
    )
  }
}

function createByteRangeHeader(byteRange?: EmbeddedBrowserDownloadByteRange) {
  if (!byteRange || byteRange.length <= 0) {
    return undefined
  }
  const start = Math.max(0, Number(byteRange.offset || 0))
  const end = start + Math.max(0, Number(byteRange.length || 0)) - 1
  return `bytes=${start}-${end}`
}

function createResourceCacheKey(input: {
  byteRange?: EmbeddedBrowserDownloadByteRange
  method?: string
  url?: string
}) {
  return [
    String(input.method || ''),
    String(input.url || ''),
    input.byteRange?.raw || '',
    String(input.byteRange?.length || ''),
    String(input.byteRange?.offset || ''),
  ].join('|')
}

function createKeyRefCacheKey(input: {
  manualKeyBase64?: string
  method?: string
  url?: string
}) {
  const normalizedMethod = String(input.method || '').trim().toUpperCase()
  if (input.manualKeyBase64 && normalizedMethod === 'AES-128') {
    return `manual:${input.manualKeyBase64}:${normalizedMethod}`
  }
  return createResourceCacheKey({
    method: normalizedMethod,
    url: input.url,
  })
}

function isLocallyDecryptedHlsMethod(
  method?: string,
): method is Exclude<HlsFullSegmentEncryptionMethod, 'AES-128'> {
  return method === 'AES-256' || method === 'AES-256-CTR'
}

function isHlsFullSegmentAesCbcMethod(
  method?: string,
): method is Extract<HlsFullSegmentEncryptionMethod, 'AES-128' | 'AES-256'> {
  return method === 'AES-128' || method === 'AES-256'
}

function isLocallyDecryptedHlsMap(input: EmbeddedBrowserHlsLocalDownloadMapRef) {
  return isLocallyDecryptedHlsMethod(input.key?.method)
    || (Boolean(input.byteRange) && isHlsFullSegmentAesCbcMethod(input.key?.method))
}

// Pinned hls.js treats a CBC MAP range as clear length and fetches the previous cipher block as IV.
function createHlsMapRequestByteRange(input: EmbeddedBrowserHlsLocalDownloadMapRef) {
  const byteRange = input.byteRange
  if (!byteRange || !isHlsFullSegmentAesCbcMethod(input.key?.method)) {
    return byteRange
  }
  const clearLength = byteRange.length
  const offset = Number(byteRange.offset || 0)
  const paddingLength = clearLength % 16 === 0 ? 0 : 16 - (clearLength % 16)
  const resetIv = offset !== 0
  if (resetIv && offset < 16) {
    throw new Error(`${input.key.method} encrypted HLS MAP byte-range offset must be 0 or at least 16 bytes`)
  }
  const encryptedLength = clearLength + paddingLength
  return {
    length: encryptedLength + (resetIv ? 16 : 0),
    offset: offset - (resetIv ? 16 : 0),
    raw: byteRange.raw,
  }
}

function createMapRefCacheKey(input: EmbeddedBrowserHlsLocalDownloadMapRef) {
  const resourceKey = createResourceCacheKey({
    byteRange: input.byteRange,
    url: input.url,
  })
  const key = input.key
  if (!key || !isLocallyDecryptedHlsMap(input)) {
    return resourceKey
  }
  return [
    resourceKey,
    createKeyRefCacheKey(key),
    key.iv || '',
  ].join('|')
}

function parseHlsLocalDecryptIv(
  key: EmbeddedBrowserHlsLocalDownloadKeyRef,
  sequence: number,
) {
  if (!key.iv) {
    return createHlsDefaultIv(sequence)
  }
  const match = /^0x((?:[0-9a-f]{2})+)$/i.exec(key.iv)
  const iv = match
    ? Uint8Array.from(match[1].match(/[0-9a-f]{2}/gi)!.map(value => Number.parseInt(value, 16)))
    : new Uint8Array(0)
  if (iv.byteLength !== 16) {
    throw new Error(`${key.method} IV must be 16 bytes, received ${iv.byteLength}`)
  }
  return iv
}

async function decryptHlsLocalResource(input: {
  allowAes128?: boolean
  buffer: ArrayBuffer
  key?: EmbeddedBrowserHlsLocalDownloadKeyRef
  keyRefs: Map<string, ResourceRefRecord>
  manualKeyBase64?: string
  sequence: number
}) {
  const method = input.key?.method
  if ((!isLocallyDecryptedHlsMethod(method)
    && !(input.allowAes128 && method === 'AES-128')) || !input.key) {
    return input.buffer
  }
  const keyRecord = getRequiredLocalRef(
    'key',
    input.keyRefs.get(createKeyRefCacheKey({
      manualKeyBase64: input.manualKeyBase64,
      method: input.key.method,
      url: input.key.url,
    })),
    input.sequence,
  )
  if (!keyRecord.bytes) {
    throw new Error(`HLS ${method} key bytes are unavailable`)
  }
  return decryptHlsFullSegment(
    input.buffer,
    keyRecord.bytes,
    parseHlsLocalDecryptIv(input.key, input.sequence),
    method,
  )
}

async function decryptHlsMapResource(input: {
  buffer: ArrayBuffer
  keyRefs: Map<string, ResourceRefRecord>
  manualKeyBase64?: string
  ref: EmbeddedBrowserHlsLocalDownloadMapRef
}) {
  if (!isLocallyDecryptedHlsMap(input.ref) || !input.ref.key) {
    return input.buffer
  }

  let encryptedBuffer = input.buffer
  let effectiveKey = input.ref.key
  const byteRange = input.ref.byteRange
  if (byteRange && isHlsFullSegmentAesCbcMethod(effectiveKey.method)) {
    if (Number(byteRange.offset || 0) !== 0) {
      if (encryptedBuffer.byteLength < 16) {
        throw new Error(`${effectiveKey.method} encrypted HLS MAP response is missing the previous ciphertext block`)
      }
      const resetIv = new Uint8Array(encryptedBuffer.slice(0, 16))
      effectiveKey = {
        ...effectiveKey,
        iv: `0x${Buffer.from(resetIv).toString('hex')}`,
      }
      encryptedBuffer = encryptedBuffer.slice(16)
    }
  }

  const decrypted = await decryptHlsLocalResource({
    allowAes128: true,
    buffer: encryptedBuffer,
    key: effectiveKey,
    keyRefs: input.keyRefs,
    manualKeyBase64: input.manualKeyBase64,
    sequence: 0,
  })
  if (!byteRange || !isHlsFullSegmentAesCbcMethod(effectiveKey.method)) {
    return decrypted
  }
  if (decrypted.byteLength < byteRange.length) {
    throw new Error(`${effectiveKey.method} decrypted HLS MAP is shorter than its declared byte range`)
  }
  return decrypted.slice(0, byteRange.length)
}

function clearLocallyDecryptedHlsKeys(
  fragment: EmbeddedBrowserHlsLocalDownloadFragment,
): EmbeddedBrowserHlsLocalDownloadFragment {
  const initSegment = fragment.initSegment
  return {
    ...fragment,
    initSegment: initSegment
      ? {
          ...initSegment,
          key: isLocallyDecryptedHlsMap(initSegment)
            ? undefined
            : initSegment.key,
        }
      : undefined,
    key: isLocallyDecryptedHlsMethod(fragment.key?.method)
      ? undefined
      : fragment.key,
  }
}

function inferExtensionFromUrl(input: string, fallback: string) {
  try {
    const extension = path.extname(new URL(input).pathname || '').replace(/^\./, '').trim()
    return extension || fallback
  } catch {
    const extension = path.extname(String(input || '')).replace(/^\./, '').trim()
    return extension || fallback
  }
}

function createHlsKeyLine(ref: EmbeddedBrowserHlsLocalDownloadKeyRef | undefined, uri: string) {
  if (!ref) {
    return '#EXT-X-KEY:METHOD=NONE'
  }
  const attributes = [
    `METHOD=${ref.method || 'NONE'}`,
    `URI="${uri}"`,
  ]
  if (ref.iv) {
    attributes.push(`IV=${ref.iv}`)
  }
  if (ref.keyFormat) {
    attributes.push(`KEYFORMAT="${ref.keyFormat}"`)
  }
  return `#EXT-X-KEY:${attributes.join(',')}`
}

function createHlsMapLine(uri: string) {
  return `#EXT-X-MAP:URI="${uri}"`
}

function getRequiredLocalRef<T extends ResourceRefRecord>(
  collectionName: 'key' | 'map',
  record: T | undefined,
  fragmentSequence: number,
) {
  if (record?.playlistPath) {
    return record
  }
  throw new Error(`重写本地 playlist 失败：分片序号 ${fragmentSequence} 缺少对应的本地${collectionName}文件`)
}

async function fetchStaticResourceBuffer(input: {
  byteRange?: EmbeddedBrowserDownloadByteRange
  fetch?: EmbeddedBrowserFragmentFetch
  headers?: Record<string, string>
  signal?: AbortSignal
  url: string
}) {
  const headers = new Headers(input.headers)
  const rangeHeader = createByteRangeHeader(input.byteRange)
  if (rangeHeader) {
    headers.set('Range', rangeHeader)
  }
  const response = await (input.fetch || ((url, init) => fetch(url, init)))(input.url, {
    headers,
    signal: input.signal,
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.arrayBuffer()
}

async function downloadStaticResource(input: {
  byteRange?: EmbeddedBrowserDownloadByteRange
  bufferProcessor?: (buffer: ArrayBuffer) => ArrayBuffer | Promise<ArrayBuffer>
  fetch?: EmbeddedBrowserFragmentFetch
  headers?: Record<string, string>
  outputPath: string
  signal?: AbortSignal
  url: string
}) {
  const sourceBuffer = await fetchStaticResourceBuffer(input)
  const outputBuffer = input.bufferProcessor
    ? await input.bufferProcessor(sourceBuffer)
    : sourceBuffer
  await writeFile(input.outputPath, new Uint8Array(outputBuffer))
}

async function prepareStaticRefs(input: {
  directoryName: 'keys' | 'maps'
  fetch?: EmbeddedBrowserFragmentFetch
  outputDirectoryPath: string
  refs: Array<{
    byteRange?: EmbeddedBrowserDownloadByteRange
    key?: EmbeddedBrowserHlsLocalDownloadKeyRef
    method?: string
    url?: string
  }>
  resourcePathBuilder: (index: number, ref: {
    key?: EmbeddedBrowserHlsLocalDownloadKeyRef
    url?: string
  }) => {
    localPath: string
    outputPath: string
  }
  bufferProcessor?: (buffer: ArrayBuffer, ref: {
    byteRange?: EmbeddedBrowserDownloadByteRange
    key?: EmbeddedBrowserHlsLocalDownloadKeyRef
    method?: string
    url?: string
  }) => ArrayBuffer | Promise<ArrayBuffer>
  cacheKeyBuilder?: (ref: {
    byteRange?: EmbeddedBrowserDownloadByteRange
    key?: EmbeddedBrowserHlsLocalDownloadKeyRef
    method?: string
    url?: string
  }) => string
  requestByteRangeBuilder?: (ref: {
    byteRange?: EmbeddedBrowserDownloadByteRange
    key?: EmbeddedBrowserHlsLocalDownloadKeyRef
    method?: string
    url?: string
  }) => EmbeddedBrowserDownloadByteRange | undefined
  headers?: Record<string, string>
  signal?: AbortSignal
}) {
  const records = new Map<string, ResourceRefRecord>()
  await mkdir(path.join(input.outputDirectoryPath, input.directoryName), {
    recursive: true,
  })

  let resourceIndex = 0
  for (const ref of input.refs) {
    throwIfHlsDownloadAborted(input.signal)
    if (!ref.url) {
      continue
    }
    const cacheKey = input.cacheKeyBuilder
      ? input.cacheKeyBuilder(ref)
      : createResourceCacheKey(ref)
    if (records.has(cacheKey)) {
      continue
    }
    const nextPaths = input.resourcePathBuilder(resourceIndex, ref)
    resourceIndex += 1
    await downloadStaticResource({
      byteRange: input.requestByteRangeBuilder
        ? input.requestByteRangeBuilder(ref)
        : ref.byteRange,
      bufferProcessor: input.bufferProcessor
        ? buffer => input.bufferProcessor!(buffer, ref)
        : undefined,
      fetch: input.fetch,
      headers: input.headers,
      outputPath: nextPaths.outputPath,
      signal: input.signal,
      url: ref.url,
    })
    records.set(cacheKey, {
      localPath: nextPaths.outputPath,
      playlistPath: nextPaths.localPath,
    })
  }

  return records
}

async function prepareKeyRefs(input: {
  fetch?: EmbeddedBrowserFragmentFetch
  headers?: Record<string, string>
  manualKeyBase64?: string
  outputDirectoryPath: string
  refs: Array<{
    method?: string
    url?: string
  }>
  signal?: AbortSignal
}) {
  const records = new Map<string, ResourceRefRecord>()
  const keysDirectoryPath = path.join(input.outputDirectoryPath, 'keys')
  await mkdir(keysDirectoryPath, { recursive: true })

  const normalizedManualKeyBase64 = normalizeManualAes128KeyBase64(input.manualKeyBase64)
  const manualKeyBytes = normalizedManualKeyBase64
    ? Buffer.from(normalizedManualKeyBase64, 'base64')
    : null

  let resourceIndex = 0
  for (const ref of input.refs) {
    throwIfHlsDownloadAborted(input.signal)
    const normalizedMethod = String(ref.method || '').trim().toUpperCase()
    if (!normalizedMethod || normalizedMethod === 'NONE') {
      continue
    }
    const cacheKey = createKeyRefCacheKey({
      manualKeyBase64: normalizedManualKeyBase64 || undefined,
      method: normalizedMethod,
      url: ref.url,
    })
    if (records.has(cacheKey)) {
      continue
    }

    const extension = normalizedMethod === 'AES-128' ? 'key' : inferExtensionFromUrl(ref.url || '', 'key')
    const fileName = `key-${String(resourceIndex + 1).padStart(3, '0')}.${extension}`
    resourceIndex += 1
    const outputPath = path.join(keysDirectoryPath, fileName)

    let keyBytes: Uint8Array | undefined
    if (manualKeyBytes && normalizedMethod === 'AES-128') {
      keyBytes = new Uint8Array(manualKeyBytes)
      await writeFile(outputPath, manualKeyBytes)
    } else if (ref.url) {
      const keyBuffer = await fetchStaticResourceBuffer({
        fetch: input.fetch,
        headers: input.headers,
        signal: input.signal,
        url: ref.url,
      })
      if (normalizedMethod === 'AES-128' && keyBuffer.byteLength !== 16) {
        throw new Error(`AES-128 key must be 16 bytes, received ${keyBuffer.byteLength}`)
      }
      if (isLocallyDecryptedHlsMethod(normalizedMethod)
        && keyBuffer.byteLength !== 32) {
        throw new Error(`${normalizedMethod} key must be 32 bytes, received ${keyBuffer.byteLength}`)
      }
      const downloadedKeyBytes = new Uint8Array(keyBuffer)
      if (normalizedMethod === 'AES-128' || isLocallyDecryptedHlsMethod(normalizedMethod)) {
        keyBytes = downloadedKeyBytes
      }
      await writeFile(outputPath, downloadedKeyBytes)
    } else {
      continue
    }

    records.set(cacheKey, {
      bytes: keyBytes,
      localPath: path.posix.join('keys', fileName),
      playlistPath: path.posix.join('keys', fileName),
    })
  }

  return records
}

function buildLocalPlaylist(input: {
  fragmentPaths: string[]
  fragments: EmbeddedBrowserHlsLocalDownloadFragment[]
  keyRefs: Map<string, ResourceRefRecord>
  manualKeyBase64?: string
  mapRefs: Map<string, ResourceRefRecord>
  resourceFragments?: EmbeddedBrowserHlsLocalDownloadFragment[]
}) {
  if (!input.fragments.length || !input.fragmentPaths.length) {
    throw new Error('重写本地 playlist 失败：当前没有可写入 playlist 的本地分片')
  }
  const targetDuration = Math.max(
    1,
    Math.ceil(input.fragments.reduce((maxDuration, fragment) => (
      Math.max(maxDuration, Number(fragment.duration || 0))
    ), 0)),
  )
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${targetDuration}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
  ]

  let previousDiscontinuity = input.fragments[0]?.discontinuitySequence ?? 0
  let previousKeyStateKey = ''
  let previousMapStateKey = ''
  let hadKey = false

  function getKeyIdentity(key: EmbeddedBrowserHlsLocalDownloadKeyRef | undefined) {
    if (!key) return { refCacheKey: '', stateKey: '' }
    const refCacheKey = createKeyRefCacheKey({
      manualKeyBase64: input.manualKeyBase64,
      method: key.method,
      url: key.url,
    })
    return {
      refCacheKey,
      stateKey: `${refCacheKey}|${key.iv || ''}|${key.keyFormat || ''}`,
    }
  }

  function appendKeyTransition(
    key: EmbeddedBrowserHlsLocalDownloadKeyRef | undefined,
    fragmentSequence: number,
  ) {
    const { refCacheKey, stateKey } = getKeyIdentity(key)
    if (key && stateKey !== previousKeyStateKey) {
      const keyRecord = getRequiredLocalRef('key', input.keyRefs.get(refCacheKey), fragmentSequence)
      lines.push(createHlsKeyLine(key, keyRecord.playlistPath))
      previousKeyStateKey = stateKey
      hadKey = true
    } else if (!key && hadKey) {
      lines.push('#EXT-X-KEY:METHOD=NONE')
      previousKeyStateKey = ''
      hadKey = false
    }
  }

  input.fragments.forEach((fragment, index) => {
    const resourceFragment = input.resourceFragments?.[index] || fragment
    if (index > 0 && fragment.discontinuitySequence !== previousDiscontinuity) {
      lines.push('#EXT-X-DISCONTINUITY')
      previousDiscontinuity = fragment.discontinuitySequence
    }

    const nextMapRefCacheKey = resourceFragment.initSegment?.url
      ? createMapRefCacheKey(resourceFragment.initSegment)
      : ''
    const nextMapKeyState = getKeyIdentity(fragment.initSegment?.key).stateKey
    const nextMapStateKey = fragment.initSegment
      ? `${nextMapRefCacheKey}|${nextMapKeyState}`
      : ''
    if (fragment.initSegment && nextMapStateKey !== previousMapStateKey) {
      appendKeyTransition(fragment.initSegment.key, fragment.sequence)
      const mapRecord = getRequiredLocalRef('map', input.mapRefs.get(nextMapRefCacheKey), fragment.sequence)
      lines.push(createHlsMapLine(mapRecord.playlistPath))
      previousMapStateKey = nextMapStateKey
    }

    appendKeyTransition(fragment.key, fragment.sequence)

    const fragmentPath = input.fragmentPaths[index]
    if (!fragmentPath) {
      throw new Error(`重写本地 playlist 失败：分片序号 ${fragment.sequence} 缺少本地输出路径`)
    }
    lines.push(`#EXTINF:${fragment.duration || 0},${fragment.title || ''}`)
    lines.push(fragmentPath)
  })

  lines.push('#EXT-X-ENDLIST')
  return `${lines.filter(Boolean).join('\n')}\n`
}

// A successful CDN response can be an HTML login/error page. Check the payload
// conservatively so encrypted bytes, packed audio, WebVTT and image-prefixed TS still work.
function checkedHlsPayload(buffer: ArrayBuffer, contentType = '') {
  if (!buffer.byteLength) throw new Error('HLS_FRAGMENT_INVALID_BODY')
  const sample = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 1024))
  if (sample.some(byte => byte < 0x09 || (byte > 0x0d && byte < 0x20))) return buffer
  const prefix = new TextDecoder().decode(sample).trimStart()
  if (/^(?:<!doctype\s+html|<html\b|<head\b|<body\b|<title\b|<script\b)/i.test(prefix)
    || /^(?:<\?xml[^>]*>\s*)?<Error(?:Response)?[\s>]/i.test(prefix)
    || /^\{\s*"(?:error|message|code|status|detail|success)"\s*:/i.test(prefix)
    || /^(?:access denied|forbidden|unauthorized|bad gateway|too many requests|service unavailable)(?:$|[\s.:])/i.test(prefix)
    || (/^(text\/html|application\/(?:problem\+)?json)\b/i.test(contentType) && !/^WEBVTT\b/.test(prefix) && !prefix.includes('\ufffd'))) {
    throw new Error('HLS_FRAGMENT_INVALID_BODY')
  }
  return buffer
}

async function hasCachedFragment(filePath: string) {
  const file = await stat(filePath).catch(() => undefined)
  return Boolean(file?.isFile() && file.size > 0)
}

async function filterExistingPlaylistFragments(input: {
  fragmentPaths: string[]
  fragments: EmbeddedBrowserHlsLocalDownloadFragment[]
  outputDirectoryPath: string
}) {
  const existence = await Promise.all(input.fragmentPaths.map(relativePath => hasCachedFragment(path.join(input.outputDirectoryPath, relativePath))))

  return input.fragments.reduce<{
    fragmentPaths: string[]
    fragments: EmbeddedBrowserHlsLocalDownloadFragment[]
  }>((accumulator, fragment, index) => {
    if (!existence[index]) {
      return accumulator
    }
    accumulator.fragments.push(fragment)
    accumulator.fragmentPaths.push(input.fragmentPaths[index] || '')
    return accumulator
  }, {
    fragmentPaths: [],
    fragments: [],
  })
}

async function downloadEmbeddedBrowserHlsToLocalWorkDirectory(
  request: EmbeddedBrowserHlsLocalDownloadRequest,
): Promise<EmbeddedBrowserHlsLocalDownloadResult> {
  throwIfHlsDownloadAborted(request.signal)
  const requestedManualKeyBase64 = String(request.manualKeyBase64 || '').trim()
  const normalizedManualKeyBase64 = normalizeManualAes128KeyBase64(
    requestedManualKeyBase64,
  )
  if (requestedManualKeyBase64 && !normalizedManualKeyBase64) {
    throw new Error('Manual AES-128 key must decode to exactly 16 bytes')
  }
  const plan = {
    ...request.plan,
    fragments: applyManualAes128Key(
      request.plan.fragments,
      normalizedManualKeyBase64,
    ),
  }
  assertExecutableHlsKeys(plan.fragments, Boolean(normalizedManualKeyBase64))
  const requestedFragmentIndexes = Array.isArray(request.fragmentIndexes)
    ? new Set(request.fragmentIndexes.filter((value) => Number.isFinite(value) && value >= 0))
    : null
  request.onEvent?.({
    message: '开始准备本地 HLS 工作目录',
    stage: 'preparing',
    status: 'running',
    totalFragments: plan.fragments.length,
  })
  const outputDirectoryPath = request.workDirectoryPath
    ? path.resolve(request.workDirectoryPath)
    : request.outputDirectoryPath
    ? path.resolve(request.outputDirectoryPath)
    : await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-download-'))

  const segmentsDirectoryPath = path.join(outputDirectoryPath, 'segments')
  await mkdir(segmentsDirectoryPath, { recursive: true })

  const keyRefs = await prepareKeyRefs({
    fetch: request.fetch,
    headers: plan.headers,
    manualKeyBase64: normalizedManualKeyBase64 || undefined,
    outputDirectoryPath,
    refs: plan.fragments.flatMap((fragment) => ([
      {
        method: fragment.initSegment?.key?.method,
        url: fragment.initSegment?.key?.url,
      },
      {
        method: fragment.key?.method,
        url: fragment.key?.url,
      },
    ])),
    signal: request.signal,
  })

  const mapRefs = await prepareStaticRefs({
    bufferProcessor: (buffer, ref) => decryptHlsMapResource({
      buffer: request.httpRetryScope ? checkedHlsPayload(buffer) : buffer,
      keyRefs,
      manualKeyBase64: normalizedManualKeyBase64 || undefined,
      ref: {
        byteRange: ref.byteRange,
        key: ref.key,
        url: ref.url || '',
      },
    }),
    cacheKeyBuilder: ref => createMapRefCacheKey({
      byteRange: ref.byteRange,
      key: ref.key,
      url: ref.url || '',
    }),
    directoryName: 'maps',
    fetch: request.fetch,
    headers: plan.headers,
    outputDirectoryPath,
    refs: plan.fragments.map((fragment) => ({
      byteRange: fragment.initSegment?.byteRange,
      key: fragment.initSegment?.key,
      url: fragment.initSegment?.url,
    })),
    resourcePathBuilder: (index, ref) => {
      const extension = inferExtensionFromUrl(ref.url || '', 'bin')
      const fileName = `map-${String(index + 1).padStart(3, '0')}.${extension}`
      return {
        localPath: path.posix.join('maps', fileName),
        outputPath: path.join(outputDirectoryPath, 'maps', fileName),
      }
    },
    requestByteRangeBuilder: ref => createHlsMapRequestByteRange({
      byteRange: ref.byteRange,
      key: ref.key,
      url: ref.url || '',
    }),
    signal: request.signal,
  })

  const fragmentPaths = plan.fragments.map((fragment, index) => {
    const extension = inferExtensionFromUrl(fragment.url, fragment.part ? 'm4s' : 'ts')
    const fragmentIndex = typeof fragment.index === 'number' ? fragment.index : index
    const fileName = `${String(fragmentIndex + 1).padStart(5, '0')}.${extension}`
    return path.posix.join('segments', fileName)
  })
  const cachedFragmentNumbers: number[] = []
  const deferredFragments: number[] = []
  if (requestedFragmentIndexes) {
    const existing = await Promise.all(fragmentPaths.map(relativePath =>
      hasCachedFragment(path.join(outputDirectoryPath, relativePath))))
    plan.fragments.forEach((fragment, index) => {
      const sourceIndex = fragment.index ?? index
      if (existing[index] && (request.requireAllFragments || !requestedFragmentIndexes.has(sourceIndex))) {
        requestedFragmentIndexes.delete(sourceIndex)
        cachedFragmentNumbers.push(sourceIndex + 1)
      } else if (!requestedFragmentIndexes.has(sourceIndex) && request.requireAllFragments) {
        if (request.onlyRequestedFragments) deferredFragments.push(sourceIndex + 1)
        else requestedFragmentIndexes.add(sourceIndex)
      }
    })
  }
  const fragmentsToDownload = plan.fragments.flatMap((fragment, index) => {
    const sourceIndex = fragment.index ?? index
    if (requestedFragmentIndexes && !requestedFragmentIndexes.has(sourceIndex)) return []
    return [{ ...fragment, outputRelativePath: fragmentPaths[index], sourceIndex }]
  })
  const initialCompletedFragments = cachedFragmentNumbers.length

  const bufferProcessors: EmbeddedBrowserFragmentBufferProcessor[] = []
  if (request.preprocessFragments) {
    bufferProcessors.push(preprocessFragment as EmbeddedBrowserFragmentBufferProcessor)
  }
  if (request.httpRetryScope) {
    bufferProcessors.push((buffer, _fragment, response) => checkedHlsPayload(buffer, response.headers.get('content-type') || ''))
  }
  if (plan.fragments.some(fragment => isLocallyDecryptedHlsMethod(fragment.key?.method))) {
    bufferProcessors.push((buffer, fragment) => {
      const hlsFragment = fragment as EmbeddedBrowserHlsLocalDownloadFragment
      return decryptHlsLocalResource({
        buffer,
        key: hlsFragment.key,
        keyRefs,
        sequence: hlsFragment.sequence,
      })
    })
  }

  let downloadError: Error | undefined
  const downloader = new EmbeddedBrowserFragmentDownloader({
    bufferProcessors,
    bufferSink: async (buffer, fragment, signal) => {
      const hlsFragment = fragment as EmbeddedBrowserHlsLocalDownloadFragment
      const sourceIndex = getFragmentSourceIndex(fragment)
      const relativePath = hlsFragment.outputRelativePath
        || (sourceIndex >= 0 ? fragmentPaths[sourceIndex] : undefined)
      if (!relativePath) {
        throw new Error(`HLS 分片 #${sourceIndex + 1} 缺少输出路径`)
      }
      const outputPath = path.join(outputDirectoryPath, relativePath)
      const tempPath = `${outputPath}.${randomUUID()}.part`
      try {
        if (!buffer.byteLength) throw new Error('HLS_INCOMPLETE')
        await writeFile(tempPath, new Uint8Array(buffer), { signal })
        throwIfHlsDownloadAborted(signal)
        await rename(tempPath, outputPath)
      } catch (error) {
        await rm(tempPath, { force: true }).catch(() => undefined)
        throw error
      }
    },
    fetch: request.fetch,
    fragments: fragmentsToDownload,
    headers: plan.headers,
    maxRetries: request.maxRetries,
    httpRetryScope: request.httpRetryScope,
    signal: request.signal,
    thread: plan.suggestedThreadCount || 6,
  })

  const fragmentReceivedBytes = new Map<number, number>()
  const fragmentTotalBytes = new Map<number, number>()
  const downloadStartedAt = Date.now()
  let lastProgressEmitAt = 0

  const emitDownloadProgress = (force = false) => {
    const now = Date.now()
    if (!force && now - lastProgressEmitAt < 220) {
      return
    }
    lastProgressEmitAt = now
    const bytesReceived = Array.from(fragmentReceivedBytes.values()).reduce((sum, value) => sum + value, 0)
    const bytesTotal = Array.from(fragmentTotalBytes.values()).reduce((sum, value) => sum + value, 0)
    const elapsedSeconds = Math.max((now - downloadStartedAt) / 1000, 0.001)
    const speedBps = bytesReceived > 0 ? bytesReceived / elapsedSeconds : 0
    const etaSeconds = bytesTotal > 0 && speedBps > 0
      ? Math.max(0, Math.round((bytesTotal - bytesReceived) / speedBps))
      : undefined
    request.onEvent?.({
      bytesReceived,
      bytesTotal: bytesTotal > 0 ? bytesTotal : undefined,
      completedFragments: initialCompletedFragments + downloader.success,
      etaSeconds,
      message: '',
      speedBps: speedBps > 0 ? speedBps : undefined,
      stage: 'downloading-fragments',
      status: 'running',
      totalFragments: plan.fragments.length,
    })
  }

  request.onEvent?.({
    cachedFragmentNumbers: cachedFragmentNumbers.length ? cachedFragmentNumbers : undefined,
    missingFragmentNumbers: deferredFragments.length ? deferredFragments : undefined,
    completedFragments: initialCompletedFragments,
    message: requestedFragmentIndexes?.size
      ? `开始重试 ${fragmentsToDownload.length} 个失败分片`
      : '开始下载 HLS 分片',
    stage: 'downloading-fragments',
    status: 'running',
    totalFragments: plan.fragments.length,
  })
  downloader.on('start', (fragment) => {
    if (!request.httpRetryScope) return
    request.onEvent?.({
      fragmentNumber: getFragmentSourceIndex(fragment) + 1,
      fragmentState: 'downloading',
      message: '',
      stage: 'downloading-fragments',
      status: 'running',
    })
  })
  downloader.on('completed', (_buffer, fragment) => {
    const fragmentNumber = getFragmentSourceIndex(fragment) + 1
    request.onEvent?.({
      completedFragments: initialCompletedFragments + downloader.success,
      fragmentNumber,
      fragmentState: 'completed',
      message: `已写入分片 #${fragmentNumber}`,
      stage: 'downloading-fragments',
      status: 'running',
      totalFragments: plan.fragments.length,
    })
  })
  downloader.on('downloadError', (fragment, error, attempt, willRetry) => {
    const sourceIndex = Math.max(0, getFragmentSourceIndex(fragment))
    request.onEvent?.({
      completedFragments: initialCompletedFragments + downloader.success,
      error: error.message,
      fragmentNumber: sourceIndex + 1,
      fragmentState: willRetry ? 'retrying' : 'failed',
      message: `分片 #${sourceIndex + 1} 第 ${attempt} 次下载失败：${error.message}`,
      stage: 'downloading-fragments',
      status: 'running',
      totalFragments: plan.fragments.length,
    })
    if (!willRetry) downloadError ||= error
  })
  downloader.on('itemProgress', (fragment, done, receivedLength, contentLength) => {
    const sourceIndex = Math.max(0, getFragmentSourceIndex(fragment))
    fragmentReceivedBytes.set(sourceIndex, receivedLength)
    const knownTotal = fragment.byteRange?.length || contentLength || fragmentTotalBytes.get(sourceIndex) || 0
    if (knownTotal > 0) {
      fragmentTotalBytes.set(sourceIndex, knownTotal)
    }
    emitDownloadProgress(done)
  })
  downloader.on('bufferSinkError', (fragment, error) => {
    const sourceIndex = getFragmentSourceIndex(fragment)
    downloadError ||= error
    request.onEvent?.({
      error: error.message,
      fragmentNumber: sourceIndex + 1,
      fragmentState: 'failed',
      message: `写入分片失败：#${sourceIndex + 1} ${error.message}`,
      stage: 'downloading-fragments',
      status: 'running',
    })
  })

  if (request.signal?.aborted) {
    downloader.destroy()
    throw createHlsDownloadAbortError()
  }

  try {
    await new Promise<void>((resolve, reject) => {
      downloader.on('allCompleted', () => {
        resolve()
      })
      downloader.on('aborted', () => {
        reject(createHlsDownloadAbortError())
      })
      downloader.on('error', (message) => {
        reject(new Error(message))
      })
      downloader.on('failed', (_, errors, blockedBy) => {
        const firstErrorFragment = Array.from(errors)[0]
        const fragmentIndex = firstErrorFragment
          ? Math.max(0, getFragmentSourceIndex(firstErrorFragment))
          : 0
        const failure = blockedBy || downloadError || new Error(`下载分片失败：#${fragmentIndex + 1}`)
        request.onEvent?.({
          completedFragments: initialCompletedFragments + downloader.success,
          error: failure.message,
          failedFragments: Array.from(errors)
            .map(fragment => getFragmentSourceIndex(fragment) + 1)
            .filter(value => value > 0)
            .concat(deferredFragments)
            .sort((left, right) => left - right),
          message: failure.message,
          stage: 'error',
          status: 'error',
          totalFragments: plan.fragments.length,
        })
        reject(failure)
      })
      if (fragmentsToDownload.length) downloader.start()
      else resolve()
    })
  } finally {
    downloader.destroy()
  }

  if (deferredFragments.length) {
    const error = new HlsPendingFragmentsError()
    request.onEvent?.({
      completedFragments: initialCompletedFragments + fragmentsToDownload.length,
      failedFragments: deferredFragments, message: error.message, stage: 'error', status: 'error',
      totalFragments: plan.fragments.length,
    })
    throw error
  }

  request.onEvent?.({
    completedFragments: plan.fragments.length,
    message: '开始重写本地 playlist',
    stage: 'rewriting-playlist',
    status: 'running',
    totalFragments: plan.fragments.length,
  })
  const existingPlaylistContent = await filterExistingPlaylistFragments({
    fragmentPaths,
    fragments: plan.fragments,
    outputDirectoryPath,
  })
  if (request.requireAllFragments && existingPlaylistContent.fragments.length !== plan.fragments.length) {
    throw new Error('HLS_INCOMPLETE')
  }
  const playlistText = buildLocalPlaylist({
    fragmentPaths: existingPlaylistContent.fragmentPaths,
    fragments: existingPlaylistContent.fragments.map(clearLocallyDecryptedHlsKeys),
    keyRefs,
    manualKeyBase64: normalizedManualKeyBase64 || undefined,
    mapRefs,
    resourceFragments: existingPlaylistContent.fragments,
  })
  const playlistPath = path.join(outputDirectoryPath, 'local-playlist.m3u8')
  await writeFile(playlistPath, playlistText, 'utf8')

  request.onEvent?.({
    completedFragments: plan.fragments.length,
    message: '本地 playlist 重写完成',
    stage: 'rewriting-playlist',
    status: 'running',
    totalFragments: plan.fragments.length,
  })

  return {
    downloadedFragmentCount: plan.fragments.length,
    keyCount: keyRefs.size,
    mapCount: mapRefs.size,
    playlistPath,
    workDirectoryPath: outputDirectoryPath,
  }
}

type HlsLocalDownload = (
  request: EmbeddedBrowserHlsLocalDownloadRequest,
) => Promise<EmbeddedBrowserHlsLocalDownloadResult>

type HlsLocalDownloadEvent = Parameters<
  NonNullable<EmbeddedBrowserHlsLocalDownloadRequest['onEvent']>
>[0]

export type HlsTaskExecutionEvent = Omit<HlsLocalDownloadEvent, 'message' | 'stage'> & {
  track?: 'audio' | 'video'
  ffmpegSpeedText?: string
  message?: string
  outputPath?: string
  processedSeconds?: number
  stage: HlsLocalDownloadEvent['stage'] | 'ffmpeg'
}

export type HlsTaskOutputResult = {
  ffmpegPath: string
  outputPath: string
}

export type HlsTaskExecutorOptions = {
  downloadToLocalWorkDirectory?: HlsLocalDownload
}

export class HlsTaskExecutor {
  private readonly downloadLocal: HlsLocalDownload

  constructor(options: HlsTaskExecutorOptions = {}) {
    this.downloadLocal = options.downloadToLocalWorkDirectory
      || downloadEmbeddedBrowserHlsToLocalWorkDirectory
  }

  downloadToLocalWorkDirectory(request: EmbeddedBrowserHlsLocalDownloadRequest) {
    return this.downloadLocal(request)
  }

  async executePlanToOutput(request: {
    beforeCompleted?: () => Promise<void> | void
    fetch?: EmbeddedBrowserFragmentFetch
    ffmpegPath?: string
    fragmentIndexes?: number[]
    onlyRequestedFragments?: boolean
    manualKeyBase64?: string
    onEvent?: (event: HlsTaskExecutionEvent) => void
    outputPath: string
    plan: EmbeddedBrowserHlsDownloadPlan
    runFfmpeg: (input: {
      durationSeconds?: number
      ffmpegPath?: string
      manifestUrl: string
      onProgress: (progress: {
        processedSeconds?: number
        speedText?: string
      }) => void
      outputPath: string
      signal?: AbortSignal
    }) => Promise<HlsTaskOutputResult>
    signal?: AbortSignal
    workDirectoryPath: string
  }): Promise<HlsTaskOutputResult> {
    const retryFragments = request.fragmentIndexes?.map(index => index + 1)
    const totalFragments = request.plan.fragmentCount || request.plan.fragments.length
    request.onEvent?.({
      completedFragments: retryFragments
        ? Math.max(0, totalFragments - retryFragments.length)
        : undefined,
      failedFragments: retryFragments,
      message: retryFragments
        ? `开始重试 ${retryFragments.length} 个失败分片`
        : '开始准备本地 HLS 下载任务',
      stage: retryFragments ? 'downloading-fragments' : 'preparing',
      status: 'running',
      totalFragments,
    })

    const localDownloadResult = await this.downloadLocal({
      fetch: request.fetch,
      fragmentIndexes: request.fragmentIndexes,
      onlyRequestedFragments: request.onlyRequestedFragments,
      manualKeyBase64: request.manualKeyBase64,
      onEvent: event => request.onEvent?.(event),
      plan: {
        fragments: request.plan.fragments,
        headers: request.plan.headers,
        manifestUrl: request.plan.manifestUrl,
        suggestedThreadCount: request.plan.suggestedThreadCount,
      },
      preprocessFragments: true,
      requireAllFragments: true,
      httpRetryScope: new FragmentHttpRetryScope(),
      signal: request.signal,
      workDirectoryPath: request.workDirectoryPath,
    })

    request.onEvent?.({
      completedFragments: totalFragments,
      message: retryFragments
        ? '失败分片已补齐，开始交给 ffmpeg'
        : '本地 playlist 已生成，开始交给 ffmpeg',
      stage: 'ffmpeg',
      status: 'running',
      totalFragments,
    })

    const result = await request.runFfmpeg({
      durationSeconds: request.plan.durationSeconds,
      ffmpegPath: request.ffmpegPath,
      manifestUrl: localDownloadResult.playlistPath,
      onProgress: progress => request.onEvent?.({
        completedFragments: totalFragments,
        ffmpegSpeedText: progress.speedText,
        processedSeconds: progress.processedSeconds,
        stage: 'ffmpeg',
        status: 'running',
        totalFragments,
      }),
      outputPath: request.outputPath,
      signal: request.signal,
    })

    await request.beforeCompleted?.()
    request.onEvent?.({
      completedFragments: totalFragments,
      message: 'HLS 下载完成',
      outputPath: result.outputPath,
      stage: 'completed',
      status: 'success',
      totalFragments,
    })
    return result
  }
}

export const defaultHlsTaskExecutor = new HlsTaskExecutor()

export const downloadHlsToLocalWorkDirectory = (
  defaultHlsTaskExecutor.downloadToLocalWorkDirectory.bind(defaultHlsTaskExecutor)
)
