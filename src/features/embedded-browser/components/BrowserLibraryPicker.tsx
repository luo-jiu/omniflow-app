import { useLayoutEffect, useRef } from 'react';
import { API_CONFIG } from '@/config/api';
import {
  buildPickerSelection, readPickerBranch, readPickerRoot, resolvePickerStartPath,
  type LibraryNodePickerSelection, type PickerNode,
} from '@/features/file-explorer/components/library-node-picker-modal/model';
import { getDesktopDefaultDownloadDirectory } from '@/features/file-explorer/services/desktop-download.api';
import { ensureStorageProviderAvailable } from '@/features/resource-monitor/services/storage-provider-health';
import { openBrowserLibraryPicker, type OverlaySession } from '@/service/overlay/overlay.api';
import type { BrowserLibraryPickerProps, BrowserLibraryPickerReply } from '@/shared/browser-library-picker';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import { auth } from '@/utils/auth';
import { useBrowserPickerStorage } from '../resources/hooks/useBrowserPickerStorage';

interface Props extends Omit<BrowserLibraryPickerProps, 'storage'> {
  host?: BrowserWorkspaceHost;
  localDirectory?: string;
  onConfirmLocal?: (directoryPath: string) => void;
  onCancel: () => void;
  onError: () => void;
  onConfirm: (folder: LibraryNodePickerSelection, storageProvider?: string) => void;
}

/** The workspace owns authenticated reads and saving. Only the form is hosted above the native webpage. */
export default function BrowserLibraryPicker({ libraryId, initialNodeId, mode, host, onCancel, onConfirm, onError,
  initialDestination, localDirectory, onConfirmLocal }: Props) {
  const needsProvider = mode !== 'download';
  const { storage, retry } = useBrowserPickerStorage(needsProvider, mode === 'capture-save');
  const latest = useRef({ storage, retry, onCancel, onConfirm, onConfirmLocal, onError });
  const session = useRef<OverlaySession<'browser-library-picker'> | null>(null);
  useLayoutEffect(() => { latest.current = { storage, retry, onCancel, onConfirm, onConfirmLocal, onError }; });
  useLayoutEffect(() => {
    let active = true;
    let root: PickerNode | undefined;
    let verifiedProvider: string | undefined;
    let verifying = false;
    let chosenLocal = localDirectory || '';
    const token = auth.getToken();
    const backend = API_CONFIG.BASE_URL;
    const current = () => active && !!token && token === auth.getToken() && backend === API_CONFIG.BASE_URL;
    const nodes = new Map<number, PickerNode>();
    const knowsProvider = (alias: string) => latest.current.storage?.options.some(item => item.value === alias);
    let picker: OverlaySession<'browser-library-picker'>;
    try {
      picker = openBrowserLibraryPicker(host, { libraryId, initialNodeId, mode, initialDestination, storage: latest.current.storage }, async (action): Promise<BrowserLibraryPickerReply> => {
        if (!current()) return { type: 'failed' };
        switch (action.type) {
          case 'local-directory':
          case 'pick-local-directory': {
            if (mode !== 'capture-save') return { type: 'failed' };
            if (action.type === 'pick-local-directory') {
              if (action.directoryPath) chosenLocal = action.directoryPath;
            } else if (!chosenLocal) {
              const defaultPath = await getDesktopDefaultDownloadDirectory();
              if (!current()) return { type: 'failed' };
              chosenLocal ||= defaultPath;
            }
            return { type: 'local-directory', directoryPath: chosenLocal };
          }
          case 'root': {
            const node = await readPickerRoot(libraryId);
            if (!current()) return { type: 'failed' };
            root = node;
            nodes.set(node.id, node);
            return { type: 'root', node };
          }
          case 'start-path': {
            if (!root || (action.initialNodeId !== initialNodeId && !(mode === 'capture-save' && nodes.has(action.initialNodeId)))) return { type: 'failed' };
            const path = await resolvePickerStartPath(root, action.initialNodeId, 'folders', current);
            if (!current()) return { type: 'failed' };
            for (const node of path) nodes.set(node.id, node);
            return { type: 'start-path', nodes: path };
          }
          case 'branch': {
            if (!nodes.has(action.folderId)) return { type: 'failed' };
            const branch = await readPickerBranch(action.folderId, libraryId, 'folders');
            if (!current()) return { type: 'failed' };
            if (branch.state === 'ready') {
              for (const child of branch.nodes) if (!nodes.has(child.id)) nodes.set(child.id, child);
            }
            return { type: 'branch', branch };
          }
          case 'retry-providers':
            if (!needsProvider) return { type: 'failed' };
            verifiedProvider = undefined;
            latest.current.retry();
            return { type: 'ack' };
          case 'verify-provider': {
            const alias = action.alias;
            if (!needsProvider || verifying || !knowsProvider(alias)) return { type: 'failed' };
            verifying = true;
            verifiedProvider = undefined;
            try {
              const result = await ensureStorageProviderAvailable(alias, { forceRefresh: true });
              if (!current() || !knowsProvider(alias)) return { type: 'failed' };
              if (result.available) verifiedProvider = alias;
              return { type: 'verified', available: result.available, reason: result.status === 'error' ? 'error' : 'unknown' };
            } finally { verifying = false; }
          }
        }
      });
    } catch {
      latest.current.onError();
      return;
    }
    session.current = picker;
    void picker.result.then(result => {
      if (!active) return;
      if (result.type === 'cancel') { latest.current.onCancel(); return; }
      if (result.type === 'local') {
        if (current() && mode === 'capture-save' && chosenLocal) latest.current.onConfirmLocal?.(chosenLocal);
        else latest.current.onError();
        return;
      }
      const folder = nodes.get(result.selection?.node?.id);
      if (!current() || !folder || (needsProvider && (!verifiedProvider || result.storageProvider !== verifiedProvider || !knowsProvider(verifiedProvider)))) {
        latest.current.onError();
        return;
      }
      latest.current.onConfirm(buildPickerSelection(folder, nodes), verifiedProvider);
    }).catch(() => { if (active) latest.current.onError(); });
    return () => {
      active = false;
      session.current = null;
      void picker.cancel().catch(() => undefined);
    };
  }, [host, initialDestination, initialNodeId, libraryId, localDirectory, mode, needsProvider]);
  useLayoutEffect(() => {
    if (storage) void session.current?.updateProps({ libraryId, initialNodeId, mode, initialDestination, storage }).catch(() => undefined);
  }, [initialDestination, initialNodeId, libraryId, mode, storage]);
  return null;
}
