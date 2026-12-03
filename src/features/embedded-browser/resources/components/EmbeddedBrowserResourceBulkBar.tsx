import { useI18n } from '@/shared/i18n/react';
import React from 'react';

type EmbeddedBrowserResourceBulkBarProps = {
  canMerge: boolean;
  canDownload: boolean;
  canProcess: boolean;
  disabled: boolean;
  onClearSelection: () => void;
  onCopySelected: () => void;
  onDownloadSelected: () => void;
  onInvertSelection: () => void;
  onMergeSelected: () => void;
  onProcessSelected: () => void;
  selectedCount: number;
}

const EmbeddedBrowserResourceBulkBar: React.FC<EmbeddedBrowserResourceBulkBarProps> = ({
  canMerge,
  canDownload,
  canProcess,
  disabled,
  onClearSelection,
  onCopySelected,
  onDownloadSelected,
  onInvertSelection,
  onMergeSelected,
  onProcessSelected,
  selectedCount,
}) => {
  const { t } = useI18n();
  return (
  <div className="resource-bulk-bar">
    <div className="resource-bulk-summary">
      {t('capture.bulk.selection', { count: selectedCount })}
    </div>
    <div className="resource-bulk-actions">
      <button
        type="button"
        className="resource-card-btn"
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
        disabled={disabled || !selectedCount || !canDownload}
        onClick={onDownloadSelected}
      >
        {t('capture.bulk.download')}
      </button>
      <button
        type="button"
        className="resource-card-btn"
        disabled={disabled || !canProcess}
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
    </div>
  </div>
  );
};

export default EmbeddedBrowserResourceBulkBar;
