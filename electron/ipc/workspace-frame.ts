import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';

export interface IpcWorkspace {
  getMainWindow: (sender: WebContents) => BrowserWindow | null;
  appDocumentUrl: string;
}

/** Only the workspace's own top-level document may start or cancel native transfers. */
export function trustedWorkspaceFrame(workspace: IpcWorkspace | undefined, event: IpcMainInvokeEvent) {
  if (!workspace) return null;
  try {
    const owner = workspace.getMainWindow(event.sender);
    const frame = event.senderFrame;
    if (!owner || owner.isDestroyed() || owner.webContents !== event.sender || event.sender.isDestroyed()
      || !frame || frame.detached || frame.isDestroyed() || frame !== event.sender.mainFrame) return null;
    const url = new URL(frame.url);
    url.hash = '';
    return url.href === new URL(workspace.appDocumentUrl).href ? frame : null;
  } catch { return null; }
}
