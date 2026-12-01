import React from 'react';
import { Modal, Select } from '@douyinfe/semi-ui';
import { IconCrossStroked } from '@douyinfe/semi-icons';
import styled from 'styled-components';
import { CompactSelect } from '@/components/ui/compact-select';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { formatSize } from '@/utils/formatSize';
import type {
  OverlayFileSummary,
  OverlayStorageProvider,
  OverlayTargetNode,
} from '@/service/overlay/types';
import { DirectoryTreeCompactModalStyle } from './compact-modal-style';
import { formatStorageProviderAlias } from './storage-provider-display';

interface UploadConfirmModalProps {
  defaultProvider: string;
  visible: boolean;
  fileSummaries: OverlayFileSummary[];
  okText?: string;
  providers: OverlayStorageProvider[];
  taskLabel?: string;
  targetLabel?: string;
  targetNode: OverlayTargetNode | null;
  title?: string;
  loading?: boolean;
  error?: { storageProvider: string; message: string };
  onConfirm: (storageProvider: string) => void;
  onProviderChange?: (storageProvider: string) => void;
  onCancel: () => void;
}

const PREVIEW_FILE_COUNT = 3;
const PROVIDER_STATUS_TEXT = {
  ok: '可用',
  error: '不可用',
  unknown: '待检测',
  checking: '检测中',
} as const;

const archiveExtensions = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'tbz2', 'txz', 'zst']);
const uploadFileIcons = {
  image: 'file-image',
  video: 'file-video',
  text: 'file',
  pdf: 'file',
  audio: 'file-audio',
  archive: 'file-archive',
  other: 'file-generic',
} as const;

const Content = styled.div`
  display: grid;
  gap: 12px;
  color: var(--app-text);
  font-size: 12px;

  .upload-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px 12px;
    margin-bottom: 4px;
    flex-wrap: wrap;
  }

  .upload-summary-label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .upload-summary-name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .upload-summary-meta {
    color: var(--app-text-secondary);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .upload-summary-folder .upload-summary-meta {
    display: block;
  }

  .upload-summary-folder-icon {
    display: flex;
    color: var(--app-accent);
  }

  .upload-summary-button {
    ${focusVisibleStyles}
    margin-left: auto;
    padding: 2px 3px;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-link);
    font: inherit;
    cursor: pointer;
  }

  .upload-summary-button:hover {
    background: var(--app-hover-bg);
  }

  .upload-files {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .upload-files-expanded {
    ${focusVisibleStyles}
    ${workspaceScrollbarStyles}
    max-height: min(140px, 32vh);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .upload-files-folder {
    padding-left: 10px;
  }

  .upload-file {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) max-content;
    align-items: center;
    column-gap: 8px;
    box-sizing: border-box;
    height: 28px;
    padding-right: 4px;
  }

  .upload-file-icon {
    display: flex;
    color: var(--app-text-secondary);
  }

  .upload-file-icon[data-kind='image'] { color: #3d766b; }
  .upload-file-icon[data-kind='video'] { color: #435f95; }
  .upload-file-icon[data-kind='audio'] { color: #925240; }
  .upload-file-icon[data-kind='archive'] { color: #83631d; }

  body[theme-mode='dark'] & {
    .upload-file-icon[data-kind='image'] { color: #9ac6ba; }
    .upload-file-icon[data-kind='video'] { color: #a4bbf1; }
    .upload-file-icon[data-kind='audio'] { color: #dea48c; }
    .upload-file-icon[data-kind='archive'] { color: #d6bb6e; }
  }

  .upload-files-expanded .upload-file {
    content-visibility: auto;
    contain-intrinsic-size: auto 28px;
  }

  .upload-file-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .upload-destination {
    display: grid;
    gap: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--app-border);
  }

  .upload-field-label {
    display: block;
    margin-bottom: 4px;
    color: var(--app-text-secondary);
    font-size: 11px;
  }

  .upload-directory-path {
    display: flex;
    align-items: center;
    gap: 7px;
    overflow-wrap: anywhere;
  }

  .upload-provider-error {
    margin: 5px 0 0;
    color: var(--app-danger-text);
    font-size: 11px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
`;

const ProviderLabel = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-width: 0;

  .upload-provider-icon {
    display: inline-flex;
    color: var(--app-text-muted);
  }

  &[data-status='ok'] .upload-provider-icon {
    color: var(--app-success-text);
  }

  &[data-status='error'] .upload-provider-icon {
    color: var(--app-danger-text);
  }

  .upload-provider-name {
    color: var(--app-text);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .upload-provider-status, .upload-provider-check {
    flex: none;
    color: var(--app-text-secondary);
  }

  .upload-provider-status {
    font-size: 11px;
    font-weight: 400;
  }

  .upload-provider-check {
    display: inline-flex;
    margin-left: auto;
    visibility: hidden;
    color: var(--app-accent);
  }

  [aria-selected='true'] & .upload-provider-check {
    visibility: visible;
  }
`;

function StorageProviderLabel({
  provider,
  defaultProvider,
  checking = false,
  showCheck = false,
}: {
  provider: OverlayStorageProvider;
  defaultProvider: string;
  checking?: boolean;
  showCheck?: boolean;
}) {
  const status = checking ? 'checking' : provider.healthStatus ?? 'unknown';
  const alias = formatStorageProviderAlias(provider, defaultProvider);
  return (
    <ProviderLabel data-status={status}>
      <span className="upload-provider-icon"><OutlineIcon name="database" inheritColor /></span>
      <span className="upload-provider-name" title={alias}>{alias}</span>
      <span className="upload-provider-status">{PROVIDER_STATUS_TEXT[status]}</span>
      {showCheck && (
        <span className="upload-provider-check"><OutlineIcon name="confirm" variant="rounded" inheritColor /></span>
      )}
    </ProviderLabel>
  );
}

const UploadConfirmModal: React.FC<UploadConfirmModalProps> = ({
  defaultProvider,
  visible,
  fileSummaries,
  okText,
  providers,
  taskLabel = '文件',
  targetLabel = '上传目录',
  targetNode,
  title,
  loading = false,
  error,
  onConfirm,
  onProviderChange,
  onCancel,
}) => {
  const id = React.useId();
  const fileListId = `${id}-files`;
  const providerLabelId = `${id}-provider`;
  const providerErrorId = `${id}-provider-error`;
  const [providerAlias, setProviderAlias] = React.useState(defaultProvider);
  const [expanded, setExpanded] = React.useState(false);

  const selectedProvider = providers.find(provider => provider.alias === providerAlias)
    ?? providers.find(provider => provider.alias === defaultProvider)
    ?? providers[0];
  const selectedAlias = selectedProvider?.alias ?? '';
  const validationMessage = error?.storageProvider === selectedAlias ? error?.message : undefined;
  const { entries, hasFolder, folderName, totalBytes } = React.useMemo(() => {
    const entries = fileSummaries.map(file => ({
      file,
      path: (file.relativePath || file.name).split(/[\\/]/).filter(Boolean),
    }));
    const firstFolder = entries[0]?.path[0];
    return {
      entries,
      hasFolder: entries.some(({ path }) => path.length > 1),
      folderName: entries.every(({ path }) => path.length > 1 && path[0] === firstFolder) ? firstFolder : undefined,
      totalBytes: fileSummaries.reduce((sum, file) => sum + file.size, 0),
    };
  }, [fileSummaries]);

  const shownEntries = expanded ? entries : entries.slice(0, PREVIEW_FILE_COUNT);
  const showSummary = entries.length > 1 || hasFolder;
  const canConfirm = Boolean(selectedAlias) && !loading;

  return (
    <>
      <DirectoryTreeCompactModalStyle />
      <Modal
        className="directory-tree-compact-modal directory-tree-upload-modal"
        closeIcon={<IconCrossStroked size="small" />}
        title={title ?? (hasFolder ? '上传文件夹' : '上传文件')}
        visible={visible}
        onOk={() => { if (canConfirm) onConfirm(selectedAlias); }}
        onCancel={onCancel}
        confirmLoading={loading}
        okButtonProps={{ disabled: !canConfirm }}
        okText={loading ? '检查存储桶…' : okText ?? '上传'}
        cancelText="取消"
        maskClosable={false}
        centered
        width={456}
        style={{ maxWidth: 'calc(100vw - 32px)' }}
      >
        <Content>
          <div>
            {showSummary && (
              <div className="upload-summary">
                <div className={`upload-summary-label${folderName ? ' upload-summary-folder' : ''}`}>
                  {folderName && <span className="upload-summary-folder-icon"><OutlineIcon name="folder" inheritColor /></span>}
                  <div>
                    <span className="upload-summary-name">
                      {folderName ?? `共 ${entries.length} 个${taskLabel}`}
                    </span>
                    <span className="upload-summary-meta">
                      {folderName ? `${entries.length} 个${taskLabel} · ` : ' · '}
                      {formatSize(totalBytes)}
                    </span>
                  </div>
                </div>
                {entries.length > PREVIEW_FILE_COUNT && (
                  <button
                    type="button"
                    className="upload-summary-button"
                    aria-expanded={expanded}
                    aria-controls={fileListId}
                    onClick={() => setExpanded(value => !value)}
                  >
                    {expanded ? '收起清单' : '查看全部'}
                  </button>
                )}
              </div>
            )}
            <ul
              id={fileListId}
              aria-label="已选文件"
              tabIndex={expanded ? 0 : undefined}
              className={`upload-files${expanded ? ' upload-files-expanded' : ''}${folderName ? ' upload-files-folder' : ''}`}
            >
              {shownEntries.map(({ file, path }, index) => {
                const relativeName = (folderName ? path.slice(1) : path).join(' / ') || file.name;
                const name = path.at(-1) || file.name;
                const { ext } = splitFileBaseNameAndExt(name);
                const kind = archiveExtensions.has(ext.toLowerCase())
                  ? 'archive'
                  : resolveNodeFileIdentity({ name, ext }).previewKind;
                return (
                  <li key={index} className="upload-file">
                    <span className="upload-file-icon" data-kind={kind} aria-hidden="true">
                      <OutlineIcon name={uploadFileIcons[kind]} inheritColor />
                    </span>
                    <span className="upload-file-name" title={relativeName}>{relativeName}</span>
                    <span className="upload-summary-meta">{formatSize(file.size)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="upload-destination">
            {targetNode && (
              <div>
                <span className="upload-field-label">{targetLabel}</span>
                <div className="upload-directory-path">
                  <OutlineIcon name="folder" />
                  <span>{targetNode.path}</span>
                </div>
              </div>
            )}
            <div>
              <span id={providerLabelId} className="upload-field-label">存储桶</span>
              <CompactSelect
                aria-labelledby={providerLabelId}
                aria-errormessage={validationMessage ? providerErrorId : undefined}
                aria-invalid={Boolean(validationMessage)}
                value={selectedAlias}
                disabled={loading || providers.length === 0}
                placeholder="选择存储桶"
                maxHeight={180}
                onChange={value => {
                  if (typeof value !== 'string') return;
                  setProviderAlias(value);
                  onProviderChange?.(value);
                }}
                renderSelectedItem={() => selectedProvider && (
                  <StorageProviderLabel provider={selectedProvider} defaultProvider={defaultProvider} checking={loading} />
                )}
              >
                {providers.map(provider => (
                  <Select.Option key={provider.alias} value={provider.alias} showTick={false}>
                    <StorageProviderLabel provider={provider} defaultProvider={defaultProvider} showCheck />
                  </Select.Option>
                ))}
              </CompactSelect>
              {validationMessage && (
                <p id={providerErrorId} className="upload-provider-error" role="alert">{validationMessage}</p>
              )}
            </div>
          </div>
        </Content>
      </Modal>
    </>
  );
};

export default UploadConfirmModal;
