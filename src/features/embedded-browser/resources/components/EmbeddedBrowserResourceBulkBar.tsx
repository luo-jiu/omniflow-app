import { useI18n } from '@/shared/i18n/react';
import React from 'react';

type EmbeddedBrowserResourceBulkBarProps = {
  canMerge: boolean;
  dedupeSameName: boolean;
  disabled: boolean;
  hasExpandedResources: boolean;
  hasResources: boolean;
  onClearSelection: () => void;
  onCopySelected: () => void;
  onDownloadSelected: () => void;
  onInvertSelection: () => void;
  onMergeSelected: () => void;
  onProcessSelected: () => void;
  onSelectAll: () => void;
  onToggleDedupeSameName: () => void;
  onToggleExpandAll: () => void;
  sameNameHiddenCount: number;
  selectedCount: number;
  selectedMergeableCount: number;
}

const EmbeddedBrowserResourceBulkBar: React.FC<EmbeddedBrowserResourceBulkBarProps> = ({
  canMerge,
  dedupeSameName,
  disabled,
  hasExpandedResources,
  hasResources,
  onClearSelection,
  onCopySelected,
  onDownloadSelected,
  onInvertSelection,
  onMergeSelected,
  onProcessSelected,
  onSelectAll,
  onToggleDedupeSameName,
  onToggleExpandAll,
  sameNameHiddenCount,
  selectedCount,
  selectedMergeableCount,
}) => {
  const { t } = useI18n();
  return (
  <div className="resource-bulk-bar">
    <div className="resource-bulk-summary">
      <span>
        {selectedMergeableCount
          ? t('capture.bulk.selectionWithMerge', { count: selectedCount, mergeable: selectedMergeableCount })
          : t('capture.bulk.selection', { count: selectedCount })}
      </span>
      <span className="resource-bulk-status">
        {selectedCount
          ? canMerge ? t('capture.bulk.pair') : t('capture.bulk.needsPair')
          : t('capture.bulk.help')}
      </span>
    </div>
    <div className="resource-bulk-actions">
      <button
        type="button"
        className="resource-card-btn"
        disabled={!hasResources}
        onClick={onSelectAll}
      >
        {t('capture.bulk.all')}
      </button>
      <button
        type="button"
        className="resource-card-btn"
        disabled={!hasResources}
        onClick={onInvertSelection}
      >
        {t('capture.bulk.invert')}
      </button>
      <button
        type="button"
        className="resource-card-btn"
        disabled={!selectedCount}
        onClick={onClearSelection}
      >
        {t('capture.bulk.clear')}
      </button>
      <button
        type="button"
        className="resource-card-btn"
        disabled={!selectedCount}
        onClick={onCopySelected}
      >
        {t('capture.bulk.copy')}
      </button>
      <button
        type="button"
        className="resource-card-btn"
        disabled={!selectedCount}
        onClick={onDownloadSelected}
      >
        {t('capture.bulk.download')}
      </button>
      <button
        type="button"
        className="resource-card-btn"
        disabled={!selectedCount}
        onClick={onProcessSelected}
      >
        {t('capture.bulk.process')}
      </button>
      <button
        type="button"
        className="resource-card-btn primary"
        disabled={disabled || !canMerge}
        onClick={onMergeSelected}
      >
        {t('capture.bulk.merge')}
      </button>
      <button
        type="button"
        className="resource-card-btn"
        disabled={!hasResources}
        onClick={onToggleExpandAll}
      >
        {hasExpandedResources ? t('capture.bulk.collapse') : t('capture.bulk.expand')}
      </button>
      <button
        type="button"
        className={`resource-card-btn ${dedupeSameName ? 'is-active' : ''}`}
        onClick={onToggleDedupeSameName}
      >
        {dedupeSameName && sameNameHiddenCount > 0
          ? t('capture.bulk.deduped', { count: sameNameHiddenCount })
          : t('capture.bulk.dedupe')}
      </button>
    </div>
  </div>
  );
};

export default EmbeddedBrowserResourceBulkBar;
