import type { IpcMainInvokeEvent, WebContents, WebFrameMain } from 'electron';
import { MAX_CANCELLABLE_BINARY_READS } from '../../src/shared/binary-fetch';
import { onWorkspaceDocumentRelease } from '../service/workspaceLibraryRoute';

import { trustedWorkspaceFrame, type IpcWorkspace } from './workspace-frame';
export type BinaryReadWorkspace = IpcWorkspace;

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Pending = { frame: WebFrameMain; cancel: () => void };

export function createBinaryReadRegistry(workspace?: BinaryReadWorkspace) {
  const owners = new WeakMap<WebContents, { pending: Map<string, Pending>; detach: () => void }>();

  function trustedFrame(event: IpcMainInvokeEvent, id: string) {
    if (typeof id !== 'string' || !REQUEST_ID.test(id)) return null;
    return trustedWorkspaceFrame(workspace, event);
  }

  return {
    register(event: IpcMainInvokeEvent, id: string, cancel: () => void) {
      const frame = trustedFrame(event, id);
      if (!frame) throw new Error('Invalid binary request context');
      const sender = event.sender;
      let owner = owners.get(sender);
      if (!owner) {
        const pending = new Map<string, Pending>();
        const detach = onWorkspaceDocumentRelease(sender, () => {
          for (const entry of pending.values()) entry.cancel();
        });
        owner = { pending, detach };
        owners.set(sender, owner);
      }
      if (owner.pending.has(id)) throw new Error('Duplicate binary request');
      if (owner.pending.size >= MAX_CANCELLABLE_BINARY_READS) throw new Error('Too many binary requests');
      const entry = { frame, cancel };
      owner.pending.set(id, entry);
      return () => {
        if (owner.pending.get(id) !== entry) return;
        owner.pending.delete(id);
        if (!owner.pending.size) {
          owners.delete(sender);
          owner.detach();
        }
      };
    },
    abort(event: IpcMainInvokeEvent, id: string) {
      const frame = trustedFrame(event, id);
      const entry = frame && owners.get(event.sender)?.pending.get(id);
      if (!entry || entry.frame !== frame) return false;
      entry.cancel();
      return true;
    },
  };
}
