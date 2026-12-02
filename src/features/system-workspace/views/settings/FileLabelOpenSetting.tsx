import { useI18n } from '@/shared/i18n/react';
import { Select } from '@douyinfe/semi-ui';
import { useId } from 'react';
import { setFileLabelOpenMode, useFileLabelOpenMode } from '@/features/file-labels/hooks/useFileLabelOpenMode';
import { getAppPopupContainer } from '@/utils/popup-container';

const descriptions = {
  'view-default': 'shell.settings.tagOpen.description.view',
  'built-in': 'shell.settings.tagOpen.description.builtIn',
  folder: 'shell.settings.tagOpen.description.folder',
} as const;

export default function FileLabelOpenSetting() {
  const { t } = useI18n();
  const mode = useFileLabelOpenMode();
  const title = useId();
  const description = useId();

  return (
    <div className="setting-item">
      <div>
        <div id={title} className="setting-title">{t('shell.settings.tagOpen.title')}</div>
        <div id={description} className="setting-desc">{t(descriptions[mode])}</div>
      </div>
      <Select
        aria-labelledby={title}
        aria-describedby={description}
        value={mode}
        size="small"
        style={{ width: 140, flexShrink: 0 }}
        className="language-select"
        dropdownClassName="settings-language-dropdown"
        getPopupContainer={getAppPopupContainer}
        optionList={[
          { value: 'view-default', label: t('shell.settings.tagOpen.view') },
          { value: 'built-in', label: t('shell.settings.tagOpen.builtIn') },
          { value: 'folder', label: t('shell.settings.tagOpen.folder') },
        ]}
        onChange={value => {
          if (value === 'view-default' || value === 'built-in' || value === 'folder') setFileLabelOpenMode(value);
        }}
      />
    </div>
  );
}
