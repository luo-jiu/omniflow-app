import React from 'react';
import styled, { css } from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { useI18n } from '@/shared/i18n/react';
import LibraryNodePickerModal, { type LibraryNodePickerReads, type LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal';
import { StorageProviderSelect } from '@/features/file-explorer/components/directory-tree/modals/StorageProviderSelect';
import type { OverlayStorageProvider } from '@/service/overlay/types';
import { MediaFieldLabel, Panel } from './styles';

interface MediaStorage {
  state: 'loading' | 'ready' | 'failed';
  providers: OverlayStorageProvider[];
  defaultProvider: string;
  value: string;
  error?: string;
  onSelect: (alias: string) => void;
  retry: () => void;
}

const Destination = styled(Panel)<{ $embedded?: boolean }>`
  ${({ $embedded }) => $embedded && css`
    padding: 0;
    background: transparent;
    border: 0;
  `}
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  .path-field {
    display: flex;
    align-self: stretch;
    align-items: stretch;
    min-width: 0;
    min-height: 30px;
    flex: 1 1 180px;
    box-sizing: border-box;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    background: var(--app-hover-bg);
  }
  .path-field:has(.path[aria-invalid='true']) { border-color: var(--app-danger-border); }
  .path {
    ${focusVisibleStyles}
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    flex: 1;
    padding: 3px 9px;
    border: 0;
    border-radius: inherit;
    background: transparent;
    font: inherit;
    font-size: 12px;
    color: var(--app-text-muted);
    cursor: pointer;
  }
  .path:not(:disabled):hover { background: var(--app-active-bg); }
  .path span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .path:disabled { color: var(--app-text-disabled); cursor: not-allowed; }
  .path-field .semi-select {
    align-self: stretch;
    width: auto;
    min-width: 0;
    max-width: 60%;
    height: auto;
    border-color: transparent;
    background: transparent;
    font-size: 12px;
  }
  .path-field .semi-select:not(.semi-select-disabled):hover { background: var(--app-active-bg); }
  .path-field .semi-select-open, .path-field .semi-select:focus-visible { border-color: var(--app-focus-border); }
  .path-field .semi-select-arrow { flex: none; width: 24px; }
  .error { flex-basis: 100%; color: var(--app-danger-text); font-size: 12px; }
  @container capture-setup (max-width: 28rem) {
    .path-field { flex-basis: 100%; }
  }
`;

const BucketFeedback = styled.div`
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--app-danger-text);
  font-size: 12px;
  button {
    ${focusVisibleStyles}
    padding: 0 2px;
    border: 0;
    background: transparent;
    color: var(--app-accent);
    font: inherit;
    cursor: pointer;
  }
`;

export function StorageFeedback({ storage, id, disabled }: { storage: MediaStorage; id: string; disabled?: boolean }) {
  const { t } = useI18n();
  if (!storage.error) return null;
  return <BucketFeedback className="error">
    <span id={id} role="alert">{storage.error}</span>
    {storage.state !== 'loading' && !storage.providers.length &&
      <button type="button" disabled={disabled} onClick={storage.retry}>{t('common.retry')}</button>}
  </BucketFeedback>;
}

const DialogBucket = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  max-width: 22rem;
  .semi-select { min-width: 0; width: auto; flex: 1; height: 28px; font-size: 12px; }
  .error { flex-basis: 100%; }
`;

export function MediaDestinationPicker({ libraryId, initialNodeId, title, confirmText, storage, reads, onCancel, onConfirm }: {
  libraryId: number;
  initialNodeId: number | null;
  title: string;
  confirmText?: string;
  storage: MediaStorage;
  reads?: LibraryNodePickerReads;
  onCancel: () => void;
  onConfirm: (selection: LibraryNodePickerSelection, provider?: string) => void;
}) {
  const { t } = useI18n();
  const labelId = React.useId();
  const errorId = React.useId();
  const [draft, setDraft] = React.useState<string>();
  const provider = draft ?? storage.value;
  const canConfirm = draft === undefined || storage.providers.some(option => option.alias === draft);
  const showError = !draft || provider === storage.value || !storage.providers.length;
  return <LibraryNodePickerModal visible libraryId={libraryId} initialNodeId={initialNodeId} displayMode="folders" reads={reads}
    title={title} confirmText={confirmText} onCancel={onCancel} confirmDisabled={!canConfirm}
    onConfirm={selection => { if (canConfirm) onConfirm(selection, draft); }}
    footerStart={<DialogBucket>
      <MediaFieldLabel id={labelId}>{t('upload.confirm.bucket')}</MediaFieldLabel>
      <StorageProviderSelect labelId={labelId} errorId={showError && storage.error ? errorId : undefined}
        value={provider} onChange={setDraft} providers={storage.providers} defaultProvider={storage.defaultProvider}
        position="topLeft" placeholder={storage.state === 'loading' ? t('files.create.bucketLoading') : undefined} />
      {showError && <StorageFeedback storage={storage} id={errorId} />}
    </DialogBucket>} />;
}

type Props = {
  className?: string;
  label?: string;
  embedded?: boolean;
  disabled?: boolean;
  internalPathRequired: boolean;
  internalTargetMissing: boolean;
  isLocalSaveTarget: boolean;
  onPickSavePath: () => void;
  onToggleSaveTargetType: () => void;
  savePathDisplay: string;
  storage?: MediaStorage;
};

export default function ToolWorkspaceSaveTarget({ className, label, embedded, disabled, internalPathRequired, internalTargetMissing, isLocalSaveTarget,
  onPickSavePath, onToggleSaveTargetType, savePathDisplay, storage }: Props) {
  const { t } = useI18n();
  const error = internalPathRequired && internalTargetMissing;
  const errorId = React.useId();
  const bucketLabelId = React.useId();
  const bucketErrorId = React.useId();
  const labelText = label ?? t('media.tool.destination');
  return <Destination className={className} $embedded={embedded}>
    <MediaFieldLabel>{labelText}</MediaFieldLabel>
    <SegmentedControl role="group" aria-label={labelText}>
      <TextSegmentButton disabled={disabled} aria-pressed={isLocalSaveTarget} onClick={() => !isLocalSaveTarget && onToggleSaveTargetType()}>{t('media.tool.local')}</TextSegmentButton>
      <TextSegmentButton disabled={disabled} aria-pressed={!isLocalSaveTarget} onClick={() => isLocalSaveTarget && onToggleSaveTargetType()}>{t('media.tool.library')}</TextSegmentButton>
    </SegmentedControl>
    <div className="path-field">
      <button type="button" className="path" disabled={disabled} onClick={onPickSavePath} aria-invalid={error} aria-describedby={error ? errorId : undefined}
        title={savePathDisplay || t('media.tool.pickDestination')}>
        <span>{savePathDisplay || t('media.tool.pickDestination')}</span>
        {(isLocalSaveTarget || !storage) && <OutlineIcon name="folder-open" />}
      </button>
      {!isLocalSaveTarget && storage && <>
        <span id={bucketLabelId} hidden>{t('upload.confirm.bucket')}</span>
        <StorageProviderSelect position="bottomRight" labelId={bucketLabelId} errorId={storage.error ? bucketErrorId : undefined}
          value={storage.value} onChange={storage.onSelect} providers={storage.providers} defaultProvider={storage.defaultProvider}
          disabled={disabled} placeholder={storage.state === 'loading' ? t('files.create.bucketLoading') : undefined} />
      </>}
    </div>
    {error && <span id={errorId} className="error">{t('media.tool.needDestination')}</span>}
    {!isLocalSaveTarget && storage && <StorageFeedback storage={storage} id={bucketErrorId} disabled={disabled} />}
  </Destination>;
}
