// Coordinates and active browser views are local to one window in the library workspace.
export interface BrowserWorkspaceHost {
  windowId: string
  libraryId: number
}
