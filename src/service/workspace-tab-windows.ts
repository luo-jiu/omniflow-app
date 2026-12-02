import type { WorkspaceWindowLayer, WorkspaceWindowAction, WorkspaceWindowCloseReason, WorkspaceWindowOpening, WorkspaceWindowPoint } from '@/shared/workspace-tab-window'

export function canOpenWorkspaceWindow() {
  return Boolean(window.electronWindow?.newWorkspace)
}

export function openWorkspaceWindow(libraryId: number) {
  return window.electronWindow?.newWorkspace?.(libraryId)
}

export function supportsWorkspaceTabWindows(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronWorkspaceTabWindows)
}

export function openWorkspaceTabWindow(id: string, opening: WorkspaceWindowOpening): Window | null {
  const frameName = window.electronWorkspaceTabWindows?.prepare(id, opening)
  return frameName ? window.open('about:blank', frameName) : null
}

export function controlWorkspaceTabWindow(id: string, action: WorkspaceWindowAction, point?: WorkspaceWindowPoint) {
  window.electronWorkspaceTabWindows?.control(id, action, point)
}

export function onWorkspaceTabWindowClosed(listener: (id: string, reason: WorkspaceWindowCloseReason) => void): () => void {
  return window.electronWorkspaceTabWindows?.onClosed(listener) ?? (() => undefined)
}

export function onWorkspaceTabWindowStack(listener: (frontToBack: WorkspaceWindowLayer[]) => void): () => void {
  return window.electronWorkspaceTabWindows?.onStack(listener) ?? (() => undefined)
}
