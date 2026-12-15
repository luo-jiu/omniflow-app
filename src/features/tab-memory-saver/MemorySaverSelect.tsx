import { Toast } from '@douyinfe/semi-ui';
import { useId } from 'react';
import styled from 'styled-components';
import { CompactSelect } from '@/components/ui/compact-select';
import { useI18n } from '@/shared/i18n/react';
import { isMemorySaverMode, MEMORY_SAVER_MODES, type MemorySaverMode } from '@/shared/tab-memory-saver';
import { getAppPopupContainer } from '@/utils/popup-container';
import { useFileMemorySaver } from './preferences';

const ModeDescription = styled.span`
  display: block;
  margin-top: 2px;
  color: var(--app-text-secondary);
  font-weight: 400;
`;

interface Props {
  labelledBy: string;
  mode: MemorySaverMode;
  onError?: (message: string) => void;
  onChange: (mode: MemorySaverMode) => boolean;
}

export function MemorySaverSelect({ labelledBy, mode, onChange, onError }: Props) {
  const { t } = useI18n();
  return <CompactSelect
    aria-labelledby={labelledBy}
    value={mode}
    style={{ width: 132, maxWidth: '100%', flexShrink: 0 }}
    getPopupContainer={getAppPopupContainer}
    position="bottomRight"
    dropdownMatchSelectWidth={false}
    dropdownStyle={{ width: 288 }}
    renderSelectedItem={() => t(`shell.memorySaver.${mode}`)}
    optionList={MEMORY_SAVER_MODES.map(value => ({
      value,
      label: <span>
        {value === 'balanced' ? t('shell.memorySaver.balancedRecommended') : t(`shell.memorySaver.${value}`)}
        <ModeDescription>{t(`shell.memorySaver.${value}Hint`)}</ModeDescription>
      </span>,
    }))}
    onChange={value => {
      if (!isMemorySaverMode(value) || onChange(value)) return;
      const message = t('shell.memorySaver.saveFailed');
      if (onError) onError(message);
      else Toast.error(message);
    }}
  />;
}

export function FileMemorySaverSetting() {
  const { t } = useI18n();
  const label = useId();
  const { mode, setMode } = useFileMemorySaver();
  return <div className="setting-item">
    <div>
      <div className="setting-title" id={label}>{t('shell.memorySaver.files')}</div>
      <div className="setting-desc">{t('shell.memorySaver.filesHelp')}</div>
    </div>
    <MemorySaverSelect labelledBy={label} mode={mode} onChange={setMode} />
  </div>;
}
