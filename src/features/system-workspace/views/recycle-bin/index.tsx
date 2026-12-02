import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Empty, Toast } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import {
  fetchRecycleBinItems,
  type RecycleBinItem,
  type RecycleStorageLocation,
} from '@/features/file-explorer/services/file.api';
import {
  clearRecycleBinWithViewerCleanup,
  hardDeleteNodeSubtree,
} from '@/features/file-explorer/services/node-deletion';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import { markRepositoryTreeSnapshotDirty } from '@/features/file-explorer/hooks/useRepositoryTree';
import { useRestoreRecycleBinNode } from '@/features/file-explorer/hooks/useRestoreRecycleBinNode';
import { requestDesktopWindowActivation } from '@/utils/windowActivation';
import { openCompactConfirm } from '@/components/ui/compact-confirm';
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

function formatBytes(size?: number): string {
  if (!size || size <= 0) return '--';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = size;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function getRecycleStorageLocations(item: RecycleBinItem): RecycleStorageLocation[] {
  if (item.storageLocations && item.storageLocations.length > 0) {
    return item.storageLocations;
  }
  if (!item.storageProvider && !item.storageBucket) {
    return [];
  }
  return [{
    storageProvider: item.storageProvider,
    storageProviderType: item.storageProviderType,
    storageProviderLabel: item.storageProviderLabel,
    storageEndpoint: item.storageEndpoint,
    storageBucket: item.storageBucket,
    fileCount: item.type === 'file' ? 1 : undefined,
  }];
}

function formatStorageLocation(location: RecycleStorageLocation): string {
  const provider = location.storageProviderLabel && location.storageProvider
    ? `${location.storageProviderLabel}（${location.storageProvider}）`
    : location.storageProviderLabel || location.storageProvider || '';
  const parts = [
    provider,
    location.storageBucket ? `桶 ${location.storageBucket}` : '',
  ].filter(Boolean);
  const text = parts.length > 0 ? parts.join(' · ') : '物理存储未知';
  return location.fileCount && location.fileCount > 1 ? `${text} · ${location.fileCount} 个文件` : text;
}

function formatStorageLocationTitle(item: RecycleBinItem): string {
  const locations = getRecycleStorageLocations(item);
  if (locations.length === 0) {
    return '物理存储未知';
  }
  const lines = locations.map((location) => [
    formatStorageLocation(location),
    location.storageEndpoint ? `Endpoint: ${location.storageEndpoint}` : '',
  ].filter(Boolean).join(' · '));
  if (item.storageKey) {
    lines.push(`Key: ${item.storageKey}`);
  }
  return lines.join('\n');
}

function formatDeletedAt(value: string): string {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const yyyy = date.getFullYear();
  const mm = `${date.getMonth() + 1}`.padStart(2, '0');
  const dd = `${date.getDate()}`.padStart(2, '0');
  const hh = `${date.getHours()}`.padStart(2, '0');
  const mi = `${date.getMinutes()}`.padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

const RecycleBinWorkspace: React.FC<SystemWorkspaceViewProps> = ({ libraryId }) => {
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
    } catch (error: any) {
      Toast.error(error?.message || '加载回收站失败');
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
        Toast.warning('已彻底删除，但本地恢复数据可能未完整清理');
      } else {
        Toast.success('已彻底删除');
      }
    } catch (error: any) {
      Toast.error(error?.message || '彻底删除失败');
    }
  };

  const openHardDeleteConfirm = (item: RecycleBinItem) => {
    requestDesktopWindowActivation(true);
    openCompactConfirm({
      title: '确认彻底删除？',
      content: '彻底删除后无法恢复，并会清理对象存储文件。',
      okText: '彻底删除',
      cancelText: '取消',
      okType: 'danger',
      async onOk() {
        await handleHardDelete(item);
      },
    });
  };

  const handleClearRecycleBin = async () => {
    if (!validLibraryId || items.length === 0) {
      return;
    }
    requestDesktopWindowActivation(true);
    openCompactConfirm({
      title: '确认清空回收站？',
      content: `将彻底删除当前库回收站中的 ${items.length} 项内容，删除后无法恢复。`,
      okText: '清空回收站',
      cancelText: '取消',
      okType: 'danger',
      async onOk() {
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
            Toast.warning('回收站已清空，但本地恢复数据可能未完整清理');
          } else {
            Toast.success(result.clearedCount > 0
              ? `已清空回收站（${result.clearedCount} 项）`
              : '回收站已清空');
          }
        } catch (error: any) {
          Toast.error(error?.message || '清空回收站失败');
        }
      },
    });
  };

  return (
    <RecycleBinWorkspaceWrapper>
      <div className="list" role="table" aria-label="回收站记录" aria-busy={loading}>
        <div className="row header-row" role="row">
          <div role="columnheader">名称</div>
          <div role="columnheader">类型</div>
          <div role="columnheader">删除时间</div>
          <div role="columnheader">大小</div>
          <div className="actions" role="columnheader" aria-label="操作">
            <button type="button" className="icon-button danger" title="清空回收站" aria-label="清空回收站"
              disabled={items.length === 0 || loading} onClick={() => void handleClearRecycleBin()}>
              <OutlineIcon name="trash-stack" variant="rounded" inheritColor />
            </button>
            <button type="button" className="icon-button" title="刷新" aria-label="刷新"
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
                    包含 {item.deletedDescendantCount ?? 0} 项
                  </div>
                )}
                {getRecycleStorageLocations(item).length > 0 && (
                  <div className="name-meta" title={formatStorageLocationTitle(item)}>
                    {(expandedStorageIds.has(item.id)
                      ? getRecycleStorageLocations(item)
                      : getRecycleStorageLocations(item).slice(0, 2)
                    ).map((location) => (
                      <span
                        className="storage-location-text"
                        key={`${location.storageProvider || 'unknown'}:${location.storageBucket || ''}`}
                      >
                        {formatStorageLocation(location)}
                      </span>
                    ))}
                    {getRecycleStorageLocations(item).length > 2 && (
                      <button
                        className="storage-more"
                        type="button"
                        onClick={() => toggleStorageExpanded(item.id)}
                      >
                        {expandedStorageIds.has(item.id)
                          ? '收起'
                          : `更多 ${getRecycleStorageLocations(item).length - 2}`}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="type" role="cell">
                {item.type === 'dir' ? '文件夹' : '文件'}
              </div>
              <div className="time" role="cell">{formatDeletedAt(item.deletedAt)}</div>
              <div className="size" role="cell">{item.type === 'file' ? formatBytes(item.fileSize) : '--'}</div>
              <div className="actions" role="cell">
                <button type="button" className="icon-button" title="恢复" aria-label={`恢复 ${item.name}`}
                  disabled={loading} onClick={() => void handleRestore(item)}>
                  <OutlineIcon name="archive-restore" inheritColor />
                </button>
                <button type="button" className="icon-button danger"
                  title="彻底删除" aria-label={`彻底删除 ${item.name}`}
                  disabled={loading} onClick={() => openHardDeleteConfirm(item)}>
                  <OutlineIcon name="trash" variant="rounded" inheritColor />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      {items.length === 0 && !loading && <div className="empty-state">
        <Empty description={validLibraryId ? '回收站为空' : '当前资料库 ID 无效，无法加载回收站'} />
      </div>}
    </RecycleBinWorkspaceWrapper>
  );
};

export default RecycleBinWorkspace;
