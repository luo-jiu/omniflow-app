/**
 * Stable page-global contract for capture actions.
 *
 * Capability owners wrap these methods for their own resource IDs. The base
 * implementation delegates only to the target MSE page adapter.
 */
/* eslint-disable @typescript-eslint/ban-ts-comment */
// This body fragment is compiled to JavaScript, sliced, and injected into the page runtime.
// @ts-nocheck
export function embeddedBrowserPageProbeHostApiBody() {
  globalScope.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__ = {
    bindCaptureTransport(prefix: string) {
      if (captureTransport.prefix === prefix) return
      captureTransport.prefix = prefix
      msePageAdapter?.publishTracks()
    },
    clearSavedMseTracks(tracks, force = false) {
      return msePageAdapter?.clearSavedTracks(tracks, force)
    },
    clearCatchMediaCache(groupId?: string) {
      return msePageAdapter?.clear(groupId)
    },
    exportResource(resourceKey: string) {
      const normalizedResourceKey = String(resourceKey || '')
      return normalizedResourceKey.startsWith('mse-stream:')
        ? msePageAdapter?.exportResource(normalizedResourceKey)
        : false
    },
    getCatchToolkitState() {
      return msePageAdapter?.getState()
    },
    installedAt: Date.now(),
    openResource() {
      // Buffered media is presented by the host in the visible guest document.
      return false
    },
    readResource(resourceKey: string) {
      const normalizedResourceKey = String(resourceKey || '')
      return normalizedResourceKey.startsWith('mse-stream:')
        ? msePageAdapter?.readResource(normalizedResourceKey)
        : Promise.resolve(null)
    },
    setPlayerTargetMode(mode) {
      return msePageAdapter?.setPlayerTargetMode(mode) ?? false
    },
    restartCatchMediaCapture() {
      return msePageAdapter?.restart()
    },
    seen,
    updateCatchToolkitState(payload: Partial<ProbeCatchToolkitState>) {
      for (const key of [
        'autoDownloadOnComplete',
        'autoSeekToBufferedEnd',
        'muteWhileAutoSeeking',
        'clearCacheOnComplete',
        'restartAlwaysFromBeginning',
        'saveEveryGigabyte',
        'trimExtraMediaHeaders',
      ] as const) {
        if (typeof payload[key] === 'boolean') catchToolkitProjection[key] = payload[key]
      }
      for (const key of ['manualFileName', 'regexRule', 'selectorRule'] as const) {
        if (typeof payload[key] === 'string') catchToolkitProjection[key] = payload[key]
      }
      return msePageAdapter?.getState()
    },
  }
}
