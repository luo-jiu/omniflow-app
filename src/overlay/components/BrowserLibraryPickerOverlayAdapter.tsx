import { useLayoutEffect, useMemo, useRef, useState, useId } from 'react';
import styled from 'styled-components';
import { CompactSelect } from '@/components/ui/compact-select';
import { ThemeButton } from '@/components/ui/theme-foundation';
import LibraryNodePickerModal, { type LibraryNodePickerReads, type LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal';
import { requestBrowserLibraryPicker } from '@/service/overlay/overlay.api';
import type { OverlayResultMap } from '@/service/overlay/types';
import type { BrowserLibraryPickerProps } from '@/shared/browser-library-picker';
import { useLiveI18n } from '@/shared/i18n/react';
import type { OverlayComponentProps } from '../registry';
import { BrowserCaptureSaveDestination } from './BrowserCaptureSaveDestination';

const StorageField = styled.div`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 5px 12px;
  padding-block-start: 10px;
  border-top: 1px solid var(--app-border);
  color: var(--app-text-secondary);
  font-size: 12px;
  .storage-message { display: flex; align-items: center; gap: 8px; }
  [role='alert'] { color: var(--app-danger-text); }
  .storage-check { grid-column: 2; }
`;

type Props = OverlayComponentProps<BrowserLibraryPickerProps, OverlayResultMap['browser-library-picker']> & { requestId: string };

export function BrowserLibraryPickerOverlayAdapter({ props, requestId, onResolve, onCancel }: Props) {
  const { t, translate } = useLiveI18n();
  const labelId = useId();
  const errorId = useId();
  const active = useRef(true);
  const checkingProvider = useRef(false);
  const [chosen, setChosen] = useState('');
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<'error' | 'unknown' | null>(null);
  const { storage } = props;
  const capture = props.mode === 'capture';
  const alias = storage?.options.some(option => option.value === chosen) ? chosen : storage?.preferred ?? '';

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const reads = useMemo<LibraryNodePickerReads>(() => ({
    async readPickerRoot() {
      const reply = await requestBrowserLibraryPicker(requestId, { type: 'root' });
      if (reply.type !== 'root') throw new Error(translate('files.feedback.refreshFailed'));
      return reply.node;
    },
    async readPickerBranch(folderId) {
      try {
        const reply = await requestBrowserLibraryPicker(requestId, { type: 'branch', folderId });
        if (reply.type === 'branch') return reply.branch;
      } catch { /* The workspace can close while reading the branch. */ }
      return { state: 'error', message: translate('files.feedback.expandFailed') };
    },
    async resolvePickerStartPath(root, initialNodeId) {
      if (initialNodeId == null || initialNodeId === root.id) return [root];
      const reply = await requestBrowserLibraryPicker(requestId, { type: 'start-path', initialNodeId });
      if (reply.type !== 'start-path') throw new Error(translate('files.feedback.refreshFailed'));
      return reply.nodes;
    },
  }), [requestId, translate]);

  async function confirm(selection: LibraryNodePickerSelection) {
    if (!active.current || checkingProvider.current) return;
    if (!capture) {
      active.current = false;
      onResolve({ type: 'confirm', selection });
      return;
    }
    if (!alias || storage?.state !== 'ready') return;
    checkingProvider.current = true;
    setChecking(true);
    setChosen(alias);
    setFailure(null);
    try {
      const reply = await requestBrowserLibraryPicker(requestId, { type: 'verify-provider', alias });
      if (!active.current) return;
      if (reply.type === 'verified' && reply.available) {
        active.current = false;
        onResolve({ type: 'confirm', selection, storageProvider: alias });
      } else {
        setFailure(reply.type === 'verified' && reply.reason === 'error' ? 'error' : 'unknown');
      }
    } catch {
      if (active.current) setFailure('unknown');
    } finally {
      checkingProvider.current = false;
      if (active.current) setChecking(false);
    }
  }

  const storageField = capture && (
    <StorageField>
      <span id={labelId}>{t('upload.confirm.bucket')}</span>
      {!storage || storage.state === 'loading' ? <span role="status">{t('files.create.bucketLoading')}</span> :
        storage.state === 'failed' || storage.options.length === 0 ? (
          <div className="storage-message">
            <span role="alert">{t(storage.state === 'failed' ? 'capture.toolkit.storageLoadFailed' : 'capture.toolkit.noStorage')}</span>
            <ThemeButton onClick={() => {
              void requestBrowserLibraryPicker(requestId, { type: 'retry-providers' }).catch(() => undefined);
            }}>{t('common.retry')}</ThemeButton>
          </div>
        ) : (
          <CompactSelect aria-labelledby={labelId} aria-invalid={Boolean(failure)} aria-errormessage={failure ? errorId : undefined}
            disabled={checking} value={alias} optionList={storage.options} onChange={value => {
              if (typeof value === 'string' && !checkingProvider.current) {
                setFailure(null);
                setChosen(value);
              }
            }} />
        )}
      {checking && <span className="storage-check" role="status">{t('upload.confirm.checkBucket')}</span>}
      {failure && <span className="storage-check" role="alert" id={errorId}>
        {t(failure === 'error' ? 'files.create.bucketConnectionFailed' : 'files.create.bucketUnverified', { bucket: alias })}
      </span>}
    </StorageField>
  );

  if (props.mode === 'capture-save') {
    return <BrowserCaptureSaveDestination props={props} reads={reads} requestId={requestId} onCancel={onCancel} onResolve={onResolve} />;
  }
  return <LibraryNodePickerModal visible displayMode="folders" libraryId={props.libraryId} initialNodeId={props.initialNodeId}
    reads={reads} title={t(capture ? 'capture.toolkit.saveToLibrary' : 'browser.download.destinationPicker')}
    confirmText={capture ? t('capture.toolkit.saveToLibrary') : undefined} destinationOptions={storageField}
    confirmDisabled={capture && (!alias || storage?.state !== 'ready')} confirmLoading={checking}
    onCancel={() => { active.current = false; onCancel(); }} onConfirm={confirm} />;
}
