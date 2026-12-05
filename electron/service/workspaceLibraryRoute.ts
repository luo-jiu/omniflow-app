import type { WebContents } from 'electron'
import { workspaceLibraryId } from '../../src/shared/workspace-library-route'

export { workspaceLibraryId }

export function ownsWorkspaceLibrary(contents: WebContents, libraryId: unknown) {
  return typeof libraryId === 'number' && workspaceLibraryId(contents.mainFrame.url) === libraryId
}

/** By default a different library releases the document's native capabilities. */
export function onWorkspaceDocumentRelease(contents: WebContents, release: () => void, retainAcrossLibraries = false) {
  let library = workspaceLibraryId(contents.getURL())
  const onNavigate = (details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (!details.isMainFrame) return
    const next = workspaceLibraryId(details.url)
    if (!details.isSameDocument || (!retainAcrossLibraries && next !== library)) release()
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
