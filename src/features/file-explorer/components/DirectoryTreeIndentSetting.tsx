import { Select } from '@douyinfe/semi-ui';
import { useId } from 'react';
import { getAppPopupContainer } from '@/utils/popup-container';
import { setDirectoryTreeIndentMode, useDirectoryTreeIndentMode } from '../hooks/useDirectoryTreeIndentMode';

export default function DirectoryTreeIndentSetting() {
  const mode = useDirectoryTreeIndentMode();
  const titleId = useId();

  return (
    <div className="setting-item">
      <div>
        <div className="setting-title" id={titleId}>目录树缩进</div>
        <div className="setting-desc">
          {mode === 'uniform'
            ? '空间不足时，所有层级一起收窄，同一层级始终对齐。'
            : '空间不足时，保留前两级的间距，从更深的层级开始收窄。'}
        </div>
      </div>
      <Select
        aria-labelledby={titleId}
        value={mode}
        style={{ width: 125 }}
        size="small"
        className="language-select"
        dropdownClassName="settings-language-dropdown"
        getPopupContainer={getAppPopupContainer}
        onChange={value => {
          if (value === 'fixed-shallow' || value === 'uniform') setDirectoryTreeIndentMode(value);
        }}
      >
        <Select.Option value="fixed-shallow">前两级固定</Select.Option>
        <Select.Option value="uniform">整树等距</Select.Option>
      </Select>
    </div>
  );
}
