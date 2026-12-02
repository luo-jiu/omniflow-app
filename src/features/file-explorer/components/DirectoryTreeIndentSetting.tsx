import { Select } from '@douyinfe/semi-ui';
import { useId } from 'react';
import { useI18n } from '@/shared/i18n/react';
import { getAppPopupContainer } from '@/utils/popup-container';
import { setDirectoryTreeIndentMode, useDirectoryTreeIndentMode } from '../hooks/useDirectoryTreeIndentMode';

export default function DirectoryTreeIndentSetting() {
  const { t } = useI18n();
  const mode = useDirectoryTreeIndentMode();
  const titleId = useId();

  return (
    <div className="setting-item">
      <div>
        <div className="setting-title" id={titleId}>{t('files.settings.indent')}</div>
        <div className="setting-desc">
          {t(mode === 'uniform' ? 'files.settings.indentUniformHelp' : 'files.settings.indentShallowHelp')}
        </div>
      </div>
      <Select
        aria-labelledby={titleId}
        value={mode}
        style={{ width: 'min(188px, 45%)', flexShrink: 0 }}
        size="small"
        className="language-select"
        dropdownClassName="settings-language-dropdown"
        getPopupContainer={getAppPopupContainer}
        optionList={[
          { value: 'fixed-shallow', label: t('files.settings.indentShallow') },
          { value: 'uniform', label: t('files.settings.indentUniform') },
        ]}
        onChange={value => {
          if (value === 'fixed-shallow' || value === 'uniform') setDirectoryTreeIndentMode(value);
        }}
      />
    </div>
  );
}
