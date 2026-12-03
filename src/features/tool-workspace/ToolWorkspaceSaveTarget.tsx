import React from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { useI18n } from '@/shared/i18n/react';
import { Panel } from './styles';

const Destination = styled(Panel)`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  .destination-label { font-size: 13px; font-weight: 600; }
  .modes { display: inline-flex; background: var(--app-bg); padding: 2px; border-radius: 7px; }
  button { ${focusVisibleStyles} font: inherit; font-size: 12px; color: var(--app-text-muted); cursor: pointer; }
  .mode { background: transparent; border: 0; border-radius: 5px; padding: 5px 10px; }
  .mode[aria-pressed="true"] { background: var(--app-bg-elevated); color: var(--semi-color-primary); }
  .path { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; flex: 1 1 180px; padding: 6px 9px; border-radius: 6px; background: var(--app-bg); border: 1px solid var(--app-border); }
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
    <div className="modes" role="group" aria-label={label}>
      <button type="button" className="mode" aria-pressed={isLocalSaveTarget} onClick={() => !isLocalSaveTarget && onToggleSaveTargetType()}>{t('media.tool.local')}</button>
      <button type="button" className="mode" aria-pressed={!isLocalSaveTarget} onClick={() => isLocalSaveTarget && onToggleSaveTargetType()}>{t('media.tool.library')}</button>
    </div>
    <button type="button" className="path" onClick={onPickSavePath} aria-invalid={error} aria-describedby={error ? errorId : undefined}
      title={savePathDisplay || t('media.tool.pickDestination')}>
      <span>{savePathDisplay || t('media.tool.pickDestination')}</span><OutlineIcon name="folder-open" />
    </button>
    {error && <span id={errorId} className="error">{t('media.tool.needDestination')}</span>}
  </Destination>;
}
