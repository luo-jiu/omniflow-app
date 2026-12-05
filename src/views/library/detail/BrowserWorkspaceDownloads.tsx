import React from 'react';
import { createPortal } from 'react-dom';
import { BrowserDownloadsToolbar } from '@/features/embedded-browser/downloads/components/BrowserDownloadsToolbar';
import { useEmbeddedBrowserDownloadImport } from '@/features/embedded-browser/downloads/hooks/useEmbeddedBrowserDownloadImport';
import type { LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal/model';
import BrowserLibraryPicker from '@/features/embedded-browser/components/BrowserLibraryPicker';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import type { TreeLocateNodeDetail } from '@/features/file-explorer/services/tree-locate';
import type { BrowserDownloadAction } from '@/service/overlay/types';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import type { BrowserDownloadItem } from '@/features/embedded-browser/downloads/types';
import { useI18n } from '@/shared/i18n/react';

interface Props {
  libraryId: number;
  preferenceKey: string | null;
  buttonHost: HTMLElement | null;
  pickerId: string | null;
  onPickerChange: (id: string | null) => void;
  onReveal: (target: TreeLocateNodeDetail) => void;
  host?: BrowserWorkspaceHost;
  onImportSuccess?: (payload: { targetFolder: { id: number } }) => Promise<void>;
}

function readLastDirectory(key: string | null) {
  if (!key) return null;
  try {
    const id = Number(localStorage.getItem(key));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function acceptsDirectory(item?: BrowserDownloadItem) {
  return !!item && ((item.status === 'downloading' && !item.capture) || ['pending', 'import-failed'].includes(item.status));
}

// Keep frequent progress updates local to the browser controls.
export default function BrowserWorkspaceDownloads({
  libraryId, preferenceKey, buttonHost, pickerId, onPickerChange, onReveal, onImportSuccess, host,
}: Props) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const { items, chooseTarget, clearTarget, retryImport, retryCapture, saveToDesktop, discard, cancelDownload } =
    useEmbeddedBrowserDownloadImport(libraryId, { onImportSuccess });
  const selected = pickerId ? items.find(item => item.download.downloadId === pickerId) : undefined;
  const canChoose = acceptsDirectory(selected);
  const initialNodeId = React.useMemo(() => {
    if (!pickerId) return null;
    return selected?.target?.libraryId === libraryId ? selected.target.id : readLastDirectory(preferenceKey);
  }, [libraryId, pickerId, preferenceKey, selected?.target]);

  React.useEffect(() => {
    if (pickerId && (!buttonHost || !canChoose)) onPickerChange(null);
  }, [canChoose, buttonHost, pickerId, onPickerChange]);

  function handleAction(action: BrowserDownloadAction, id: string) {
    const item = items.find(row => row.download.downloadId === id);
    if (!item) return false;
    switch (action) {
      case 'choose-directory':
        if (!acceptsDirectory(item)) return false;
        onPickerChange(id);
        return true;
      case 'clear-target': return clearTarget(id);
      case 'save-local': void saveToDesktop(id); break;
      case 'discard': void discard(id); break;
      case 'cancel-download': void cancelDownload(id); break;
      case 'retry-import': void retryImport(id); break;
      case 'retry-capture': void retryCapture(id); break;
      case 'reveal':
        if (item.status === 'imported' && item.target && item.nodeId) {
          onReveal({ libraryId: item.target.libraryId, nodeId: item.nodeId });
        }
        break;
    }
    return true;
  }

  function confirm(selection: LibraryNodePickerSelection) {
    if (!pickerId || !canChoose || selection.node.libraryId !== libraryId || selection.node.type !== 'dir') return;
    const accepted = chooseTarget(pickerId, {
      id: selection.node.id,
      name: selection.pathLabel === '/' ? '资料库根目录' : selection.node.name,
      pathLabel: selection.pathLabel,
    });
    if (accepted && preferenceKey) {
      try { localStorage.setItem(preferenceKey, String(selection.node.id)); } catch { /* optional preference */ }
    }
    onPickerChange(null);
  }

  return (
    <>
      {buttonHost && createPortal(
        <BrowserDownloadsToolbar key={preferenceKey ?? libraryId} items={items} picking={!!pickerId} host={host} onAction={handleAction} />,
        buttonHost,
      )}
      {pickerId && canChoose && buttonHost && (
        <BrowserLibraryPicker
          key={pickerId}
          host={host}
          mode="download"
          libraryId={libraryId}
          initialNodeId={initialNodeId}
          onError={() => {
            onPickerChange(null);
            toast.error(t('capture.toolkit.saveFailed'));
          }}
          onCancel={() => onPickerChange(null)}
          onConfirm={confirm}
        />
      )}
    </>
  );
}
