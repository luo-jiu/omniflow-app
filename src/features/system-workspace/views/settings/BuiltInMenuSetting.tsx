import { Switch } from '@douyinfe/semi-ui';
import { useId } from 'react';
import { setBuiltInMenuMode, useBuiltInMenuMode } from '@/features/file-explorer/hooks/useBuiltInMenuMode';

export default function BuiltInMenuSetting() {
  const mode = useBuiltInMenuMode();
  const title = useId();
  const description = useId();

  return (
    <div className="setting-item">
      <div>
        <div id={title} className="setting-title">内置类型快捷菜单</div>
        <div id={description} className="setting-desc">在目录树右键菜单中直接选择类型图标，或开启、关闭文件夹归档。</div>
      </div>
      <Switch
        aria-labelledby={title}
        aria-describedby={description}
        size="small"
        checked={mode === 'inline'}
        onChange={checked => setBuiltInMenuMode(checked ? 'inline' : 'submenu')}
      />
    </div>
  );
}
