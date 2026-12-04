import React from 'react';
import { API_CONFIG } from '@/config/api';
import LibraryNodePickerModal, { type LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { useI18n } from '@/shared/i18n/react';
import { auth } from '@/utils/auth';
import { formatCaptureProcessingError } from '../model/embedded-browser-resource-display';
import { finishBufferedLibraryExport, stageBufferedLibraryExport } from '../services/embedded-browser-resource.api';
import { useResourceImportToLibrary } from './useResourceImportToLibrary';

type Options = {
  tabId: string | null;
  libraryId: number;
  onPickerChange: (open: boolean) => void;
  onRefreshDirectory: (id: number) => Promise<void> | void;
  getPopupContainer?: () => HTMLElement;
};

export function useBufferedLibraryImport({ tabId, libraryId, onPickerChange, onRefreshDirectory, getPopupContainer }: Options) {
  const { t, locale } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const { importOutputToLibrary } = useResourceImportToLibrary({ libraryId });
  const [selection, setSelection] = React.useState<{ trackId: string; audioTrackId?: string } | null>(null);
  const pending = React.useRef<{ tabId: string; libraryId: number; token: string | null; backend: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const saving = React.useRef(false);
  React.useLayoutEffect(() => {
    setSelection(null);
    return () => { pending.current = null; onPickerChange(false); };
  }, [libraryId, tabId, onPickerChange]);

  function closePicker() {
    pending.current = null;
    setSelection(null);
    onPickerChange(false);
  }
  function open(trackId: string, audioTrackId?: string) {
    if (!tabId || saving.current) return;
    pending.current = { tabId, libraryId, token: auth.getToken(), backend: API_CONFIG.BASE_URL };
    setSelection({ trackId, audioTrackId });
    onPickerChange(true);
  }
  async function confirm(folder: LibraryNodePickerSelection) {
    const source = pending.current;
    if (!source || source.tabId !== tabId || !tabId || !selection || saving.current
      || folder.node.type !== 'dir' || folder.node.libraryId !== source.libraryId) return;
    saving.current = true;
    setBusy(true);
    closePicker();
    const isCurrent = () => !!source.token && source.token === auth.getToken() && source.backend === API_CONFIG.BASE_URL;
    try {
      if (!isCurrent()) return;
      const result = await stageBufferedLibraryExport(tabId, selection);
      if (!result.ok) {
        if (!result.cancelled && isCurrent()) toast.error(formatCaptureProcessingError(result.error, locale, t('capture.toolkit.saveFailed')));
        return;
      }
      await importOutputToLibrary(result.outputPath, { id: folder.node.id, pathLabel: folder.pathLabel }, result.stagingDirectory, {
        isCurrent,
        onSettled(imported) {
          if (result.receiptId) void finishBufferedLibraryExport(tabId, result.receiptId, imported).catch(() => undefined);
          if (imported && isCurrent()) void Promise.resolve().then(() => onRefreshDirectory(folder.node.id)).catch(() => undefined);
        },
      });
    } catch (error) {
      if (isCurrent()) toast.error(error instanceof Error ? error.message : t('capture.toolkit.saveFailed'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const picker = selection && <LibraryNodePickerModal visible displayMode="folders" libraryId={libraryId}
    getPopupContainer={getPopupContainer} title={t('capture.toolkit.libraryFolder')}
    onCancel={closePicker} onConfirm={confirm} />;
  return { open, busy, picker };
}
