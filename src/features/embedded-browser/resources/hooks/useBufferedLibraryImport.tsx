import React from 'react';
import { API_CONFIG } from '@/config/api';
import type { LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal/model';
import BrowserLibraryPicker from '@/features/embedded-browser/components/BrowserLibraryPicker';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import { useI18n } from '@/shared/i18n/react';
import { auth } from '@/utils/auth';
import { formatCaptureProcessingError } from '../model/embedded-browser-resource-display';
import { finishBufferedLibraryExport, releaseBufferedImportForCleanup, stageBufferedLibraryExport } from '../services/embedded-browser-resource.api';
import { useResourceImportToLibrary } from './useResourceImportToLibrary';

type Options = {
  tabId: string | null;
  libraryId: number;
  host?: BrowserWorkspaceHost;
  onRefreshDirectory: (id: number) => Promise<void> | void;
};

type SaveRequest = {
  tabId: string;
  selection: { trackId: string; audioTrackId?: string };
  token: string;
  backend: string;
};

export type BufferedSaveNotice = { message: string; error?: boolean };

export function useBufferedLibraryImport({ tabId, libraryId, host, onRefreshDirectory }: Options) {
  const { t, locale } = useI18n();
  const { importOutputToLibrary } = useResourceImportToLibrary({ libraryId });
  const [pickerRequest, setPickerRequest] = React.useState<SaveRequest | null>(null);
  const [notice, setNotice] = React.useState<BufferedSaveNotice | null>(null);
  const [busy, setBusy] = React.useState(false);
  const owner = React.useRef<SaveRequest | null>(null);
  const saving = React.useRef<SaveRequest | null>(null);

  React.useLayoutEffect(() => {
    setPickerRequest(null);
    setNotice(null);
    setBusy(false);
    return () => { owner.current = null; saving.current = null; };
  }, [libraryId, tabId, host]);

  function closePicker() {
    if (saving.current === pickerRequest) saving.current = null;
    owner.current = null;
    setPickerRequest(null);
  }
  function open(trackId: string, audioTrackId?: string) {
    if (!tabId || saving.current || pickerRequest) return;
    const token = auth.getToken();
    if (!token) {
      setNotice({ error: true, message: t('capture.toolkit.importSessionChanged') });
      return;
    }
    const request = { tabId, selection: { trackId, audioTrackId }, token, backend: API_CONFIG.BASE_URL };
    owner.current = request;
    setPickerRequest(request);
  }
  async function confirm(folder: LibraryNodePickerSelection, storageProvider?: string) {
    const source = pickerRequest;
    if (!source || owner.current !== source || saving.current || !storageProvider) return;
    const isCurrent = () => source.token === auth.getToken() && source.backend === API_CONFIG.BASE_URL;
    const report = (message: string, error = false) => {
      if (owner.current === source) setNotice({ message, error });
    };
    if (!isCurrent() || folder.node.type !== 'dir' || folder.node.libraryId !== libraryId) {
      report(t('capture.toolkit.importSessionChanged'), true);
      closePicker();
      return;
    }

    saving.current = source;
    const destination = { path: folder.pathLabel, bucket: storageProvider };
    try {
      setPickerRequest(null);
      setBusy(true);
      report(t(source.selection.audioTrackId ? 'capture.toolkit.mergingForLibrary' : 'capture.toolkit.preparingForLibrary'));
      const result = await stageBufferedLibraryExport(source.tabId, source.selection);
      if (!result.ok) {
        report(result.cancelled ? t('media.tool.importCancelled') : formatCaptureProcessingError(result.error, locale, t('capture.toolkit.saveFailed')), true);
        return;
      }

      await importOutputToLibrary(result.outputPath, { id: folder.node.id, pathLabel: folder.pathLabel, storageProvider }, result.stagingDirectory, {
        isCurrent,
        onQueued: () => report(t('capture.toolkit.uploadingToFolder', destination)),
        onRetained: () => releaseBufferedImportForCleanup(result.stagingDirectory),
        onSettled(imported) {
          if (result.receiptId) void finishBufferedLibraryExport(source.tabId, result.receiptId, imported).catch(() => undefined);
          if (imported && isCurrent()) {
            report(t('capture.toolkit.savedInFolder', destination));
            void Promise.resolve().then(() => onRefreshDirectory(folder.node.id)).catch(() => undefined);
          } else if (isCurrent()) {
            report(t('media.tool.importCancelled'));
          }
        },
      });
    } catch (error) {
      report(isCurrent() ? (error instanceof Error ? error.message : t('capture.toolkit.saveFailed')) : t('capture.toolkit.importSessionChanged'), true);
    } finally {
      if (saving.current === source) {
        saving.current = null;
        setBusy(false);
      }
    }
  }
  const picker = pickerRequest && <BrowserLibraryPicker mode="capture" libraryId={libraryId} host={host}
    onCancel={closePicker} onConfirm={confirm} onError={() => {
      setNotice({ error: true, message: t('capture.toolkit.saveFailed') });
      closePicker();
    }} />;
  return { open, busy, picker, notice };
}
