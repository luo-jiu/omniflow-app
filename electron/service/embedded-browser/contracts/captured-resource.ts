import { parsePlayerInventory, type CapturePlayerInventory } from './resource-players'

export const CAPTURE_MODES = [
  'off', 'network', 'buffered', 'search', 'network+buffered', 'network+search', 'buffered+search', 'deep',
] as const
export const CAPTURE_FEATURES = ['network', 'buffered', 'search'] as const
export type CaptureFeature = typeof CAPTURE_FEATURES[number]
export type DeepSearchReloadResult = 'reloaded' | 'protected' | 'unavailable'

// 'deep' is the original all-features mode, including in older IPC snapshots.
const captureFeatures: Record<CaptureMode, readonly CaptureFeature[]> = {
  off: [],
  network: ['network'],
  buffered: ['buffered'],
  search: ['search'],
  'network+buffered': ['network', 'buffered'],
  'network+search': ['network', 'search'],
  'buffered+search': ['buffered', 'search'],
  deep: CAPTURE_FEATURES,
}

export function isCaptureFeatureEnabled(mode: CaptureMode, feature: CaptureFeature) {
  return captureFeatures[mode].includes(feature)
}

export function hasPageCapture(mode: CaptureMode) {
  return mode !== 'network' && mode !== 'off'
}

export function changeCaptureFeature(mode: CaptureMode, feature: CaptureFeature, enabled: boolean): CaptureMode {
  const next = CAPTURE_MODES.find(candidate => CAPTURE_FEATURES.every(key =>
    isCaptureFeatureEnabled(candidate, key) === (key === feature ? enabled : isCaptureFeatureEnabled(mode, key))
  ))
  return next ?? mode
}

export const CAPTURED_RESOURCE_KINDS = [
  'manifest',
  'media',
  'image',
  'subtitle',
  'document',
  'key',
  'other',
] as const

export type CaptureMode = typeof CAPTURE_MODES[number]
export type CapturedResourceKind = typeof CAPTURED_RESOURCE_KINDS[number]
export type CapturedResourceSource = 'network' | 'probe'
export type CapturedResourceStreamType = 'audio' | 'video'

export const MSE_WRITE_FAILURE_CODES = [
  'MSE_SPOOL_TRACK_LIMIT', 'MSE_SPOOL_TOTAL_LIMIT', 'MSE_SPOOL_DISK_FULL',
  'MSE_SPOOL_WRITE_FAILED', 'MSE_CAPTURE_INCOMPLETE',
] as const
export type MseWriteFailure = { code: typeof MSE_WRITE_FAILURE_CODES[number]; writtenBytes: number }

export function isMseWriteFailureCode(value: unknown): value is MseWriteFailure['code'] {
  return MSE_WRITE_FAILURE_CODES.some(code => code === value)
}

export type CapturedResourceContextProjection = {
  hasAuthorization: boolean
  hasCookie: boolean
  headerNames: string[]
}

export type UmpProgress = { itag: number; received: number; total?: number; issue?: 'limit' | 'invalid' }

export type CapturedResourceProjection = {
  capturedAt: number
  contentLength?: number
  context?: CapturedResourceContextProjection
  ext?: string
  id: string
  kind: CapturedResourceKind
  method?: string
  mimeType?: string
  name?: string
  pageTitle?: string
  resourceType?: string
  playerId?: number
  playerDocument?: string
  source: CapturedResourceSource
  statusCode?: number
  mseGroupId?: string
  mseComplete?: boolean
  mseWriteFailure?: MseWriteFailure
  ump?: UmpProgress
  streamType?: CapturedResourceStreamType
  tabId: string
  url: string
}

export function isServiceWorkerTimingResource(resource: Pick<CapturedResourceProjection, 'source' | 'resourceType'>) {
  return resource.source === 'probe' && resource.resourceType === 'service-worker'
}

export function isHlsResource(resource: Pick<CapturedResourceProjection, 'kind' | 'ext' | 'mimeType' | 'url'>) {
  if (resource.kind !== 'manifest') return false
  const extension = resource.ext?.trim().toLowerCase()
  const mime = resource.mimeType?.split(';', 1)[0].trim().toLowerCase()
  return extension === 'm3u8' || extension === 'm3u'
    || mime?.includes('mpegurl') === true || mime === 'application/octet-stream-m3u8'
    || /\.m3u8?(?:$|[?#])/i.test(resource.url)
}

export function getCapturedTrackRole(resource: Pick<CapturedResourceProjection, 'streamType' | 'mimeType'>): CapturedResourceStreamType | undefined {
  if (resource.streamType) return resource.streamType
  const mime = resource.mimeType?.toLowerCase()
  if (mime?.startsWith('audio/')) return 'audio'
  if (mime?.startsWith('video/')) return 'video'
  return undefined
}

export type BufferedLibrarySelection = { trackId: string; audioTrackId?: string }

export type BufferedLibraryExportResult =
  | { ok: true; outputPath: string; stagingDirectory: string; receiptId?: string }
  | { ok: false; error?: string; cancelled?: boolean }

export interface BufferedImportCleanupBridge {
  inspectCaptureTempFiles(): Promise<{ count: number; bytes: number; legacyCount: number; legacyBytes: number; legacyWorkCount: number; legacyWorkBytes: number; sizesIncomplete?: boolean }>
  clearCaptureTempFiles(): Promise<{ removedCount: number; removedBytes: number; failedCount: number }>
  openLegacyCaptureTempFolder(): Promise<boolean>
  openLegacyCaptureWorkFolder(): Promise<boolean>
  releaseBufferedImportForCleanup(directory: string): Promise<boolean>
}

export interface BufferedLibraryBridge extends BufferedImportCleanupBridge {
  stageBufferedLibraryExport(tabId: string, selection: BufferedLibrarySelection): Promise<BufferedLibraryExportResult>
  finishBufferedLibraryExport(tabId: string, receiptId: string, imported: boolean): Promise<void>
}

export type EmbeddedBrowserCapturedResourceMergePayload = (
  | { audioResourceId: string; videoResourceId: string; networkTrackIds?: never }
  | { networkTrackIds: [string, string]; audioResourceId?: never; videoResourceId?: never }
) & {
  startId?: string
  ffmpegPath?: string
  outputDirectoryPath?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export function isNetworkM4sResource(resource: CapturedResourceProjection) {
  if (resource.source !== 'network' || resource.kind !== 'media') return false
  const url = URL.parse(resource.url)
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return false
  const mime = resource.mimeType?.split(';', 1)[0].trim().toLowerCase()
  return resource.ext?.toLowerCase() === 'm4s' || /\.m4s$/i.test(url.pathname)
    || mime === 'application/m4s' || mime === 'audio/iso.segment' || mime === 'video/iso.segment'
}

export function isNetworkM4sPair(resources: readonly CapturedResourceProjection[]) {
  if (resources.length !== 2) return false
  const [first, second] = resources
  return first.id !== second.id && first.tabId === second.tabId && resources.every(isNetworkM4sResource)
}

export type ResourceStateStamp = {
  incarnation: number
  revision: number
  tabId: string
}

export type ActiveResourceStateSnapshot = ResourceStateStamp & {
  playerInventory?: CapturePlayerInventory
  captureMode: CaptureMode
  resources: CapturedResourceProjection[]
  status: 'active'
}

export type DisposedResourceStateSnapshot = ResourceStateStamp & {
  status: 'disposed'
}

export type ResourceStateSnapshot =
  | ActiveResourceStateSnapshot
  | DisposedResourceStateSnapshot

export type ResourceStateUpsertChange = ResourceStateStamp & {
  playerInventory?: CapturePlayerInventory
  resources: CapturedResourceProjection[]
  type: 'upsert'
}

export type ResourceStateRemoveChange = ResourceStateStamp & {
  reason: 'ttl' | 'clear' | 'capacity'
  resourceIds: string[]
  type: 'remove'
}

export type ResourceStateActiveResetCause =
  | 'capacity'
  | 'clear'
  | 'navigation'
  | 'register'
  | 'replace'

export type ResourceStateDisposeCause =
  | 'app-dispose'
  | 'tab-dispose'
  | 'web-contents-dispose'

export type ResourceStateResetChange = ResourceStateStamp & (
  | {
    captureMode: CaptureMode
    cause: ResourceStateActiveResetCause
    playerInventory?: CapturePlayerInventory
    status: 'active'
    type: 'reset'
  }
  | {
    cause: ResourceStateDisposeCause
    status: 'disposed'
    type: 'reset'
  }
)

export type ResourceStateModeChange = ResourceStateStamp & {
  captureMode: CaptureMode
  type: 'mode'
}

export type ResourceStateChange =
  | ResourceStateModeChange
  | ResourceStateRemoveChange
  | ResourceStateResetChange
  | ResourceStateUpsertChange

export type CapturedResourceReduceResult = {
  decision: 'applied' | 'ignored' | 'invalid' | 'resync'
  state: ResourceStateSnapshot | null
}

const captureModeSet = new Set<string>(CAPTURE_MODES)
const resourceKindSet = new Set<string>(CAPTURED_RESOURCE_KINDS)
const resourceSourceSet = new Set<string>(['network', 'probe'])
const streamTypeSet = new Set<string>(['audio', 'video'])
const activeResetCauseSet = new Set<string>([
  'capacity',
  'clear',
  'navigation',
  'register',
  'replace',
])
const disposeCauseSet = new Set<string>([
  'app-dispose',
  'tab-dispose',
  'web-contents-dispose',
])
const headerNamePattern = /^[!#$%&'*+\-.^_`|~0-9a-z]+$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readRequiredString(record: Record<string, unknown>, key: string) {
  const value = record[key]
  return typeof value === 'string' && value.trim() ? value : null
}

function readOptionalString(record: Record<string, unknown>, key: string) {
  const value = record[key]
  if (value === undefined) return undefined
  return typeof value === 'string' && value.trim() ? value : null
}

function readNumber(record: Record<string, unknown>, key: string, integer = false) {
  const value = record[key]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return integer && !Number.isInteger(value) ? null : value
}

function readOptionalNumber(record: Record<string, unknown>, key: string, integer = false) {
  if (record[key] === undefined) return undefined
  return readNumber(record, key, integer)
}

function parseStamp(record: Record<string, unknown>): ResourceStateStamp | null {
  const incarnation = readNumber(record, 'incarnation', true)
  const revision = readNumber(record, 'revision', true)
  const tabId = readRequiredString(record, 'tabId')
  if (incarnation === null || incarnation === 0 || revision === null || !tabId) return null
  return { incarnation, revision, tabId }
}

function parseContext(value: unknown): CapturedResourceContextProjection | null | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  if (
    typeof value.hasAuthorization !== 'boolean'
    || typeof value.hasCookie !== 'boolean'
    || !Array.isArray(value.headerNames)
  ) {
    return null
  }
  const headerNames: string[] = []
  for (const name of value.headerNames) {
    if (typeof name !== 'string' || !headerNamePattern.test(name)) return null
    headerNames.push(name.toLowerCase())
  }
  return {
    hasAuthorization: value.hasAuthorization,
    hasCookie: value.hasCookie,
    headerNames,
  }
}

function parseResource(value: unknown): CapturedResourceProjection | null {
  if (!isRecord(value)) return null
  const capturedAt = readNumber(value, 'capturedAt')
  const id = readRequiredString(value, 'id')
  const kind = readRequiredString(value, 'kind')
  const source = readRequiredString(value, 'source')
  const tabId = readRequiredString(value, 'tabId')
  const url = readRequiredString(value, 'url')
  if (
    capturedAt === null
    || !id
    || !kind
    || !resourceKindSet.has(kind)
    || !source
    || !resourceSourceSet.has(source)
    || !tabId
    || !url
  ) {
    return null
  }

  const optionalStrings = ['ext', 'method', 'mimeType', 'name', 'pageTitle', 'resourceType', 'playerDocument'] as const
  const strings: Partial<Record<typeof optionalStrings[number], string>> = {}
  for (const key of optionalStrings) {
    const parsed = readOptionalString(value, key)
    if (parsed === null) return null
    if (parsed !== undefined) strings[key] = parsed
  }
  const contentLength = readOptionalNumber(value, 'contentLength')
  const playerId = readOptionalNumber(value, 'playerId', true)
  if (playerId === null) return null
  const statusCode = readOptionalNumber(value, 'statusCode', true)
  if (contentLength === null || statusCode === null) return null
  const context = parseContext(value.context)
  if (context === null) return null
  const mseGroupId = readOptionalString(value, 'mseGroupId')
  const mseComplete = value.mseComplete
  let mseWriteFailure: MseWriteFailure | undefined
  if (value.mseWriteFailure !== undefined) {
    if (!isRecord(value.mseWriteFailure)) return null
    const { code, writtenBytes } = value.mseWriteFailure
    if (!isMseWriteFailureCode(code) || typeof writtenBytes !== 'number' || !Number.isSafeInteger(writtenBytes)
      || writtenBytes < 0 || writtenBytes !== contentLength || mseComplete !== false) return null
    mseWriteFailure = { code, writtenBytes }
  }
  if (mseGroupId === null || (mseGroupId && !/^[a-z0-9_-]{1,128}$/i.test(mseGroupId))) return null
  if (mseComplete !== undefined && typeof mseComplete !== 'boolean') return null
  if ((mseGroupId || mseComplete !== undefined) && (source !== 'probe' || strings.resourceType !== 'mse-stream')) return null
  const rawStreamType = readOptionalString(value, 'streamType')
  if (rawStreamType === null || (rawStreamType && !streamTypeSet.has(rawStreamType))) return null

  return {
    capturedAt,
    contentLength,
    context,
    ext: strings.ext,
    id,
    kind: kind as CapturedResourceKind,
    method: strings.method,
    mimeType: strings.mimeType,
    name: strings.name,
    pageTitle: strings.pageTitle,
    ...(playerId === undefined ? {} : { playerId }),
    ...(strings.playerDocument && { playerDocument: strings.playerDocument }),
    resourceType: strings.resourceType,
    source: source as CapturedResourceSource,
    statusCode,
    mseGroupId,
    mseComplete,
    mseWriteFailure,
    streamType: rawStreamType as CapturedResourceStreamType | undefined,
    tabId,
    url,
  }
}

function parseResources(value: unknown, tabId: string) {
  if (!Array.isArray(value)) return null
  const resources: CapturedResourceProjection[] = []
  const resourceIds = new Set<string>()
  for (const item of value) {
    const resource = parseResource(item)
    if (!resource || resource.tabId !== tabId || resourceIds.has(resource.id)) return null
    resourceIds.add(resource.id)
    resources.push(resource)
  }
  return resources
}

function parseSnapshot(value: unknown): ResourceStateSnapshot | null {
  if (!isRecord(value)) return null
  const stamp = parseStamp(value)
  if (!stamp) return null
  if (value.status === 'disposed') return { ...stamp, status: 'disposed' }
  if (value.status !== 'active') return null
  const captureMode = readRequiredString(value, 'captureMode')
  const resources = parseResources(value.resources, stamp.tabId)
  const playerInventory = value.playerInventory === undefined ? undefined : parsePlayerInventory(value.playerInventory)
  if (!captureMode || !captureModeSet.has(captureMode) || !resources || playerInventory === null) return null
  return {
    ...stamp,
    captureMode: captureMode as CaptureMode,
    resources,
    ...(playerInventory && { playerInventory }),
    status: 'active',
  }
}

function parseStringArray(value: unknown) {
  if (!Array.isArray(value)) return null
  const result: string[] = []
  const unique = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim() || unique.has(item)) return null
    unique.add(item)
    result.push(item)
  }
  return result
}

function parseChange(value: unknown): ResourceStateChange | null {
  if (!isRecord(value)) return null
  const stamp = parseStamp(value)
  const type = readRequiredString(value, 'type')
  if (!stamp || !type) return null

  if (type === 'upsert') {
    const resources = parseResources(value.resources, stamp.tabId)
    const playerInventory = value.playerInventory === undefined ? undefined : parsePlayerInventory(value.playerInventory)
    return resources && playerInventory !== null ? { ...stamp, resources, type, ...(playerInventory && { playerInventory }) } : null
  }
  if (type === 'remove') {
    const resourceIds = parseStringArray(value.resourceIds)
    return (value.reason === 'ttl' || value.reason === 'clear' || value.reason === 'capacity') && resourceIds
      ? { ...stamp, reason: value.reason, resourceIds, type }
      : null
  }
  if (type === 'mode') {
    const captureMode = readRequiredString(value, 'captureMode')
    return captureMode && captureModeSet.has(captureMode)
      ? { ...stamp, captureMode: captureMode as CaptureMode, type }
      : null
  }
  if (type !== 'reset') return null
  const cause = readRequiredString(value, 'cause')
  if (!cause) return null
  if (value.status === 'disposed' && disposeCauseSet.has(cause)) {
    return { ...stamp, cause: cause as ResourceStateDisposeCause, status: 'disposed', type }
  }
  const captureMode = readRequiredString(value, 'captureMode')
  const playerInventory = value.playerInventory === undefined ? undefined : parsePlayerInventory(value.playerInventory)
  if (
    playerInventory === null || value.status !== 'active'
    || !activeResetCauseSet.has(cause)
    || !captureMode
    || !captureModeSet.has(captureMode)
  ) {
    return null
  }
  return {
    ...stamp,
    captureMode: captureMode as CaptureMode,
    cause: cause as ResourceStateActiveResetCause,
    ...(playerInventory && { playerInventory }),
    status: 'active',
    type,
  }
}

function stateFromReset(change: ResourceStateResetChange): ResourceStateSnapshot {
  if (change.status === 'disposed') {
    return {
      incarnation: change.incarnation,
      revision: change.revision,
      status: 'disposed',
      tabId: change.tabId,
    }
  }
  return {
    captureMode: change.captureMode,
    ...(change.playerInventory && { playerInventory: change.playerInventory }),
    incarnation: change.incarnation,
    resources: [],
    revision: change.revision,
    status: 'active',
    tabId: change.tabId,
  }
}

function applySequentialChange(
  current: ActiveResourceStateSnapshot,
  change: Exclude<ResourceStateChange, ResourceStateResetChange>,
): ActiveResourceStateSnapshot {
  if (change.type === 'mode') return { ...current, captureMode: change.captureMode, revision: change.revision }
  if (change.type === 'remove') {
    const removedIds = new Set(change.resourceIds)
    return {
      ...current,
      resources: current.resources.filter(resource => !removedIds.has(resource.id)),
      revision: change.revision,
    }
  }

  const nextById = new Map(current.resources.map(resource => [resource.id, resource]))
  for (const resource of change.resources) nextById.set(resource.id, resource)
  const resources = Array.from(nextById.values())
  return { ...current, resources, revision: change.revision, ...(change.playerInventory && { playerInventory: change.playerInventory }) }
}

function reduce(
  currentInput: ResourceStateSnapshot | null,
  message: unknown,
): CapturedResourceReduceResult {
  const current = currentInput ? parseSnapshot(currentInput) : null
  if (currentInput && !current) return { decision: 'invalid', state: null }
  const isChange = isRecord(message) && typeof message.type === 'string'
  const incoming = isChange ? parseChange(message) : parseSnapshot(message)
  if (!incoming) return { decision: 'invalid', state: current }

  if (!current) {
    if (!isChange) return { decision: 'applied', state: incoming as ResourceStateSnapshot }
    const change = incoming as ResourceStateChange
    return change.type === 'reset'
      ? { decision: 'applied', state: stateFromReset(change) }
      : { decision: 'resync', state: null }
  }
  if (incoming.tabId !== current.tabId) return { decision: 'invalid', state: current }
  if (incoming.incarnation < current.incarnation) return { decision: 'ignored', state: current }
  if (incoming.incarnation === current.incarnation && incoming.revision <= current.revision) {
    return { decision: 'ignored', state: current }
  }
  if (!isChange) {
    const snapshot = incoming as ResourceStateSnapshot
    if (
      current.status === 'disposed'
      && snapshot.incarnation === current.incarnation
      && snapshot.status === 'active'
    ) {
      return { decision: 'resync', state: current }
    }
    return { decision: 'applied', state: snapshot }
  }

  const change = incoming as ResourceStateChange
  if (incoming.incarnation > current.incarnation) {
    return change.type === 'reset'
      ? { decision: 'applied', state: stateFromReset(change) }
      : { decision: 'resync', state: current }
  }
  if (incoming.revision !== current.revision + 1 || current.status === 'disposed') {
    return { decision: 'resync', state: current }
  }
  if (change.type === 'reset') {
    return { decision: 'applied', state: stateFromReset(change) }
  }
  return {
    decision: 'applied',
    state: applySequentialChange(current, change),
  }
}

export const CapturedResourceContract = {
  parseChange,
  parseResource,
  parseSnapshot,
  reduce,
} as const
