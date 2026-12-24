// Window backgrounds work in every shell. Viewer layout (floating artwork,
// auto-hiding chrome, ambient video) is a separate capability.
export const SHELLS = [
  { id: 'omniflow.immersive', nameKey: 'shell.appearance.style.immersive', immersiveViewers: true, toolbarInset: 6, toolbarActions: ['media', 'view'] },
  { id: 'omniflow.classic', nameKey: 'shell.appearance.style.classic', immersiveViewers: false, toolbarInset: 0, toolbarActions: ['view', 'media'] },
] as const;
export type ShellId = typeof SHELLS[number]['id'];
export const DEFAULT_SHELL_ID = SHELLS[0].id;

export function workspaceShell(id?: string) {
  return SHELLS.find(shell => shell.id === id) ?? SHELLS[0];
}

export function resolveShellId(id?: string): ShellId {
  return workspaceShell(id).id;
}
