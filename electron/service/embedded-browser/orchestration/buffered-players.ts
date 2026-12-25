import type { WebContentsView } from 'electron'
import { BufferedPlayerTarget, type BufferedPlayerRequest, type BufferedPlayerFrame } from './buffered-player-target'
import { afterBufferedCaptureNavigation } from '../../embeddedBrowserViewLifecycle'
import {
  type EmbeddedBrowserCatchToolkitStatePayload,
  createEmbeddedBrowserPlayerTargetModeScript,
} from '../../embeddedBrowserCatchToolkitPageBridge'
import {
  updateEmbeddedBrowserCatchToolkitState,
  getEmbeddedBrowserCatchToolkitState,
  runEmbeddedBrowserCatchToolkitAction,
} from '../../embeddedBrowserCatchToolkitActionService'
import { runtimeLogger } from '../../../runtimeLogger'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import {
  type CaptureFrames, createMissingCatchToolkitProbeState, getEmbeddedBrowserFrameList, mergeCatchToolkitStatePayloads,
} from './capture-frames'
import type { createMseQueues } from './mse-queues'

type PlayerViews = {
  getView: (tabId: string) => WebContentsView | null
  withView: CaptureFrames['withEmbeddedBrowserView']
  lastUrl: (tabId: string) => string | undefined
}

export function createBufferedPlayers(
  { getView, withView, lastUrl }: PlayerViews,
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'getSnapshot' | 'resolvePageResourceKey' | 'removeMseTrack'> | null,
  queues: Pick<ReturnType<typeof createMseQueues>, 'enqueueEmbeddedBrowserMseControl' | 'clearEmbeddedBrowserMseSpoolFiles'>,
) {
  const bufferedPlayerTargets = new WeakMap<WebContentsView, BufferedPlayerTarget>()
  const cancelBufferedPlayerStarts = new WeakMap<WebContentsView, () => void>()
  const pendingPlayerRefresh = new WeakSet<WebContentsView>()
  const playerRefreshTimers = new Map<WebContentsView, ReturnType<typeof setTimeout>>()

  function startBufferedPlayer(tabId: string, view: WebContentsView, status: 'idle' | 'released' = 'idle') {
    bufferedPlayerTargets.set(view, new BufferedPlayerTarget(status))
    scheduleBufferedPlayerRefresh(tabId, view)
  }

  function startBufferedPlayerAfterNavigation(tabId: string, view: WebContentsView, expectedUrl?: string) {
    // Capture installs its probe before reloading. Polls in the outgoing document
    // can read preferences, but only the document that survives the reload gets a player target.
    const cancel = afterBufferedCaptureNavigation(view.webContents, url => {
      cancelBufferedPlayerStarts.delete(view)
      if (getView(tabId) !== view) return
      const changedPage = expectedUrl !== undefined && url !== expectedUrl
      startBufferedPlayer(tabId, view, changedPage ? 'released' : 'idle')
    })
    cancelBufferedPlayerStarts.set(view, cancel)
  }

  function forgetBufferedPlayer(view: WebContentsView) {
    cancelBufferedPlayerStarts.get(view)?.()
    cancelBufferedPlayerStarts.delete(view)
    bufferedPlayerTargets.get(view)?.dispose()
    bufferedPlayerTargets.delete(view)
    pendingPlayerRefresh.delete(view)
    clearTimeout(playerRefreshTimers.get(view))
    playerRefreshTimers.delete(view)
  }

  function scheduleBufferedPlayerRefresh(tabId: string, view: WebContentsView) {
    const target = bufferedPlayerTargets.get(view)
    if (!target) return
    if (playerRefreshTimers.has(view)) {
      pendingPlayerRefresh.add(view)
      return
    }
    // Page hints only request a fresh observation. They never supply a command or a target.
    const timer = setTimeout(() => {
      if (bufferedPlayerTargets.get(view) !== target || getView(tabId) !== view) {
        playerRefreshTimers.delete(view)
        return
      }
      pendingPlayerRefresh.delete(view)
      void inspectBufferedPlayers(tabId, 'observe').finally(() => {
        if (playerRefreshTimers.get(view) !== timer) return
        playerRefreshTimers.delete(view)
        if (pendingPlayerRefresh.delete(view)) scheduleBufferedPlayerRefresh(tabId, view)
      })
    }, 120)
    playerRefreshTimers.set(view, timer)
  }

  async function inspectBufferedPlayers(
    tabId: string,
    request: BufferedPlayerRequest,
    preferences?: Partial<EmbeddedBrowserCatchToolkitStatePayload>,
  ) {
    const view = getView(tabId)
    if (!view) return null
    const target = bufferedPlayerTargets.get(view)
    const inspect = async () => {
      if (getView(tabId) !== view || bufferedPlayerTargets.get(view) !== target) return null
      const frames = getEmbeddedBrowserFrameList(view)
      const top = view.webContents.mainFrame
      const entries = await Promise.all(frames.map(async frame => {
        try {
          const id = frame.processId + ':' + frame.frameToken
          const execute = (script: string) => frame.executeJavaScript(script)
          const state = preferences
            ? await updateEmbeddedBrowserCatchToolkitState(execute, preferences)
            : await getEmbeddedBrowserCatchToolkitState(execute)
          if (!state) return null
          return { id, state, frame, execute }
        } catch {
          return null // A subframe can detach between enumeration and inspection.
        }
      }))
      if (view.webContents.isDestroyed() || top !== view.webContents.mainFrame || bufferedPlayerTargets.get(view) !== target) return null
      const current = entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null && !entry.frame.detached)
      const merged = mergeCatchToolkitStatePayloads(current.map(entry => entry.state))
      if (!merged || !target) return { state: merged, performed: false }
      const activeFrames: BufferedPlayerFrame[] = current.map(({ id, state, execute, frame }) => ({
        id, state,
        setMode: async mode => {
          if (frame.detached || bufferedPlayerTargets.get(view) !== target) return false
          const needsPreferences = (mode === 'auto' || mode === 'confirm') && (
            state.autoSeekToBufferedEnd !== merged.autoSeekToBufferedEnd ||
            state.restartAlwaysFromBeginning !== merged.restartAlwaysFromBeginning ||
            state.muteWhileAutoSeeking !== merged.muteWhileAutoSeeking
          )
          const script = createEmbeddedBrowserPlayerTargetModeScript(mode, state.diagnostics.installedAt, needsPreferences ? {
            autoSeekToBufferedEnd: merged.autoSeekToBufferedEnd,
            restartAlwaysFromBeginning: merged.restartAlwaysFromBeginning,
            muteWhileAutoSeeking: merged.muteWhileAutoSeeking,
          } : undefined)
          return (await execute(script)) === true
        },
        restart: () => runEmbeddedBrowserCatchToolkitAction(
          script => frame.executeJavaScript(script, true), 'restartCatchMediaCapture', state.diagnostics.installedAt,
        ),
      }))
      const { performed, ...selection } = await target.reconcile(activeFrames, request)
      return { state: { ...merged, ...selection }, performed }
    }
    try {
      return target ? await target.serialize(inspect) : await inspect()
    } catch (error) {
      runtimeLogger.warn('embedded browser buffered player inspection failed', { error: String(error), tabId, request })
      return null
    }
  }

  async function handleGetCatchToolkitState(tabId: string) {
    const result = await inspectBufferedPlayers(tabId, 'observe')
    if (result?.state) return result.state
    return withView(tabId, createMissingCatchToolkitProbeState)
  }

  async function handleUpdateCatchToolkitState(tabId: string, payload: Partial<EmbeddedBrowserCatchToolkitStatePayload>) {
    const toggling = typeof payload.autoSeekToBufferedEnd === 'boolean' || typeof payload.restartAlwaysFromBeginning === 'boolean'
    const request = !toggling ? 'observe' : payload.autoSeekToBufferedEnd || payload.restartAlwaysFromBeginning ? 'enable' : 'disable'
    return (await inspectBufferedPlayers(tabId, request, payload))?.state ?? null
  }

  async function handleClearCatchMediaCache(tabId: string) {
    return withView(tabId, async (view) => {
      try {
        const snapshot = getRuntime()?.getSnapshot(tabId)
        const clearKeys = snapshot?.status === 'active'
          ? snapshot.resources.filter(item => item.resourceType === 'mse-stream').map(item => getRuntime()?.resolvePageResourceKey(tabId, item.id)).filter((key): key is string => Boolean(key))
          : []
        const frames = getEmbeddedBrowserFrameList(view)
        const executors = frames.length
          ? frames.map(frame => (script: string) => frame.executeJavaScript(script, true))
          : [(script: string) => view.webContents.executeJavaScript(script, true)]
        const results = await Promise.all(executors.map(execute => runEmbeddedBrowserCatchToolkitAction(execute, 'clearCatchMediaCache').catch(() => false)))
        if (clearKeys.length) {
          for (const key of clearKeys) getRuntime()?.removeMseTrack(tabId, key)
          await queues.enqueueEmbeddedBrowserMseControl(tabId, async () => {
            for (const resourceKey of clearKeys) await queues.clearEmbeddedBrowserMseSpoolFiles({ tabId, resourceKey })
          })
        }
        return results.some(Boolean) || clearKeys.length > 0
      } catch (error) {
        runtimeLogger.warn('embedded browser catch toolkit clear cache failed', {
          error: error instanceof Error ? error.message : String(error),
          tabId: String(tabId || '').trim(),
          url: view.webContents.getURL() || lastUrl(String(tabId || '').trim()) || '',
        })
        return false
      }
    }).then((result) => Boolean(result))
  }

  return {
    startBufferedPlayer, startBufferedPlayerAfterNavigation, forgetBufferedPlayer, scheduleBufferedPlayerRefresh,
    inspectBufferedPlayers, handleGetCatchToolkitState, handleUpdateCatchToolkitState, handleClearCatchMediaCache,
    dispose() {
      for (const view of playerRefreshTimers.keys()) forgetBufferedPlayer(view)
    },
  }
}
