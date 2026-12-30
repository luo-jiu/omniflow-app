const HOST = 'com.loyce.omniflow.collector'
const ERRORS = new Set([
  'invalidRequest', 'versionMismatch', 'desktopOffline', 'notSignedIn', 'notConnected',
  'accessDenied', 'sessionChanged', 'targetInvalid', 'invalidSource', 'blockedSource',
  'notImage', 'tooLarge', 'unavailable', 'uploadFailed', 'cancelled', 'timeout', 'busy',
  'internalError', 'taskMissing', 'conflict', 'catalogUnavailable',
])

export class CollectorError extends Error {}
export const uuid = value => typeof value === 'string'
  && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value)

export function requireValid(condition, error = 'invalidRequest') {
  if (!condition) throw new CollectorError(error)
}

export function imageSource(source) {
  requireValid(typeof source === 'string' && source.length <= 8192
    && /^https?:\/\/[^/]/iu.test(source) && !/[\\\p{Cc}]/u.test(source), 'invalidSource')
  let url
  try { url = new URL(source) } catch { throw new CollectorError('invalidSource') }
  requireValid(!url.username && !url.password && !url.port, 'blockedSource')
  url.hash = ''
  requireValid(url.href.length <= 8192, 'invalidSource')
  return url.href
}

export const validId = value => Number.isSafeInteger(value) && value > 0
export const ids = ({ libraryId, parentId }) => ({ libraryId, parentId })
export const same = (a, b) => a?.libraryId === b?.libraryId && a?.parentId === b?.parentId

export function locationOf(value, expected) {
  requireValid(validId(value?.libraryId) && validId(value.parentId)
    && typeof value.libraryName === 'string' && typeof value.path === 'string'
    && (!expected || same(value, expected)), 'internalError')
  return { ...ids(value), libraryName: value.libraryName, path: value.path }
}

const treeThemes = /^(?:material|outline|minimal-(?:(?:colored-outline|soft-fill|full-fill|inner-tint)-)?(?:light|dark))$/

function treeEntry(item, mixed) {
  const { type, id, name, icon } = item ?? {}
  const file = mixed && type === 'file'
  requireValid(typeof name === 'string' && name.trim() && name.length <= (file ? 512 + 1 + 80 : 512)
    && !/[\\/\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(name) && !/^\.\.?$/.test(name.trim()), 'internalError')
  if (!mixed) {
    requireValid(type === undefined && validId(id), 'internalError')
    return { id, name }
  }
  requireValid(typeof icon === 'string', 'internalError')
  if (file) {
    requireValid(/^[a-z0-9_-]{1,48}$/.test(icon) && !icon.startsWith('folder-'), 'internalError')
    return { type, name, icon }
  }
  requireValid(type === 'dir' && validId(id) && /^folder-(base|comic|gallery|asmr|audio|video)$/.test(icon), 'internalError')
  return { type, id, name, icon }
}

export function folderPage(reply, { libraryId, parentId }) {
  const location = locationOf(reply.location)
  requireValid(location.libraryId === libraryId && (parentId === undefined || location.parentId === parentId), 'internalError')
  // Older desktops ignore includeFiles and return only folders.
  const mixed = Object.hasOwn(reply, 'entries')
  const key = mixed ? 'entries' : 'folders'
  const items = reply[key]
  requireValid(Array.isArray(items) && items.length <= 50, 'internalError')
  const page = { location, [key]: Array.from(items, item => treeEntry(item, mixed)) }
  if (mixed && reply.iconTheme !== undefined) {
    requireValid(typeof reply.iconTheme === 'string' && treeThemes.test(reply.iconTheme), 'internalError')
    page.iconTheme = reply.iconTheme
  }
  if (reply.next !== undefined) {
    requireValid(typeof reply.next === 'string' && reply.next.trim() && reply.next.length <= 4096, 'internalError')
    page.next = reply.next
  }
  return page
}

export function taskOf(value, requestId) {
  requireValid(uuid(value?.requestId) && (!requestId || value.requestId === requestId)
    && validId(value.libraryId) && validId(value.parentId) && Number.isFinite(value.createdAt)
    && ['queued', 'reading', 'uploading', 'saved', 'unknown', 'failed', 'cancelled'].includes(value.state),
  'internalError')
  const { state, createdAt, fileName, location, percent, error } = value
  const task = { requestId: value.requestId, ...ids(value), state, createdAt }
  if (location) task.location = locationOf(location, task)
  if (Number.isFinite(percent)) task.percent = percent
  if (typeof fileName === 'string') task.fileName = fileName
  if (ERRORS.has(error)) task.error = error
  return task
}

export async function native(api, profileId, connectionId, action, fields) {
  const request = { v: 1, profileId, action, ...fields }
  if (connectionId) request.connectionId = connectionId
  let timer
  let reply
  try {
    reply = await Promise.race([
      api.runtime.sendNativeMessage(HOST, request),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new CollectorError('timeout')), 30_000)
      }),
    ])
  } catch (error) {
    if (error instanceof CollectorError) throw error
    throw new CollectorError('desktopOffline')
  } finally {
    clearTimeout(timer)
  }
  requireValid(reply?.ok === true, reply?.ok === false && ERRORS.has(reply.error) ? reply.error : 'internalError')
  return reply
}
