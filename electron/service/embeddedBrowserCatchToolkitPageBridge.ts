import type { CatchToolkitState } from './embedded-browser/cat-catch-port/deep-search/toolkit-state'

export type PlayerTargetStatus = 'idle' | 'waiting' | 'picking' | 'picked' | 'locked' | 'released'
export type PlayerTargetMode = 'auto' | 'pick' | 'off' | 'confirm'

export type EmbeddedBrowserCatchToolkitStatePayload = CatchToolkitState & {
  playerCandidateCount: number
  playerCandidatesPending?: boolean
  playerTargetStatus: PlayerTargetStatus
  audioResourceKey: string
  audioSizeBytes: number
  capturedMediaSizeBytes: number
  currentFileName: string
  diagnostics: {
    appendBufferCount: number
    frameCount?: number
    frameUrl: string
    hookErrors: number
    installedAt: number
    lastAppendAt: number
    lastError: string
    mediaSourceAvailable: boolean
    mediaSourceHooked: boolean
    sourceBufferCount: number
  }
  isCaptureComplete: boolean
  primaryResourceKey: string
  streamCount: number
  videoResourceKey: string
  videoSizeBytes: number
}

export function createEmbeddedBrowserCatchToolkitGetStateScript() {
  return `
    (() => {
      const probe = window.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__
      const handler = probe && typeof probe.getCatchToolkitState === 'function'
        ? probe.getCatchToolkitState
        : null
      return handler ? handler() : null
    })()
  `
}

export function createEmbeddedBrowserCatchToolkitUpdateStateScript(
  payload: Partial<EmbeddedBrowserCatchToolkitStatePayload>,
) {
  return `
    (() => {
      const probe = window.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__
      const handler = probe && typeof probe.updateCatchToolkitState === 'function'
        ? probe.updateCatchToolkitState
        : null
      return handler ? handler(${JSON.stringify(payload)}) : null
    })()
  `
}

export function createEmbeddedBrowserCatchToolkitActionScript(
  action: 'clearCatchMediaCache' | 'restartCatchMediaCapture',
  expectedInstalledAt?: number,
) {
  return `
    (() => {
      const probe = window.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__
      ${checkCatchToolkitDocument(expectedInstalledAt)}
      const handler = probe && typeof probe[${JSON.stringify(action)}] === 'function'
        ? probe[${JSON.stringify(action)}]
        : null
      return handler ? handler() : false
    })()
  `
}

function checkCatchToolkitDocument(expectedInstalledAt?: number) {
  return expectedInstalledAt === undefined ? ''
    : `if (probe?.getCatchToolkitState?.()?.diagnostics?.installedAt !== ${JSON.stringify(expectedInstalledAt)}) return false;`
}

export function createEmbeddedBrowserPlayerTargetModeScript(
  mode: PlayerTargetMode,
  expectedInstalledAt?: number,
  playbackPreferences?: Pick<CatchToolkitState, 'autoSeekToBufferedEnd' | 'muteWhileAutoSeeking' | 'restartAlwaysFromBeginning'>,
) {
  return `(() => {
    const probe = window.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__
    ${checkCatchToolkitDocument(expectedInstalledAt)}
    ${playbackPreferences ? `probe?.updateCatchToolkitState?.(${JSON.stringify(playbackPreferences)});` : ''}
    return Boolean(probe?.setPlayerTargetMode?.(${JSON.stringify(mode)}))
  })()`
}
