import type { WebContents } from 'electron'

/** Called after authenticating the renderer and main frame as a full workspace. */
export function workspaceLibraryId(url: string): number | null {
  try {
    const match = /^#\/libraries\/([1-9]\d*)\/?(?:\?.*)?$/.exec(new URL(url).hash)
    const libraryId = match ? Number(match[1]) : 0
    return Number.isSafeInteger(libraryId) && libraryId > 0 ? libraryId : null
  } catch { return null }
}

export function ownsWorkspaceLibrary(contents: WebContents, libraryId: unknown) {
  return typeof libraryId === 'number' && workspaceLibraryId(contents.mainFrame.url) === libraryId
}

/** A query change keeps the same library. A reload, crash or different library ends its native work. */
export function onWorkspaceDocumentRelease(contents: WebContents, release: () => void) {
  let library = workspaceLibraryId(contents.getURL())
  const onNavigate = (details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (!details.isMainFrame) return
    const next = workspaceLibraryId(details.url)
    if (!details.isSameDocument || next !== library) release()
    library = next
  }
  contents.on('render-process-gone', release)
  contents.on('did-start-navigation', onNavigate)
  contents.once('destroyed', release)
  return () => {
    contents.off('did-start-navigation', onNavigate)
    contents.off('render-process-gone', release)
    contents.off('destroyed', release)
  }
}
