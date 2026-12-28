import { Popover } from '@douyinfe/semi-ui';
import { useContext, useEffect, useState, type FC } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { RecordsArt } from '@/components/ui/records-page';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { RecycleBinPreview } from '@/features/file-explorer/components/RecycleBinPreview';
import { useRecycleBin } from '@/features/file-explorer/hooks/useRecycleBin';
import type { RecycleBinItem } from '@/features/file-explorer/services/file.api';
import { formatBytes, formatDeletedAt, getRecycleItemName, getRecycleLocationDetails } from '@/features/file-explorer/trash-presentation';
import { getNodeTypeLabel } from '@/features/file-identity';
import { FileGridPaper } from '@/features/file-labels/components/FileGridPaper';
import { getFileLabelFolderArtwork } from '@/features/file-labels/components/FileLabelFolderArtwork';
import { PreviewSlot } from '@/features/file-labels/components/file-label-results.styles';
import { FileResultsFiller, FileResultsSurface } from '@/features/file-labels/components/file-results.styles';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import type { LibraryOverview } from '@/features/resource-monitor/services/resource-monitor.api';
import { useI18n } from '@/shared/i18n/react';
import { getAppPopupContainer } from '@/utils/popup-container';
import type { SystemWorkspaceViewProps } from '../../types';
import { StorageDetails, TrashPanel } from './style';

type RowProps = {
  item: RecycleBinItem;
  loading: boolean;
  buckets: LibraryOverview['buckets'];
  onPreview: () => void;
  onRestore: () => void;
  onDelete: () => void;
};

function StorageCell({ item, buckets }: Pick<RowProps, 'item' | 'buckets'>) {
  const { t } = useI18n();
  const visible = useContext(WorkspaceVisibilityContext);
  const locations = getRecycleLocationDetails(t, item, buckets);
  const primary = locations.find(location => location.unreachable) ?? locations[0];
  if (!primary) return <div role="cell" className="storage" title={t('trash.storage.unknown')}>—</div>;

  return <div role="cell" className="storage" title={locations.map(location => location.title).join('\n')}>
    {primary.unreachable && <span className="unreachable" role="img" aria-label={t('monitor.overview.unreachable')}
      title={t('trash.storage.unreachableHint')}>
      <OutlineIcon name="alert" inheritColor />
    </span>}
    <span className="bucket-name">{primary.name}</span>
    {visible && locations.length > 1 && (
      <Popover trigger="click" position="bottom" motion={false} showArrow={false} getPopupContainer={getAppPopupContainer}
        content={<StorageDetails>
          {locations.map((location, index) => <div className="storage-location-text" key={index}
            data-unreachable={location.unreachable || undefined}>{location.title}</div>)}
        </StorageDetails>}>
        <button type="button" className="storage-more" aria-label={t('trash.storage.more', { count: locations.length - 1 })}>
          +{locations.length - 1}
        </button>
      </Popover>
    )}
  </div>;
}

function TrashRow({ item, loading, buckets, onPreview, onRestore, onDelete }: RowProps) {
  const { locale, t } = useI18n();
  const file = item.type === 'file';
  const name = getRecycleItemName(item);
  const kind = getNodeTypeLabel(item, t);
  const deletedAt = formatDeletedAt(locale, item.deletedAt);
  const size = file ? formatBytes(locale, item.fileSize) : t('trash.contents', { count: item.deletedDescendantCount ?? 0 });

  return (
    <div className="row item-row" role="row">
      <div className="name" role="cell" title={[kind, size, deletedAt].join(' · ')}>
        <PreviewSlot aria-hidden="true">
          {file ? <FileGridPaper name={name} /> : getFileLabelFolderArtwork()}
        </PreviewSlot>
        {file ? (
          <button type="button" className="name-text" title={name} aria-label={name} aria-haspopup="dialog"
            disabled={loading} onClick={onPreview}>
            <span>{item.name}</span>{name.slice(item.name.length)}
          </button>
        ) : (
          <div className="name-text" title={name}><span>{name}</span></div>
        )}
      </div>
      <div className="size" role="cell" title={size}>{size}</div>
      <div className="type" role="cell" title={kind}>{kind}</div>
      <StorageCell item={item} buckets={buckets} />
      <div className="time" role="cell" title={deletedAt}>{deletedAt}</div>
      <div className="actions" role="cell">
        {file && (
          <button type="button" className="icon-button" disabled={loading} onClick={onPreview}
            title={t('trash.preview.open')} aria-label={t('trash.previewItem', { name })} aria-haspopup="dialog">
            <OutlineIcon name="eye" variant="rounded" inheritColor />
          </button>
        )}
        <button type="button" className="icon-button" title={t('trash.restore')} aria-label={t('trash.restoreItem', { name })}
          disabled={loading} onClick={onRestore}>
          <OutlineIcon name="restore" variant="rounded" inheritColor />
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
    items, loading, loadFailed, validLibraryId, loadItems, buckets,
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
      <header className="trash-tools">
        <h2>{t('trash.title')}</h2>
        <span className="summary" role="status">{showCount && t('trash.summary', { count: items.length })}</span>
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
      </header>

      <div className="trash-list" data-workspace-scroll role="table" aria-label={t('trash.records')} aria-busy={loading}>
        <div className="row header-row" role="row">
          <div role="columnheader">{t('trash.name')}</div>
          <div className="size-column" role="columnheader">{t('trash.size')}</div>
          <div className="type" role="columnheader">{t('trash.type')}</div>
          <div className="storage" role="columnheader">{t('storage.column.bucket')}</div>
          <div className="time" role="columnheader">{t('trash.deletedAt')}</div>
          <div className="actions" role="columnheader">{t('trash.actions')}</div>
        </div>
        <FileResultsSurface className="trash-surface" role="rowgroup">
          <FileResultsFiller data-first-row="plain" aria-hidden="true" />
          {items.map(item => (
            <TrashRow key={item.id} item={item} loading={loading} buckets={buckets} onPreview={() => setPreviewId(item.id)}
              onRestore={() => void handleRestore(item)} onDelete={() => openHardDeleteConfirm(item)} />
          ))}
          {!items.length && <div className="empty-state" role="status">
            {loadFailed || !validLibraryId ? <OutlineIcon name="alert" inheritColor /> : !loading && <RecordsArt kind="trash" />}
            {emptyText}
          </div>}
        </FileResultsSurface>
      </div>
      {visible && previewItem && <RecycleBinPreview libraryId={libraryId} item={previewItem} onClose={() => setPreviewId(null)} />}
    </TrashPanel>
  );
}

export function RecycleBinPage({ libraryId }: { libraryId: number }) {
  const accountScope = useViewerAccountScope();
  if (!accountScope) return null;
  return <TrashRecords key={`${accountScope}:${libraryId}`} libraryId={libraryId} />;
}

const RecycleBinWorkspace: FC<SystemWorkspaceViewProps> = RecycleBinPage;
export default RecycleBinWorkspace;
