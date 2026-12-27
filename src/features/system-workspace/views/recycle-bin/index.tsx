import { useContext, useEffect, useState, type FC } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { RecordsPage } from '@/components/ui/records-page';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { RecycleBinPreview } from '@/features/file-explorer/components/RecycleBinPreview';
import { useRecycleBin } from '@/features/file-explorer/hooks/useRecycleBin';
import type { RecycleBinItem } from '@/features/file-explorer/services/file.api';
import {
  formatBytes, formatDeletedAt, formatStorageLocation, formatStorageLocationTitle, getRecycleItemName, getRecycleStorageLocations,
} from '@/features/file-explorer/trash-presentation';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import { useI18n } from '@/shared/i18n/react';
import type { SystemWorkspaceViewProps } from '../../types';
import { TrashPanel } from './style';

type RowProps = {
  item: RecycleBinItem;
  loading: boolean;
  expanded: boolean;
  onToggleStorage: () => void;
  onPreview: () => void;
  onRestore: () => void;
  onDelete: () => void;
};

function TrashRow({ item, loading, expanded, onToggleStorage, onPreview, onRestore, onDelete }: RowProps) {
  const { locale, t } = useI18n();
  const file = item.type === 'file';
  const name = getRecycleItemName(item);
  const locations = getRecycleStorageLocations(item);
  const deletedAt = formatDeletedAt(locale, item.deletedAt);
  const size = file ? formatBytes(locale, item.fileSize) : '—';

  return (
    <div className="row item-row" role="row">
      <div className="name" role="cell">
        <span className="node-icon" aria-hidden="true">
          {file ? getFileNodeIcon(item.ext, item.name, { mimeType: item.mimeType }) : getDirectoryBuiltInIcon()}
        </span>
        <div className="name-details">
          {file ? (
            <button type="button" className="name-text" title={name} aria-label={name} aria-haspopup="dialog"
              disabled={loading} onClick={onPreview}>
              <span>{item.name}</span>{name.slice(item.name.length)}
            </button>
          ) : (
            <div className="name-text" title={name}><span>{name}</span></div>
          )}
          {(!file || locations.length > 0) && (
            <div className="name-meta" data-expanded={expanded} title={locations.length ? formatStorageLocationTitle(t, item) : undefined}>
              {!file && <span className="contents">{t('trash.contents', { count: item.deletedDescendantCount ?? 0 })}</span>}
              {(expanded ? locations : locations.slice(0, 2)).map(location => (
                <span className="storage-location-text" key={`${location.storageProvider}:${location.storageBucket}`}>
                  {formatStorageLocation(t, location)}
                </span>
              ))}
              {locations.length > 2 && (
                <button type="button" className="storage-more" aria-expanded={expanded} onClick={onToggleStorage}>
                  {expanded ? t('trash.storage.less') : t('trash.storage.more', { count: locations.length - 2 })}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="type" role="cell">{file ? t('trash.file') : t('trash.folder')}</div>
      <div className="time" role="cell" title={deletedAt}>{deletedAt}</div>
      <div className="size" role="cell" title={size}>{size}</div>
      <div className="actions" role="cell">
        {file && (
          <button type="button" className="preview-button" disabled={loading} onClick={onPreview}
            title={t('trash.preview.open')} aria-label={t('trash.previewItem', { name })} aria-haspopup="dialog">
            <OutlineIcon name="eye" variant="rounded" inheritColor />
            <span className="action-label">{t('trash.preview.open')}</span>
          </button>
        )}
        <button type="button" className="icon-button" title={t('trash.restore')} aria-label={t('trash.restoreItem', { name })}
          disabled={loading} onClick={onRestore}>
          <OutlineIcon name="archive-restore" inheritColor />
        </button>
        <span className="divider" aria-hidden="true" />
        <button type="button" className="icon-button danger" title={t('trash.delete')}
          aria-label={t('trash.deleteItem', { name })} disabled={loading} onClick={onDelete}>
          <OutlineIcon name="trash" variant="rounded" inheritColor />
        </button>
      </div>
    </div>
  );
}

function TrashRecords({ libraryId }: { libraryId: number }) {
  const { t } = useI18n();
  const visible = useContext(WorkspaceVisibilityContext);
  const {
    items, loading, loadFailed, validLibraryId, loadItems,
    expandedStorageIds, toggleStorageExpanded,
    handleRestore, openHardDeleteConfirm, handleClearRecycleBin,
  } = useRecycleBin(libraryId, t);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const previewItem = previewId === null ? undefined : items.find(item => item.id === previewId && item.type === 'file');

  // Retained workspace panes stay mounted when hidden. A preview must not outlive its pane.
  useEffect(() => {
    if (!visible || !previewItem) setPreviewId(null);
  }, [visible, previewItem]);

  const emptyText = !validLibraryId ? t('trash.invalidLibrary') : loading ? t('trash.loading')
    : loadFailed ? t('trash.loadFailed') : t('trash.empty');
  const showCount = validLibraryId && !loadFailed && (!loading || items.length > 0);

  return (
    <TrashPanel>
      <div className="trash-tools">
        <span className="summary" role="status">
          {showCount ? t('trash.summary', { count: items.length }) : t('trash.records')}
        </span>
        <ThemeButton $variant="quiet" aria-label={t('trash.refresh')} title={t('trash.refresh')}
          disabled={!validLibraryId || loading} onClick={() => void loadItems()}>
          <OutlineIcon name={loading ? 'loading' : 'refresh'} inheritColor />
          <span className="action-label">{t('trash.refresh')}</span>
        </ThemeButton>
        <span className="divider" aria-hidden="true" />
        <ThemeButton $variant="quiet" className="danger" aria-label={t('trash.clear')} title={t('trash.clear')}
          disabled={items.length === 0 || loading} onClick={() => void handleClearRecycleBin()}>
          <OutlineIcon name="trash-stack" variant="rounded" inheritColor />
          <span className="action-label">{t('trash.clear')}</span>
        </ThemeButton>
      </div>

      {items.length > 0 ? (
        <div role="table" aria-label={t('trash.records')} aria-busy={loading}>
          <div className="row header-row" role="row">
            <div role="columnheader">{t('trash.name')}</div>
            <div role="columnheader">{t('trash.type')}</div>
            <div role="columnheader">{t('trash.deletedAt')}</div>
            <div role="columnheader">{t('trash.size')}</div>
            <div className="actions" role="columnheader">{t('trash.actions')}</div>
          </div>
          <div role="rowgroup">
            {items.map(item => (
              <TrashRow key={item.id} item={item} loading={loading} expanded={expandedStorageIds.has(item.id)}
                onToggleStorage={() => toggleStorageExpanded(item.id)} onPreview={() => setPreviewId(item.id)}
                onRestore={() => void handleRestore(item)} onDelete={() => openHardDeleteConfirm(item)} />
            ))}
          </div>
        </div>
      ) : (
        <div className="empty-state" role="status">
          <span className="empty-icon" aria-hidden="true">
            {loadFailed || !validLibraryId ? <OutlineIcon name="alert" inheritColor /> : <OutlineIcon name="trash" variant="rounded" inheritColor />}
          </span>
          {emptyText}
        </div>
      )}
      {visible && previewItem && <RecycleBinPreview libraryId={libraryId} item={previewItem} onClose={() => setPreviewId(null)} />}
    </TrashPanel>
  );
}

export function RecycleBinPage({ libraryId }: { libraryId: number }) {
  const { t } = useI18n();
  const accountScope = useViewerAccountScope();
  if (!accountScope) return null;
  return (
    <RecordsPage kind="trash" title={t('trash.title')} subtitle={t('trash.description')}>
      <TrashRecords key={`${accountScope}:${libraryId}`} libraryId={libraryId} />
    </RecordsPage>
  );
}

const RecycleBinWorkspace: FC<SystemWorkspaceViewProps> = RecycleBinPage;
export default RecycleBinWorkspace;
