import type { MseWriteFailure } from '../../contracts/captured-resource'
import type { MseSpoolStore } from '../../processing/mse-spool'

type MseFlushPayload = {
  base64: string
  event: 'mse-flush'
  mseRevision?: number
  spoolOffset: number
  fileName?: string
  mimeType?: string
  resourceKey: string
  streamType?: 'audio' | 'video'
}

export type AuthorizedMseControlPayload = MseFlushPayload | {
  event: 'mse-complete' | 'mse-reset' | 'mse-save'
  checkpoint?: number
  removed?: boolean
  resourceKey: string
  streamType?: 'audio' | 'video'
}

/** Own the flush before enqueueing so an immediate endOfStream cannot finish a pending disk write. */
export function queueMseTrackFlush(
  runtime: {
    getMseTrack: (tabId: string, idOrKey: string) => { id: string; mseWriteFailure?: MseWriteFailure } | null
    updateMseWrite: (tabId: string, id: string, result: 'pending' | 'committed' | MseWriteFailure) => void
  },
  spool: Pick<MseSpoolStore, 'appendCapturedChunk'>,
  tabId: string,
  payload: MseFlushPayload,
  enqueue: (write: () => Promise<void>) => Promise<void>,
  onFailure: (failure: MseWriteFailure) => void,
) {
  const track = runtime.getMseTrack(tabId, payload.resourceKey)
  if (!track || track.mseWriteFailure) return
  runtime.updateMseWrite(tabId, track.id, 'pending')
  return enqueue(async () => {
    // A queued chunk belongs to this track even if a later document reuses its key.
    const current = runtime.getMseTrack(tabId, track.id)
    if (!current || current.mseWriteFailure) return
    const failure = await spool.appendCapturedChunk({
      chunk: Buffer.from(payload.base64, 'base64'),
      fileName: payload.fileName, mimeType: payload.mimeType, offset: payload.spoolOffset,
      resourceKey: payload.resourceKey, revision: payload.mseRevision, streamType: payload.streamType, tabId,
    })
    runtime.updateMseWrite(tabId, track.id, failure ?? 'committed')
    if (failure) onFailure(failure)
  })
}

type AuthorizeMseControlPayloadInput = {
  payload: Record<string, unknown>
  resolveResourceKey: (tabId: string, resourceKey: string) => string | null
  tabId: string
}

const MAX_BASE64_LENGTH = 90 * 1024 * 1024

function normalizeString(value: unknown) {
  return String(value || '').trim()
}

/**
 * Validates the second half of the MSE relay boundary. The page-probe adapter
 * already checks document token/incarnation/navigation; this helper additionally
 * binds a control payload to a resource owned by the current tab.
 */
export function authorizeMseControlPayload(
  input: AuthorizeMseControlPayloadInput,
): AuthorizedMseControlPayload | null {
  const event = input.payload.event
  if (event !== 'mse-complete' && event !== 'mse-flush' && event !== 'mse-reset' && event !== 'mse-save') return null
  const tabId = normalizeString(input.tabId)
  const resourceKey = normalizeString(input.payload.resourceKey)
  if (
    !tabId
    || !resourceKey.startsWith('mse-stream:')
    || input.resolveResourceKey(tabId, resourceKey) !== resourceKey
  ) return null

  const streamType = input.payload.streamType === 'audio' || input.payload.streamType === 'video'
    ? input.payload.streamType
    : undefined
  if (event === 'mse-complete' || event === 'mse-reset' || event === 'mse-save') {
    const checkpoint = input.payload.checkpoint
    if (event === 'mse-save' && typeof checkpoint === 'number' && Number.isSafeInteger(checkpoint) && checkpoint > 0) return { event, resourceKey, streamType, checkpoint }
    return { event, resourceKey, streamType, ...(event === 'mse-reset' && input.payload.removed === true ? { removed: true } : {}) }
  }

  const base64 = normalizeString(input.payload.base64)
  const spoolOffset = input.payload.spoolOffset
  if (
    typeof spoolOffset !== 'number' || !Number.isSafeInteger(spoolOffset) || spoolOffset < 0
    || !base64
    || base64.length > MAX_BASE64_LENGTH
    || base64.length % 4 !== 0
    || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)
  ) return null
  return {
    base64, spoolOffset,
    mseRevision: typeof input.payload.mseRevision === 'number' && Number.isSafeInteger(input.payload.mseRevision) ? input.payload.mseRevision : undefined,
    event,
    fileName: typeof input.payload.fileName === 'string'
      ? input.payload.fileName
      : undefined,
    mimeType: typeof input.payload.mimeType === 'string'
      ? input.payload.mimeType
      : undefined,
    resourceKey,
    streamType,
  }
}
