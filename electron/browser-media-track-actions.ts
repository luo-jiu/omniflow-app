// Runs through contextBridge.executeInMainWorld before the site's scripts. The
// standard API has a setter but no getter for a site's registered queue actions.
// Keep the callbacks in their original world. Only these two transport actions
// are observable; there is no app API, Electron object or IPC in this function.
export function observeSiteTrackActions() {
  const session = navigator.mediaSession
  if (!session) return
  const original = session.setActionHandler
  const actions = new Map<MediaSessionAction, MediaSessionActionHandler>()
  session.setActionHandler = function (action, handler) {
    original.call(this, action, handler)
    if (this !== session || (action !== 'previoustrack' && action !== 'nexttrack')) return
    if (handler) actions.set(action, handler)
    else actions.delete(action)
    document.dispatchEvent(new Event('omniflow-media-actions-changed'))
  }
  for (const action of ['previoustrack', 'nexttrack'] as const) {
    document.addEventListener('omniflow-media-query-' + action, event => {
      if (actions.has(action)) event.preventDefault()
    })
    document.addEventListener('omniflow-media-invoke-' + action, () => {
      actions.get(action)?.({ action })
    })
  }
}
