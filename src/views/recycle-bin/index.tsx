import type React from 'react';
import styled from 'styled-components';
import { useI18n } from '@/shared/i18n/react';
import { useRecycleBin } from '@/features/file-explorer/hooks/useRecycleBin';
import {
  formatBytes, formatDeletedAt, formatStorageLocation, formatStorageLocationTitle, getRecycleStorageLocations,
} from '@/features/file-explorer/trash-presentation';
import { Button, Empty, Typography } from '@douyinfe/semi-ui';
import { IconChevronLeft } from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';
import { useNavigate, useParams } from 'react-router-dom';
import OpaquePageContainer from '@/components/OpaquePageContainer';

const Page = styled.div`
  --page-heading-indent: 38px;

  width: 100%;
  height: 100%;
  max-width: 760px;
  margin: 0 auto;
  padding: 38px 32px 27px;
  overflow: auto;
  -webkit-app-region: drag;

  & > * {
    -webkit-app-region: no-drag;
  }

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 11px;
    margin-bottom: 12px;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 11px;
  }

  .header-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
  }

  .page-back-button {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    min-width: 28px;
    padding: 0;
    border-radius: 7px;
  }

  .page-title {
    margin: 0;
    font-size: 23px;
    font-weight: 700;
    line-height: 1.15;
  }

  .subtitle {
    margin-left: var(--page-heading-indent);
    margin-bottom: 15px;
    max-width: 480px;
    color: var(--semi-color-text-2);
    font-size: 12px;
    line-height: 1.55;
  }

  .toolbar-button {
    height: 27px;
    min-height: 27px;
    padding: 0 9px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
  }

  .toolbar-button .semi-icon,
  .row-action-button .semi-icon {
    font-size: 12px;
  }

  .list {
    border: 1px solid var(--semi-color-border);
    border-radius: 9px;
    overflow: hidden;
    background: var(--semi-color-bg-0);
  }

  .row {
    display: grid;
    grid-template-columns: minmax(134px, 1.3fr) 67px 121px 80px 121px;
    align-items: center;
    gap: 9px;
    padding: 11px 12px;
    border-bottom: 1px solid var(--semi-color-border-light);
  }

  .row.header-row {
    font-size: 12px;
    color: var(--semi-color-text-2);
    background: var(--semi-color-fill-0);
    font-weight: 600;
  }

  .row:last-child {
    border-bottom: none;
  }

  .name {
    min-width: 0;
  }

  .name-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 500;
  }

  .name-meta {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin-top: 4px;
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
    color: var(--semi-color-text-2);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 5px;
  }

  .row-action-button {
    height: 25px;
    min-height: 25px;
    padding: 0 7px;
    border-radius: 6px;
    font-size: 10px;
    font-weight: 600;
  }

  .empty-state {
    padding: 38px 16px;
  }

  .empty-state .semi-empty-description {
    font-size: 11px;
  }

  @media (max-width: 760px) {
    padding: 29px 13px 16px;

    .row {
      grid-template-columns: minmax(120px, 1fr) 59px 94px 60px 101px;
      gap: 5px;
      padding: 8px 9px;
    }
  }
`;

const RecycleBin: React.FC = () => {
  const { locale, t } = useI18n();
  const navigate = useNavigate();
  const { id = '' } = useParams<{ id: string }>();
  const libraryId = Number(id);
  const { Title } = Typography;
  const {
    items, loading, validLibraryId, loadItems,
    expandedStorageIds, toggleStorageExpanded,
    handleRestore, openHardDeleteConfirm, handleClearRecycleBin,
  } = useRecycleBin(libraryId, t);
  const summaryText = validLibraryId ? t('trash.summary', { count: items.length }) : t('trash.invalidLibrary');

  return (
    <OpaquePageContainer>
      <Page>
        <div className="header">
          <div className="header-left">
            <Button
              icon={<IconChevronLeft style={{ fontSize: 14 }} />}
              theme="borderless"
              onClick={() => navigate(-1)}
              className="page-back-button"
              aria-label={t('trash.back')}
            />
            <Title heading={2} className="page-title">
              {t('trash.title')}
            </Title>
          </div>
          <div className="header-right">
            <Button
              icon={<OutlineIcon name="trash-stack" variant="rounded" inheritColor />}
              theme="borderless"
              type="danger"
              disabled={items.length === 0 || loading}
              onClick={() => void handleClearRecycleBin()}
              className="toolbar-button"
            >
              {t('trash.clear')}
            </Button>
            <Button
              icon={<OutlineIcon name="refresh" />}
              theme="borderless"
              loading={loading}
              onClick={() => void loadItems()}
              className="toolbar-button"
            >
              {t('trash.refresh')}
            </Button>
          </div>
        </div>

        <div className="subtitle">{summaryText}</div>

        <div className="list">
          <div className="row header-row">
            <div>{t('trash.name')}</div>
            <div>{t('trash.type')}</div>
            <div>{t('trash.deletedAt')}</div>
            <div>{t('trash.size')}</div>
            <div style={{ textAlign: 'right' }}>{t('trash.actions')}</div>
          </div>

          {items.length === 0 ? (
            <div className="empty-state">
              <Empty description={t('trash.empty')} />
            </div>
          ) : (
            items.map(item => (
              <div className="row" key={item.id}>
                <div className="name">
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
                <div className="type">{item.type === 'dir' ? t('trash.folder') : t('trash.file')}</div>
                <div className="time">{formatDeletedAt(locale, item.deletedAt)}</div>
                <div className="size">{item.type === 'file' ? formatBytes(locale, item.fileSize) : '--'}</div>
                <div className="actions">
                  <Button size="default" theme="borderless" className="row-action-button" onClick={() => void handleRestore(item)}>
                    {t('trash.restore')}
                  </Button>
                  <Button
                    size="default"
                    theme="borderless"
                    type="danger"
                    className="row-action-button"
                    onClick={() => openHardDeleteConfirm(item)}
                  >
                    {t('trash.delete')}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Page>
    </OpaquePageContainer>
  );
};

export default RecycleBin;
