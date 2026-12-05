import { useId } from 'react';
import { useI18n } from '@/shared/i18n/react';

type Props = {
  canSave: boolean;
  canProcess: boolean;
  processHint?: string;
  processPending?: boolean;
  disabled: boolean;
  matchingCount: number;
  resourceCountLabel: string;
  hasPagedSection: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onCopySelected: () => void;
  onSave: () => void;
  onInvertSelection: () => void;
  onProcessSelected: () => void;
  selectedCount: number;
};

export default function EmbeddedBrowserResourceBulkBar({
  canSave, canProcess, processHint, processPending, disabled, onClearSelection, onCopySelected, onSave, onInvertSelection, onProcessSelected,
  selectedCount, matchingCount, resourceCountLabel, hasPagedSection, onSelectAll,
}: Props) {
  const { t } = useI18n();
  const hintId = useId();
  return <div className="resource-bulk-bar">
    <div className="resource-bulk-actions">
      <button type="button" className="resource-card-btn" disabled={disabled || selectedCount === matchingCount}
        aria-label={hasPagedSection ? t('capture.bulk.allPages', { count: matchingCount }) : undefined}
        title={hasPagedSection ? t('capture.bulk.allPagesHint') : undefined}
        onClick={onSelectAll}>{t('capture.bulk.all')}</button>
      <button type="button" className="resource-card-btn" disabled={disabled || !matchingCount} onClick={onInvertSelection}>{t('capture.bulk.invert')}</button>
      <button type="button" className="resource-card-btn" disabled={disabled || !selectedCount} onClick={onClearSelection}>{t('capture.bulk.clear')}</button>
      <button type="button" className="resource-card-btn" disabled={disabled || !selectedCount} onClick={onCopySelected}>{t('capture.bulk.copy')}</button>
      <button type="button" className="resource-card-btn primary" disabled={disabled || !selectedCount || !canSave}
        onClick={onSave}>{t('capture.bulk.save')}</button>
      <button type="button" className="resource-card-btn" disabled={disabled || !canProcess || !!processPending} aria-busy={processPending || undefined} aria-describedby={processHint ? hintId : undefined}
        onClick={onProcessSelected}>{t(processPending ? 'capture.manifest.analyzing' : 'capture.bulk.process')}</button>
    </div>
    <div className="resource-bulk-meta">
      <span>{resourceCountLabel}</span>
      {selectedCount > 0 && <span className="resource-bulk-summary">{t('capture.bulk.selection', { count: selectedCount })}</span>}
    </div>
    {processHint && <div id={hintId} className="resource-process-hint">{processHint}</div>}
  </div>;
}
