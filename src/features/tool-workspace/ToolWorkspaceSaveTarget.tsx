import React from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { useI18n } from '@/shared/i18n/react';
import { Panel } from './styles';

const Destination = styled(Panel)`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  .destination-label { font-size: 13px; font-weight: 600; }
  .path { ${focusVisibleStyles} display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; flex: 1 1 180px; padding: 6px 9px; border-radius: 6px; background: var(--app-bg); border: 1px solid var(--app-border); font: inherit; font-size: 12px; color: var(--app-text-muted); cursor: pointer; }
  .path span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .path[aria-invalid="true"] { border-color: var(--app-danger-border); }
  .error { font-size: 12px; color: var(--app-danger-text); }
`;

type Props = {
  className?: string;
  internalPathRequired: boolean;
  internalTargetMissing: boolean;
  isLocalSaveTarget: boolean;
  onPickSavePath: () => void;
  onToggleSaveTargetType: () => void;
  savePathDisplay: string;
};

export default function ToolWorkspaceSaveTarget({ className, internalPathRequired, internalTargetMissing, isLocalSaveTarget,
  onPickSavePath, onToggleSaveTargetType, savePathDisplay }: Props) {
  const { t } = useI18n();
  const error = internalPathRequired && internalTargetMissing;
  const errorId = React.useId();
  const label = t('media.tool.destination');
  return <Destination className={className}>
    <span className="destination-label">{label}</span>
    <SegmentedControl role="group" aria-label={label}>
      <TextSegmentButton aria-pressed={isLocalSaveTarget} onClick={() => !isLocalSaveTarget && onToggleSaveTargetType()}>{t('media.tool.local')}</TextSegmentButton>
      <TextSegmentButton aria-pressed={!isLocalSaveTarget} onClick={() => isLocalSaveTarget && onToggleSaveTargetType()}>{t('media.tool.library')}</TextSegmentButton>
    </SegmentedControl>
    <button type="button" className="path" onClick={onPickSavePath} aria-invalid={error} aria-describedby={error ? errorId : undefined}
      title={savePathDisplay || t('media.tool.pickDestination')}>
      <span>{savePathDisplay || t('media.tool.pickDestination')}</span><OutlineIcon name="folder-open" />
    </button>
    {error && <span id={errorId} className="error">{t('media.tool.needDestination')}</span>}
  </Destination>;
}
