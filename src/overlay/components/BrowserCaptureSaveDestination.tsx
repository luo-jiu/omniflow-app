import { useEffect, useId, useRef, useState } from 'react';
import { CompactModal } from '@/components/ui/compact-modal';
import styled from 'styled-components';
import LibraryNodePickerModal, { type LibraryNodePickerReads, type LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal';
import { buildPickerSelection } from '@/features/file-explorer/components/library-node-picker-modal/model';
import { StorageProviderSelect } from '@/features/file-explorer/components/directory-tree/modals/StorageProviderSelect';
import ToolWorkspaceSaveTarget, { StorageFeedback } from '@/features/tool-workspace/ToolWorkspaceSaveTarget';
import { MediaFieldLabel } from '@/features/tool-workspace/styles';
import { requestBrowserLibraryPicker } from '@/service/overlay/overlay.api';
import type { BrowserLibraryPickerProps, BrowserLibraryPickerResult } from '@/shared/browser-library-picker';
import { useI18n } from '@/shared/i18n/react';

const DialogSaveTarget = styled(ToolWorkspaceSaveTarget)`
  > ${MediaFieldLabel} { flex-basis: 100%; }
  .path-field { flex-basis: 14rem; }
`;

const BucketField = styled.div`
  display: grid;
  gap: 6px;
  margin-top: 12px;
  .semi-select { width: min(100%, 20rem); min-width: 0; height: 30px; }
`;

const ErrorMessage = styled.div`
  margin-top: 6px;
  color: var(--app-danger-text);
  font-size: 12px;
`;

interface Props {
  props: BrowserLibraryPickerProps;
  reads: LibraryNodePickerReads;
  requestId: string;
  onResolve: (result: BrowserLibraryPickerResult) => void;
  onCancel: () => void;
}

export function BrowserCaptureSaveDestination({ props, reads, requestId, onResolve, onCancel }: Props) {
  const { t } = useI18n();
  const { libraryId, initialDestination, initialNodeId, storage } = props;
  const [local, setLocal] = useState(initialDestination?.kind !== 'library');
  const [localPath, setLocalPath] = useState('');
  const [folder, setFolder] = useState<LibraryNodePickerSelection | null>(null);
  const [provider, setProvider] = useState(initialDestination?.provider || '');
  const [folderPicker, setFolderPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bucketLabelId = useId();
  const bucketErrorId = useId();
  const activeDialog = useRef(true);
  const locked = useRef(false);

  useEffect(() => {
    activeDialog.current = true;
    return () => { activeDialog.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void requestBrowserLibraryPicker(requestId, { type: 'local-directory' }).then(reply => {
      if (active && reply.type === 'local-directory') setLocalPath(previous => previous || reply.directoryPath);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [requestId]);
  useEffect(() => {
    if (!initialNodeId || local || folder) return;
    let active = true;
    void (async () => {
      const root = await reads.readPickerRoot(libraryId);
      if (!active) return;
      const path = await reads.resolvePickerStartPath(root, initialNodeId, 'folders', () => active);
      const node = path.at(-1);
      if (active && node?.id === initialNodeId && node.libraryId === libraryId && node.type === 'dir') {
        setFolder(buildPickerSelection(node, new Map(path.map(item => [item.id, item]))));
      }
    })().catch(() => undefined);
    return () => { active = false; };
  }, [folder, initialNodeId, libraryId, local, reads]);

  const candidate = provider || storage?.preferred || '';
  const bucket = storage?.options.some(option => option.value === candidate) ? candidate : '';
  const storageError = storage?.state === 'failed' ? t('capture.toolkit.storageLoadFailed')
    : storage?.state === 'ready' && !storage.options.length ? t('capture.toolkit.noStorage')
    : storage?.state === 'ready' && !bucket ? t('upload.confirm.selectProvider') : '';
  const directory = {
    providers: storage?.providers || [], defaultProvider: storage?.defaultProvider || '',
    state: storage?.state || 'loading' as const,
    error: storageError || error, value: bucket, onSelect: (alias: string) => { setError(''); setProvider(alias); },
    retry: () => { void requestBrowserLibraryPicker(requestId, { type: 'retry-providers' }).catch(() => undefined); },
  };
  function toggleMode() {
    setError('');
    setLocal(!local);
  }
  async function pickPath() {
    if (!activeDialog.current || locked.current) return;
    setError('');
    if (!local) { setFolderPicker(true); return; }
    locked.current = true;
    setBusy(true);
    try {
      const reply = await requestBrowserLibraryPicker(requestId, { type: 'pick-local-directory' });
      if (!activeDialog.current) return;
      if (reply.type === 'local-directory') setLocalPath(reply.directoryPath);
      else setError(t('media.tool.pickDestinationError'));
    } catch {
      if (activeDialog.current) setError(t('media.tool.pickDestinationError'));
    } finally {
      locked.current = false;
      if (activeDialog.current) setBusy(false);
    }
  }
  async function save() {
    if (!activeDialog.current || locked.current) return;
    if (local) {
      if (localPath) {
        activeDialog.current = false;
        locked.current = true;
        onResolve({ type: 'local' });
      }
      return;
    }
    if (!folder || !bucket || storage?.state !== 'ready') return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await requestBrowserLibraryPicker(requestId, { type: 'verify-provider', alias: bucket });
      if (!activeDialog.current) return;
      if (result.type === 'verified' && result.available) {
        activeDialog.current = false;
        onResolve({ type: 'confirm', selection: folder, storageProvider: bucket });
      } else {
        setError(t(result.type === 'verified' && result.reason === 'error'
          ? 'files.create.bucketConnectionFailed' : 'files.create.bucketUnverified', { bucket }));
      }
    } catch {
      if (activeDialog.current) setError(t('files.create.bucketUnverified', { bucket }));
    } finally {
      locked.current = false;
      if (activeDialog.current) setBusy(false);
    }
  }

  function cancel() {
    activeDialog.current = false;
    locked.current = true;
    onCancel();
  }

  if (folderPicker) return <LibraryNodePickerModal visible displayMode="folders" libraryId={libraryId} initialNodeId={folder?.node.id ?? initialNodeId ?? null}
    reads={reads} title={t('files.picker.pickFolder')} confirmText={t('files.picker.confirm')}
    onCancel={() => setFolderPicker(false)} onConfirm={selection => {
      setFolder(selection);
      setFolderPicker(false);
    }} />;
  return <CompactModal visible centered title={t('capture.bulk.saveDialogTitle')} width="min(640px, 92vw)" getPopupContainer={() => document.body}
    cancelText={t('common.cancel')} okText={t('capture.bulk.save')} onCancel={cancel} onOk={() => { void save(); }}
    okButtonProps={{ disabled: busy || (local ? !localPath : !folder || !bucket || storage?.state !== 'ready') }}>
    <DialogSaveTarget embedded label={t('media.capture.saveLocation')} disabled={busy} internalPathRequired={false} internalTargetMissing={!folder}
      isLocalSaveTarget={local} onToggleSaveTargetType={toggleMode} onPickSavePath={() => { void pickPath(); }}
      savePathDisplay={local ? localPath : folder?.pathLabel || ''} />
    {!local && <BucketField>
      <MediaFieldLabel id={bucketLabelId}>{t('upload.confirm.bucket')}</MediaFieldLabel>
      <StorageProviderSelect labelId={bucketLabelId} errorId={directory.error ? bucketErrorId : undefined}
        providers={directory.providers} defaultProvider={directory.defaultProvider} value={bucket} onChange={directory.onSelect}
        disabled={busy} placeholder={directory.state === 'loading' ? t('files.create.bucketLoading') : undefined} />
      <StorageFeedback storage={directory} id={bucketErrorId} disabled={busy} />
    </BucketField>}
    {local && error && <ErrorMessage role="alert">{error}</ErrorMessage>}
  </CompactModal>;
}
