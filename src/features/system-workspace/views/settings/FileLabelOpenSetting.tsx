import { Select } from '@douyinfe/semi-ui';
import { useId } from 'react';
import { setFileLabelOpenMode, useFileLabelOpenMode } from '@/features/file-labels/hooks/useFileLabelOpenMode';
import { getAppPopupContainer } from '@/utils/popup-container';

const descriptions = {
  'view-default': '打开漫画、音乐等内置目录时，列表使用对应查看器，网格显示目录内容。',
  'built-in': '漫画进入阅读器，音乐进入播放器，归档进入对应的归档视图。',
  folder: '在列表或网格中打开漫画、音乐等内置目录时，浏览其中的文件。',
};

export default function FileLabelOpenSetting() {
  const mode = useFileLabelOpenMode();
  const title = useId();
  const description = useId();

  return (
    <div className="setting-item">
      <div>
        <div id={title} className="setting-title">标签页打开方式</div>
        <div id={description} className="setting-desc">{descriptions[mode]}</div>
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
        onChange={value => {
          if (value === 'view-default' || value === 'built-in' || value === 'folder') setFileLabelOpenMode(value);
        }}
      >
        <Select.Option value="view-default">跟随视图</Select.Option>
        <Select.Option value="built-in">按内置类型打开</Select.Option>
        <Select.Option value="folder">浏览原始目录</Select.Option>
      </Select>
    </div>
  );
}
