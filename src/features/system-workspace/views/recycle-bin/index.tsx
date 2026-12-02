import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { useI18n } from '@/shared/i18n/react';
import { formatBytes, formatDeletedAt, formatStorageLocation, formatStorageLocationTitle, getRecycleStorageLocations,
  getTrashTranslator, showTrashError } from '@/features/file-explorer/trash-presentation';
import { useTrashConfirmation } from '@/features/file-explorer/hooks/useTrashConfirmation';
import { Empty, Toast } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import {
  fetchRecycleBinItems,
  type RecycleBinItem,
} from '@/features/file-explorer/services/file.api';
import {
  clearRecycleBinWithViewerCleanup,
  hardDeleteNodeSubtree,
} from '@/features/file-explorer/services/node-deletion';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import { markRepositoryTreeSnapshotDirty } from '@/features/file-explorer/hooks/useRepositoryTree';
import { useRestoreRecycleBinNode } from '@/features/file-explorer/hooks/useRestoreRecycleBinNode';
import { requestDesktopWindowActivation } from '@/utils/windowActivation';
import type { SystemWorkspaceViewProps } from '../../types';

const RecycleBinWorkspaceWrapper = styled.div`
  ${stripedListStyles}
  ${workspaceScrollbarStyles}
  --striped-list-row-height: 52px;
  width: 100%;
  overflow-x: auto;

  .list {
    min-width: 435px;
  }

  .row {
    display: grid;
    grid-template-columns: minmax(110px, 2.4fr) minmax(70px, 0.6fr) minmax(116px, 1fr) minmax(62px, 0.55fr) 60px;
    align-items: center;
    gap: 9px;
    padding: 0 10px;
    box-sizing: border-box;
  }

  .header-row {
    min-height: 36px;
    border-bottom: 1px solid var(--app-border);
    font-size: 12px;
    color: var(--app-text-secondary);
    font-weight: 600;
  }

  .item-row {
    ${stripedListRowStyles}
  }

  .name {
    min-width: 0;
  }

  .name-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    font-weight: 500;
  }

  .name-meta {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin-top: 2px;
    font-size: 12px;
    color: var(--semi-color-text-2);
  }

  .storage-location-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .storage-more {
    flex-shrink: 0;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--semi-color-primary);
    cursor: pointer;
    font-size: 12px;
    line-height: 1.3;
  }

  .type,
  .size,
  .time {
    font-size: 12px;
    color: var(--app-text-secondary);
    white-space: nowrap;
  }

  .size, .time {
    font-variant-numeric: tabular-nums;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 4px;
  }

  .icon-button {
    ${workspaceToolbarIconButtonStyles}
    color: var(--app-text-secondary);
  }

  .icon-button.danger:not(:disabled) {
    color: var(--app-danger-text);
  }

  .empty-state {
    padding: 38px 16px;
  }

  .empty-state .semi-empty-description {
    font-size: 12px;
  }

  @container (width < 560px) {
    .row {
      grid-template-columns: minmax(94px, 1fr) 60px 108px 52px 60px;
      gap: 6px;
      padding-inline: 8px;
    }
  }
`;

const RecycleBinWorkspace: React.FC<SystemWorkspaceViewProps> = ({ libraryId }) => {
  const { locale, t } = useI18n();
  const openConfirm = useTrashConfirmation(t);
  const [items, setItems] = useState<RecycleBinItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedStorageIds, setExpandedStorageIds] = useState<Set<number>>(() => new Set());

  const validLibraryId = Number.isFinite(libraryId) && libraryId > 0;
  const viewerAccountScope = useViewerAccountScope();

  const loadItems = useCallback(async () => {
    if (!validLibraryId) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const list = await fetchRecycleBinItems(libraryId);
      setItems(list);
    } catch (error) {
      showTrashError(error, 'trash.loadFailed');
    } finally {
      setLoading(false);
    }
  }, [libraryId, validLibraryId]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const toggleStorageExpanded = useCallback((itemId: number) => {
    setExpandedStorageIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }, []);

  const handleRestore = useRestoreRecycleBinNode(libraryId, useCallback((nodeId: number) => {
    setItems(prev => prev.filter(item => item.id !== nodeId));
  }, []));

  const handleHardDelete = async (item: RecycleBinItem) => {
    try {
      const result = await hardDeleteNodeSubtree({
        accountScope: viewerAccountScope,
        ancestorId: item.id,
        expectedDescendantCount: item.deletedDescendantCount,
        libraryId,
      });
      setItems(prev => prev.filter(x => x.id !== item.id));
      markRepositoryTreeSnapshotDirty(libraryId);
      if (
        result.draftCleanupFailed
        || result.viewerSessionCleanupFailed
        || result.subtreeCollectionFailed
      ) {
        Toast.warning(getTrashTranslator()('trash.deleteCleanupWarning'));
      } else {
        Toast.success(getTrashTranslator()('trash.deleted'));
      }
    } catch (error) {
      showTrashError(error, 'trash.deleteFailed');
    }
  };

  const openHardDeleteConfirm = (item: RecycleBinItem) => {
    requestDesktopWindowActivation(true);
    openConfirm({ kind: 'delete' }, () => handleHardDelete(item));
  };

  const handleClearRecycleBin = async () => {
    if (!validLibraryId || items.length === 0) {
      return;
    }
    requestDesktopWindowActivation(true);
    openConfirm({ kind: 'clear', count: items.length }, async () => {
      try {
        const result = await clearRecycleBinWithViewerCleanup({
          accountScope: viewerAccountScope,
          items,
          libraryId,
        });
        setItems([]);
        markRepositoryTreeSnapshotDirty(libraryId);
        if (
          result.draftCleanupFailed
          || result.viewerSessionCleanupFailed
          || result.subtreeCollectionFailed
        ) {
          Toast.warning(getTrashTranslator()('trash.clearCleanupWarning'));
        } else {
          Toast.success(getTrashTranslator()('trash.cleared', { count: result.clearedCount }));
        }
      } catch (error) {
        showTrashError(error, 'trash.clearFailed');
      }
    });
  };

  return (
    <RecycleBinWorkspaceWrapper>
      <div className="list" role="table" aria-label={t('trash.records')} aria-busy={loading}>
        <div className="row header-row" role="row">
          <div role="columnheader">{t('trash.name')}</div>
          <div role="columnheader">{t('trash.type')}</div>
          <div role="columnheader">{t('trash.deletedAt')}</div>
          <div role="columnheader">{t('trash.size')}</div>
          <div className="actions" role="columnheader" aria-label={t('trash.actions')}>
            <button type="button" className="icon-button danger" title={t('trash.clear')} aria-label={t('trash.clear')}
              disabled={items.length === 0 || loading} onClick={() => void handleClearRecycleBin()}>
              <OutlineIcon name="trash-stack" variant="rounded" inheritColor />
            </button>
            <button type="button" className="icon-button" title={t('trash.refresh')} aria-label={t('trash.refresh')}
              disabled={!validLibraryId || loading} onClick={() => void loadItems()}>
              <OutlineIcon name={loading ? 'loading' : 'refresh'} inheritColor />
            </button>
          </div>
        </div>

        <div role="rowgroup">
          {items.map(item => (
            <div className="row item-row" role="row" key={item.id}>
              <div className="name" role="cell">
                <div className="name-text" title={item.name}>
                  {item.name}
                  {item.type === 'file' && item.ext ? `.${item.ext}` : ''}
                </div>
                {item.type === 'dir' && getRecycleStorageLocations(item).length === 0 && (
                  <div className="name-meta">
                    {t('trash.contents', { count: item.deletedDescendantCount ?? 0 })}
                  </div>
                )}
                {getRecycleStorageLocations(item).length > 0 && (
                  <div className="name-meta" title={formatStorageLocationTitle(t, item)}>
                    {(expandedStorageIds.has(item.id)
                      ? getRecycleStorageLocations(item)
                      : getRecycleStorageLocations(item).slice(0, 2)
                    ).map((location) => (
                      <span
                        className="storage-location-text"
                        key={`${location.storageProvider || 'unknown'}:${location.storageBucket || ''}`}
                      >
                        {formatStorageLocation(t, location)}
                      </span>
                    ))}
                    {getRecycleStorageLocations(item).length > 2 && (
                      <button
                        className="storage-more"
                        type="button"
                        onClick={() => toggleStorageExpanded(item.id)}
                      >
                        {expandedStorageIds.has(item.id)
                          ? t('trash.storage.less')
                          : t('trash.storage.more', { count: getRecycleStorageLocations(item).length - 2 })}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="type" role="cell">
                {item.type === 'dir' ? t('trash.folder') : t('trash.file')}
              </div>
              <div className="time" role="cell">{formatDeletedAt(locale, item.deletedAt)}</div>
              <div className="size" role="cell">{item.type === 'file' ? formatBytes(locale, item.fileSize) : '--'}</div>
              <div className="actions" role="cell">
                <button type="button" className="icon-button" title={t('trash.restore')} aria-label={t('trash.restoreItem', { name: item.name })}
                  disabled={loading} onClick={() => void handleRestore(item)}>
                  <OutlineIcon name="archive-restore" inheritColor />
                </button>
                <button type="button" className="icon-button danger"
                  title={t('trash.delete')} aria-label={t('trash.deleteItem', { name: item.name })}
                  disabled={loading} onClick={() => openHardDeleteConfirm(item)}>
                  <OutlineIcon name="trash" variant="rounded" inheritColor />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      {items.length === 0 && !loading && <div className="empty-state">
        <Empty description={validLibraryId ? t('trash.empty') : t('trash.invalidLibrary')} />
      </div>}
    </RecycleBinWorkspaceWrapper>
  );
};

export default RecycleBinWorkspace;
