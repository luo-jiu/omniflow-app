import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { CompactModal } from '@/components/ui/compact-modal';
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { getNodeTypeLabel } from '@/features/file-identity';
import { useI18n } from '@/shared/i18n/react';
import type { RecycleBinItem } from '../services/file.api';
import { readRecycleBinPreview, TABLE_LIMITS, type RecyclePreview } from '../services/recycle-bin-preview';
import { formatBytes, formatDeletedAt, getRecycleItemName } from '../trash-presentation';

const PreviewModal = styled(CompactModal)`
  .semi-modal-title {
    user-select: none;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .metadata {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin-bottom: 12px;
    color: var(--app-text-secondary);
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .metadata strong { color: var(--app-accent); }
  .notice { margin: 8px 0 0; font-size: 12px; color: var(--app-text-secondary); }
`;

const Stage = styled.div`
  --stage-height: min(64vh, 580px);
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  min-width: 0;
  min-height: min(160px, var(--stage-height));
  overflow: hidden;
  border-radius: var(--app-radius-medium);
  background: var(--app-bg);
  color: var(--app-text);
  font-size: 13px;
  [role='status'] {
    padding: 16px;
    text-align: center;
    color: var(--app-text-secondary);
  }
  pre {
    ${workspaceScrollbarStyles}
    width: 100%;
    height: var(--stage-height);
    box-sizing: border-box;
    margin: 0;
    padding: 14px 16px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 13px/1.65 'JetBrains Mono', monospace;
    user-select: text;
    tab-size: 4;
  }
  video, img {
    display: block;
    min-width: 0;
    width: 100%;
    height: var(--stage-height);
    object-fit: contain;
  }
  audio { width: min(90%, 540px); }
  .sheet {
    ${workspaceScrollbarStyles}
    width: 100%;
    max-height: var(--stage-height);
    overflow: auto;
    user-select: text;
    font-variant-numeric: tabular-nums;
  }
  table {
    width: max-content;
    min-width: 100%;
    border-spacing: 0;
    text-align: start;
  }
  tr:nth-child(even) { background: var(--app-panel); }
  td {
    min-width: 72px;
    max-width: 206px;
    padding: 7px 8px;
    line-height: 1.5;
    vertical-align: top;
    border-inline-end: 1px solid var(--app-border);
    border-bottom: 1px solid var(--app-border);
  }
  td span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
`;

type Props = { item: RecycleBinItem; libraryId: number; onClose: () => void };

function Media({ preview, name, onError }: {
  preview: Extract<RecyclePreview, { src: string } | { blob: Blob }>;
  name: string;
  onError: () => void;
}) {
  const element = useRef<HTMLMediaElement | HTMLImageElement | null>(null);
  const attach = (node: typeof element.current) => { element.current = node; };
  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    const src = preview.kind === 'image' ? URL.createObjectURL(preview.blob) : preview.src;
    node.src = src;
    return () => {
      if ('pause' in node) node.pause();
      node.removeAttribute('src');
      if ('load' in node) node.load();
      if (preview.kind === 'image') URL.revokeObjectURL(src);
    };
  }, [preview]);

  if (preview.kind === 'image' || preview.kind === 'pdf') {
    return <img alt={name} ref={attach} draggable={false} onError={onError} />;
  }
  const player = {
    ref: attach, 'aria-label': name, onError, controls: true, preload: 'metadata', draggable: false,
    controlsList: 'nodownload noremoteplayback', disableRemotePlayback: true,
  };
  return preview.kind === 'video'
    ? <video {...player} playsInline disablePictureInPicture />
    : <audio {...player} />;
}

function PreviewContent({ item, libraryId }: Omit<Props, 'onClose'>) {
  const { locale, t } = useI18n();
  const [preview, setPreview] = useState<RecyclePreview>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // Skip the discarded mount before issuing a temporary link.
    void Promise.resolve().then(() => readRecycleBinPreview(item, libraryId, signal)).then(result => {
      if (!signal.aborted) setPreview(result);
    }).catch(() => {
      if (!signal.aborted) setPreview({ kind: 'failed' });
    });
    return () => controller.abort();
  }, [item, libraryId]);

  const name = getRecycleItemName(item);
  const content = () => {
    if (!preview) return <span role="status">{t('trash.preview.loading')}</span>;
    switch (preview.kind) {
      case 'empty': return <span role="status">{t('trash.preview.empty')}</span>;
      case 'failed': return <span role="status">{t('trash.preview.failed')}</span>;
      case 'unsupported': return <span role="status">{t('trash.preview.unsupported')}</span>;
      case 'large': return <span role="status">{t('trash.preview.large', { limit: formatBytes(locale, preview.limit) })}</span>;
      case 'text': return <pre tabIndex={0} aria-label={name}>{preview.text}</pre>;
      case 'table': return preview.rows.some(row => row.some(Boolean)) ? (
        <div className="sheet" tabIndex={0}>
          <table aria-label={name}><tbody>
            {preview.rows.map((row, index) => <tr key={index}>
              {row.map((value, column) => <td key={column}><span title={value}>{value}</span></td>)}
            </tr>)}
          </tbody></table>
        </div>
      ) : <span role="status">{t('trash.preview.blankTable')}</span>;
      default: return <Media preview={preview} name={name} onError={() => setPreview({ kind: 'failed' })} />;
    }
  };
  return <>
    <Stage onContextMenu={event => { if (preview?.kind !== 'text') event.preventDefault(); }}>
      {content()}
    </Stage>
    {preview?.kind === 'text' && preview.truncatedAt !== undefined && (
      <p className="notice">{t('trash.preview.truncated', { limit: formatBytes(locale, preview.truncatedAt) })}</p>
    )}
    {preview?.kind === 'pdf' && <p className="notice">{t('trash.preview.pdfFirstPage')}</p>}
    {preview?.kind === 'table' && (
      <p className="notice">{t(preview.format === 'xlsx' ? 'trash.preview.xlsxRange' : 'trash.preview.csvRange', TABLE_LIMITS)}</p>
    )}
  </>;
}

export function RecycleBinPreview({ item, libraryId, onClose }: Props) {
  const { locale, t } = useI18n();
  const [visible, setVisible] = useState(false);
  // Let Semi mount its portal after React's StrictMode effect replay.
  useEffect(() => { setVisible(true); }, []);
  const host = useWorkspaceModalHost(visible, onClose);
  if (item.type !== 'file' || item.libraryId !== libraryId) return null;
  const name = getRecycleItemName(item);
  return (
    <PreviewModal {...host} visible={visible} centered width={800} footer={null} title={<span title={name}>{name}</span>}>
      <div className="metadata">
        <strong>{t('trash.preview.title')}</strong>
        <span>{getNodeTypeLabel(item, t)}</span>
        {item.fileSize !== undefined && <span>{formatBytes(locale, item.fileSize)}</span>}
        {item.deletedAt && <span>{t('trash.deletedAt')} {formatDeletedAt(locale, item.deletedAt)}</span>}
      </div>
      <PreviewContent key={`${libraryId}:${item.id}:${item.deletedAt}`} item={item} libraryId={libraryId} />
    </PreviewModal>
  );
}
