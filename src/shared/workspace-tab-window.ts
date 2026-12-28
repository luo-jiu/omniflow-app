export const WORKSPACE_WINDOW_STACK = 'workspace-tab-window:stack'
export const WORKSPACE_WINDOW_PREPARE = 'workspace-tab-window:prepare'
export const WORKSPACE_WINDOW_CONTROL = 'workspace-tab-window:control'
export const WORKSPACE_WINDOW_CLOSED = 'workspace-tab-window:closed'

export type WorkspaceWindowAction = 'move' | 'show' | 'show-passive' | 'hide' | 'park' | 'raise' | 'drop' | 'focus' | 'close'
export type WorkspaceWindowCloseReason = 'closed' | 'invalidated'
export interface WorkspaceWindowPoint { x: number; y: number }
export interface WorkspaceWindowOpening {
  /** Cursor in global screen DIP; primary content area in renderer CSS pixels. */
  pointer: WorkspaceWindowPoint
  contentSize?: { width: number; height: number }
}

export interface WorkspaceWindowLayer { id: string; visible: boolean; fullscreen: boolean }

/** CSS coordinates relative to the top-left of the receiving tab strip. */
export function containsTabRailPoint(x: number, y: number, width: number, height: number) {
  return x >= 0 && x < width && y >= 0 && y < height
}

export interface WorkspaceTabWindowBridge {
  isSystemMemoryLow(): boolean
  /** Private memory of this renderer process, shared by all tabs hosted in it. */
  getRendererPrivateBytes(): Promise<number | null>
  onStack(listener: (frontToBack: WorkspaceWindowLayer[]) => void): () => void
  prepare(id: string, opening: WorkspaceWindowOpening): string | null
  control(id: string, action: WorkspaceWindowAction, point?: WorkspaceWindowPoint): void
  onClosed(listener: (id: string, reason: WorkspaceWindowCloseReason) => void): () => void
}

export function isWorkspaceChildId(id: unknown): id is string {
  return typeof id === 'string' && id !== 'main' && /^[a-z\d-]{1,100}$/i.test(id)
}
