/** Extracts the library ID from a workspace detail URL. Callers establish the frame's identity separately. */
export function workspaceLibraryId(url: string): number | null {
  try {
    const match = /^#\/libraries\/([1-9]\d*)\/?(?:\?.*)?$/.exec(new URL(url).hash)
    const libraryId = match ? Number(match[1]) : 0
    return Number.isSafeInteger(libraryId) && libraryId > 0 ? libraryId : null
  } catch { return null }
}
