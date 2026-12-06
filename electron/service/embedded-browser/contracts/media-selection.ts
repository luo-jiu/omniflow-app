/** Library file links are issued by the library service for the current action.
 * Captured inputs can only be addressed through the owning tab and opaque ID. */
export type WorkspaceMediaFile =
  | { source: 'library'; libraryId: number; url: string; name: string }
  | { source: 'capture'; tabId: string; resourceId: string }

export type WorkspaceMediaTrack = 'audio' | 'video'

export type WorkspaceMediaSelectionRequest = (
  | { operation: 'compress'; file: WorkspaceMediaFile }
  | { operation: 'extract'; file: WorkspaceMediaFile; track: WorkspaceMediaTrack }
  | { operation: 'transcode'; file: WorkspaceMediaFile; outputFormat: string }
  | { operation: 'merge'; video: WorkspaceMediaFile; audio: WorkspaceMediaFile }
) & { outputDirectoryPath?: string; startId?: string }

export type WorkspaceMediaStart = {
  libraryId: number
  operation: string
  inputs: string[]
}

export function mediaStartInput(source: { source: 'library'; name: string } | { source: 'capture'; tabId: string; resourceId: string }) {
  return JSON.stringify(source.source === 'library' ? ['library', source.name] : ['capture', source.tabId, source.resourceId])
}
