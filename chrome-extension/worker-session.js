import {
  CollectorError, folderPage, ids, imageSource, locationOf, native, requireValid, same, taskOf, uuid, validId,
} from './worker-native.js'

const expired = new Set(['sessionChanged', 'notConnected', 'notSignedIn', 'versionMismatch', 'desktopOffline'])
const rejected = new Set([
  'invalidRequest', 'versionMismatch', 'invalidSource', 'blockedSource', 'notSignedIn',
  'notConnected', 'accessDenied', 'busy', 'targetInvalid', 'catalogUnavailable',
])
const badTarget = code => code === 'targetInvalid' || code === 'accessDenied'
const finished = task => ['saved', 'failed', 'cancelled'].includes(task.state)
const codeOf = error => error instanceof CollectorError ? error.message : 'internalError'
const scopeValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value)
const validPair = value => validId(value?.libraryId) && validId(value.parentId)
const candidate = source => ({ id: crypto.randomUUID(), source, expiresAt: Date.now() + 10 * 60_000 })

export function createCollector(api) {
  const { local, session } = api.storage
  let profileId, active, boot, connecting, offlineNotice
  let pending = {}
  let notices = {}
  const claims = new Map()
  let writes = Promise.resolve()

  // Only numeric destinations and outstanding request identities survive a restart.
  async function account({ connectionId, accountScope, target }) {
    requireValid(uuid(connectionId) && scopeValid(accountScope), 'internalError')
    const key = `collector:${profileId}:${accountScope}`
    const data = (await local.get(key))[key]
    const recent = (data?.recent ?? []).filter(validPair).slice(0, 4).map(ids)
    const outstanding = (data?.outstanding ?? []).filter(item =>
      validPair(item) && uuid(item.requestId) && Number.isFinite(item.createdAt))
      .map(item => ({ ...ids(item), requestId: item.requestId, createdAt: item.createdAt }))
    return {
      key, connectionId, accountScope, recent, outstanding,
      target: validPair(target) ? ids(target) : null,
      locations: [], tasks: [], initialized: false, revision: 0, targetRevision: 0,
    }
  }

  async function load() {
    profileId = (await local.get('profileId')).profileId
    if (!uuid(profileId)) {
      profileId = crypto.randomUUID()
      await local.set({ profileId })
    }
    const { collector } = await session.get('collector')
    if (collector?.profileId !== profileId) return
    pending = collector.pending ?? {}
    if (uuid(collector.connectionId) && scopeValid(collector.accountScope)) active = await account(collector)
  }

  async function ready() {
    await (boot ??= load().catch(error => { boot = undefined; throw error }))
    const stale = Object.keys(pending).filter(id => pending[id].expiresAt <= Date.now())
    for (const id of stale) delete pending[id]
    if (stale.length) await persist()
  }

  function persist(owner) {
    const collector = { profileId, pending }
    if (active) {
      const { connectionId, accountScope, target } = active
      Object.assign(collector, { connectionId, accountScope, target })
    }
    const state = structuredClone({ collector })
    const record = owner && structuredClone({ [owner.key]: { recent: owner.recent, outstanding: owner.outstanding } })
    const next = writes.then(async () => {
      await session.set(state)
      if (record) await local.set(record)
    })
    writes = next.catch(() => {})
    return next
  }

  function changed(windowId) {
    const event = windowId === undefined ? { type: 'changed' } : { type: 'changed', windowId }
    void api.runtime.sendMessage(event).catch(() => {}) // No open panel is normal.
  }

  async function reset(reason, owner) {
    active = undefined
    offlineNotice = reason
    claims.clear()
    pending = {}
    notices = {}
    await persist(owner)
    changed()
  }

  async function call(owner, action, fields) {
    requireValid(active === owner, 'sessionChanged')
    try {
      const result = await native(api, profileId, owner.connectionId, action, fields)
      requireValid(active === owner, 'sessionChanged')
      return result
    } catch (error) {
      if (owner === active && expired.has(codeOf(error))) await reset(codeOf(error))
      throw error
    }
  }

  function remember(owner, location) {
    owner.recent = [ids(location), ...owner.recent.filter(p => !same(p, location))].slice(0, 4)
    owner.locations = [location, ...owner.locations.filter(p => !same(p, location)
      && (same(p, owner.target) || owner.recent.some(id => same(id, p))))]
  }

  function forget(owner, pair) {
    if (same(owner.target, pair)) owner.target = null
    owner.recent = owner.recent.filter(p => !same(p, pair))
    owner.locations = owner.locations.filter(p => !same(p, pair))
  }

  function updateTasks(owner, tasks) {
    // A queue acknowledgment can arrive before desktop resolves the actual location.
    const waiting = new Set(owner.outstanding.map(t => t.requestId))
    const displayed = new Set(owner.tasks.filter(t => t.location).map(t => t.requestId))
    for (const task of tasks.slice().reverse()) {
      if (!waiting.has(task.requestId)) continue
      if (badTarget(task.error)) forget(owner, task)
      else if (task.location && !displayed.has(task.requestId)) remember(owner, task.location)
    }
    owner.tasks = tasks
    owner.revision++
    const terminal = new Set(tasks.filter(finished).map(t => t.requestId))
    owner.outstanding = owner.outstanding.filter(t => !terminal.has(t.requestId))
  }

  function recordTask(owner, task) {
    const previous = owner.tasks.find(t => t.requestId === task.requestId)
    if (previous && finished(previous)) return previous
    updateTasks(owner, [task, ...owner.tasks.filter(t => t !== previous)])
    return task
  }

  // Resolve labels when a panel opens or is manually refreshed, never on progress polls.
  async function resolveLocations(owner) {
    const { recent, target } = owner
    const pairs = recent.slice()
    if (target && !pairs.some(p => same(p, target))) pairs.push(target)
    const locations = await Promise.all(pairs.map(async pair => {
      try {
        const { location } = await call(owner, 'resolve', pair)
        return locationOf(location, pair)
      } catch (error) {
        if (!badTarget(codeOf(error))) throw error
        return null
      }
    }))
    requireValid(active === owner, 'sessionChanged')
    if (recent !== owner.recent || target !== owner.target) return
    owner.locations = locations.filter(Boolean)
    pairs.forEach((pair, i) => { if (!locations[i]) forget(owner, pair) })
  }

  async function fetchTasks(owner) {
    const revision = owner.revision
    const { tasks } = await call(owner, 'tasks')
    requireValid(Array.isArray(tasks), 'internalError')
    const oldCount = owner.outstanding.length
    const recent = owner.recent
    if (revision === owner.revision) updateTasks(owner, tasks.map(value => taskOf(value)))
    if (!owner.initialized || owner.resolveRequested) {
      owner.resolveRequested = false
      await resolveLocations(owner)
      owner.initialized = true
    }
    if (recent !== owner.recent || oldCount !== owner.outstanding.length) {
      await persist(owner)
      changed()
    }
  }

  function refresh(owner, resolve) {
    if (resolve) owner.resolveRequested = true
    owner.refreshing ??= fetchTasks(owner).finally(() => { owner.refreshing = undefined })
    return owner.refreshing
  }

  function snapshot(windowId) {
    const owner = active
    const state = { connected: !!owner, recent: [], tasks: [] }
    if (pending[windowId]) state.pending = { id: pending[windowId].id }
    if (notices[windowId] || offlineNotice) state.notice = notices[windowId] || offlineNotice
    if (owner) {
      const find = pair => owner.locations.find(p => same(p, pair))
      state.connectionId = owner.connectionId
      state.target = find(owner.target)
      state.recent = owner.recent.map(find).filter(Boolean)
      const present = new Set(owner.tasks.map(t => t.requestId))
      const missing = owner.outstanding.filter(t => !present.has(t.requestId)).map(t => ({ ...t, state: 'unknown' }))
      state.tasks = [...missing, ...owner.tasks]
    }
    return state
  }

  async function connect() {
    requireValid(!connecting && !active, 'busy')
    connecting = true
    try {
      const { connectionId, accountScope } = await native(api, profileId, undefined, 'connect')
      active = await account({ connectionId, accountScope })
      offlineNotice = undefined
      notices = {}
      await persist()
      await refresh(active)
      changed()
    } catch (error) {
      if (active) await reset(codeOf(error))
      throw error
    } finally {
      connecting = false
    }
  }

  async function stage(windowId, source) {
    requireValid(!pending[windowId], 'pendingExists')
    claims.delete(windowId)
    const item = candidate(source)
    pending[windowId] = item
    delete notices[windowId]
    await persist()
    changed(windowId)
    return { pending: { id: item.id } }
  }

  async function discard(windowId) {
    claims.delete(windowId)
    delete notices[windowId]
    if (pending[windowId]) {
      delete pending[windowId]
      await persist()
    }
  }

  async function setTarget(owner, message) {
    requireValid(validPair(message))
    const revision = ++owner.targetRevision
    const pair = ids(message)
    try {
      const { location } = await call(owner, 'resolve', pair)
      requireValid(owner.targetRevision === revision, 'conflict')
      const resolved = locationOf(location, pair)
      owner.target = pair
      delete notices[message.windowId]
      remember(owner, resolved)
      await persist(owner)
      changed()
      return { location: resolved }
    } catch (error) {
      if (active === owner && owner.targetRevision === revision && badTarget(codeOf(error))) {
        forget(owner, pair)
        await persist(owner)
        changed()
      }
      throw error
    }
  }

  async function save(owner, message, quick = false) {
    const { windowId, id } = message
    requireValid(validPair(message) && (id === undefined) !== (message.source === undefined))
    const item = id === undefined ? null : pending[windowId]
    if (id !== undefined) requireValid(item && id === item.id, 'conflict')
    const source = imageSource(item ? item.source : message.source)
    requireValid(owner.outstanding.length < 100, 'busy')
    const requestId = crypto.randomUUID()
    const destination = ids(message)
    const marker = { requestId, ...destination, createdAt: Date.now() }
    if (item) delete pending[windowId]
    if (item || quick) claims.set(windowId, requestId)
    delete notices[windowId]
    owner.outstanding.unshift(marker)
    // Consume a pending gesture once. A lost acknowledgment can only be queried, never replayed.
    let sent = false
    try {
      await persist(owner)
      requireValid(active === owner, 'sessionChanged')
      sent = true
      const reply = await native(api, profileId, owner.connectionId, 'save', { requestId, ...destination, source })
      requireValid(active === owner, 'sessionChanged')
      const result = taskOf(reply.task, requestId)
      requireValid(same(result, destination), 'internalError')
      const task = recordTask(owner, result)
      await persist(owner)
      changed()
      return { task }
    } catch (error) {
      // A newer session may already own this scope. Do not rewrite its recovery list.
      if (owner !== active) throw new CollectorError('sessionChanged')
      const code = codeOf(error)
      if (!sent || rejected.has(code)) {
        owner.outstanding = owner.outstanding.filter(t => t.requestId !== requestId)
        // Only restore an explicitly refused selection in the original, still-open window.
        if (claims.get(windowId) === requestId && !pending[windowId]) {
          if (item && code !== 'invalidSource' && code !== 'blockedSource') pending[windowId] = item
          else if (quick && (badTarget(code) || code === 'catalogUnavailable')) pending[windowId] = candidate(source)
        }
      }
      if (badTarget(code)) forget(owner, destination)
      if (expired.has(code)) await reset(code, owner)
      else {
        await persist(owner)
        changed()
      }
      throw error
    } finally {
      if (claims.get(windowId) === requestId) claims.delete(windowId)
    }
  }

  async function image(windowId, source, choose) {
    await ready()
    try {
      if (choose || !active?.target) await stage(windowId, imageSource(source))
      else await save(active, { windowId, ...active.target, source: imageSource(source) }, true)
    } catch (error) {
      notices[windowId] = codeOf(error)
      changed(windowId)
    }
  }

  async function handle(message) {
    const { type, windowId, requestId, libraryId, parentId, cursor } = message
    await ready()
    if (type === 'connect') {
      await connect()
      return snapshot(windowId)
    }
    if (type === 'state' || type === 'refresh') {
      if (active && (!active.initialized || type === 'refresh')) {
        const owner = active
        const { target, targetRevision } = owner
        await refresh(owner, message.resolve === true)
        if (active === owner && target && !owner.target && owner.targetRevision === targetRevision) {
          notices[windowId] = 'targetInvalid'
        }
      }
      return snapshot(windowId)
    }
    if (type === 'discard') {
      requireValid(pending[windowId] && pending[windowId].id === message.id, 'conflict')
      await discard(windowId)
      changed(windowId)
      return
    }
    const owner = active
    requireValid(owner, 'notConnected')
    requireValid(owner.connectionId === message.connectionId, 'sessionChanged')
    switch (type) {
      case 'disconnect':
        await reset()
        await native(api, profileId, owner.connectionId, 'disconnect')
        return snapshot(windowId)
      case 'stage': return stage(windowId, imageSource(message.source))
      case 'save': return save(owner, message)
      case 'target': return setTarget(owner, message)
      case 'clearTarget':
        owner.targetRevision++
        owner.target = null
        await persist()
        changed()
        return
      case 'clearRecent':
        owner.recent = []
        owner.locations = owner.locations.filter(p => same(p, owner.target))
        await persist(owner)
        changed()
        return
      case 'libraries':
      case 'folders': {
        const folder = type === 'folders'
        const fields = {}
        if (folder) {
          requireValid(validId(libraryId) && (parentId === undefined || validId(parentId)))
          fields.libraryId = libraryId
          fields.includeFiles = true
          if (parentId !== undefined) fields.parentId = parentId
        }
        if (cursor !== undefined) {
          requireValid(folder ? typeof cursor === 'string' && cursor.trim() && cursor.length <= 4096 : validId(cursor))
          fields.cursor = cursor
        }
        const reply = await call(owner, type, fields)
        if (folder) return folderPage(reply, fields)
        requireValid(Array.isArray(reply.libraries), 'internalError')
        const result = { libraries: reply.libraries.map(({ id, name }) => ({ id, name })) }
        if (reply.next !== undefined) result.next = reply.next
        return result
      }
      case 'cancel':
      case 'recheck':
      case 'locate': {
        requireValid(uuid(requestId))
        const reply = await call(owner, type, { requestId })
        if (type === 'locate') return
        const task = recordTask(owner, taskOf(reply.task, requestId))
        await persist(owner)
        changed()
        return { task }
      }
      default: throw new CollectorError('invalidRequest')
    }
  }

  async function command(message) {
    try { return { ok: true, ...await handle(message) } }
    catch (error) { return { ok: false, error: codeOf(error) } }
  }

  async function closeWindow(windowId) {
    if (!boot && !(await session.get('collector')).collector?.pending?.[windowId]) return
    await ready()
    await discard(windowId)
  }

  return { command, image, closeWindow }
}
