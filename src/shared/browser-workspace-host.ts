// Coordinates and active browser views are local to one window in the library workspace.
export interface BrowserWorkspaceHost {
  windowId: string
  libraryId: number
}

export interface EmbeddedBrowserBounds {
  x: number
  y: number
  width: number
  height: number
  bottomRadius?: number
  squareRight?: boolean
}
