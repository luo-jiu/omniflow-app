export const WORKSPACE_WINDOW_STACK = 'workspace-tab-window:stack'
export const WORKSPACE_WINDOW_PREPARE = 'workspace-tab-window:prepare'
export const WORKSPACE_WINDOW_CONTROL = 'workspace-tab-window:control'
export const WORKSPACE_WINDOW_CLOSED = 'workspace-tab-window:closed'

export type WorkspaceWindowAction = 'move' | 'show' | 'show-passive' | 'hide' | 'park' | 'raise' | 'drop' | 'focus' | 'close'
export type WorkspaceWindowCloseReason = 'closed' | 'invalidated'
export interface WorkspaceWindowPoint { x: number; y: number }

export interface WorkspaceWindowLayer { id: string; visible: boolean; fullscreen: boolean }

export interface WorkspaceTabWindowBridge {
  onStack(listener: (frontToBack: WorkspaceWindowLayer[]) => void): () => void
  prepare(id: string): string | null
  control(id: string, action: WorkspaceWindowAction, point?: WorkspaceWindowPoint): void
  onClosed(listener: (id: string, reason: WorkspaceWindowCloseReason) => void): () => void
}

export function isWorkspaceChildId(id: unknown): id is string {
  return typeof id === 'string' && id !== 'main' && /^[a-z\d-]{1,100}$/i.test(id)
}
