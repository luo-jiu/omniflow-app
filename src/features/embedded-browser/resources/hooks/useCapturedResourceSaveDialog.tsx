import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import BrowserLibraryPicker from '@/features/embedded-browser/components/BrowserLibraryPicker';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import type { CapturedSaveTarget } from '../services/embedded-browser-resource-panel-actions';

type SavePreferences = {
  kind: 'local' | 'library';
  localDirectory?: string;
  folderId?: number;
  provider?: string;
};

function readPreferences(key: string | null, libraryId: number, fallback: SavePreferences): SavePreferences {
  if (!key) return fallback;
  try {
    const stored = JSON.parse(window.localStorage.getItem(key) || 'null');
    if (!stored || (stored.kind !== 'local' && stored.kind !== 'library')) return fallback;
    // Older versions stored only the active destination.
    const localDirectory = stored.localDirectory ?? stored.directoryPath;
    const folderId = stored.folderId ?? (stored.libraryId === libraryId ? stored.id : undefined);
    const alias = stored.provider ?? stored.storageProvider;
    return {
      kind: stored.kind, localDirectory: typeof localDirectory === 'string' ? localDirectory : undefined,
      folderId: Number.isSafeInteger(folderId) && folderId > 0 ? folderId : undefined,
      provider: typeof alias === 'string' && alias ? alias : undefined,
    };
  } catch { return fallback; }
}

type Save = (target: CapturedSaveTarget) => Promise<void>;
type Operation = { scope: string; save: Save; preferences: SavePreferences; saving: boolean };

export function useCapturedResourceSaveDialog(scope: string, libraryId?: number, preferenceKey?: string | null, host?: BrowserWorkspaceHost) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const key = preferenceKey ? preferenceKey + ':capture-save' : null;
  const sessionPreferences = useRef<SavePreferences>({ kind: 'local' });
  const active = useRef<Operation | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  useLayoutEffect(() => {
    sessionPreferences.current = { kind: 'local' };
    setOperation(null);
    return () => { active.current = null; };
  }, [scope]);

  function open(save: Save) {
    if (active.current || !libraryId) return;
    const next = { scope, save, preferences: readPreferences(key, libraryId, sessionPreferences.current), saving: false };
    active.current = next;
    setOperation(next);
  }
  function close(expected: Operation) {
    if (active.current !== expected) return;
    active.current = null;
    setOperation(null);
  }
  async function accept(current: Operation, target: CapturedSaveTarget) {
    if (active.current !== current || current.saving) return;
    const next: SavePreferences = target.kind === 'local'
      ? { ...current.preferences, kind: 'local', localDirectory: target.directoryPath }
      : { ...current.preferences, kind: 'library', folderId: target.id, provider: target.storageProvider };
    sessionPreferences.current = next;
    if (key) {
      try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep this session's choice. */ }
    }
    const saving = { ...current, saving: true };
    active.current = saving;
    setOperation(saving);
    try { await current.save(target); }
    catch (error) {
      if (active.current === saving) toast.error(error instanceof Error ? error.message : t('capture.panel.downloadFailed'));
    } finally { close(saving); }
  }
  const current = operation?.scope === scope ? operation : null;
  const dialog = current && !current.saving && libraryId ? <BrowserLibraryPicker mode="capture-save" libraryId={libraryId} host={host}
    initialDestination={current.preferences} initialNodeId={current.preferences.folderId} localDirectory={current.preferences.localDirectory}
    onCancel={() => close(current)} onError={() => {
      if (active.current === current) { close(current); toast.error(t('capture.toolkit.saveFailed')); }
    }}
    onConfirmLocal={directoryPath => { void accept(current, { kind: 'local', directoryPath }); }}
    onConfirm={(folder, storageProvider) => {
      if (active.current !== current) return;
      if (!storageProvider || folder.node.libraryId !== libraryId || folder.node.type !== 'dir') {
        close(current); toast.error(t('capture.toolkit.importSessionChanged')); return;
      }
      void accept(current, { kind: 'library', libraryId, id: folder.node.id, name: folder.node.name, pathLabel: folder.pathLabel, storageProvider });
    }} /> : null;
  return { open, dialog, busy: Boolean(current) };
}
