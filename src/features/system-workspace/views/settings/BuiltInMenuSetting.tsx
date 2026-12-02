import { useI18n } from '@/shared/i18n/react';
import { Switch } from '@douyinfe/semi-ui';
import { useId } from 'react';
import { setBuiltInMenuMode, useBuiltInMenuMode } from '@/features/file-explorer/hooks/useBuiltInMenuMode';

export default function BuiltInMenuSetting() {
  const { t } = useI18n();
  const mode = useBuiltInMenuMode();
  const title = useId();
  const description = useId();

  return (
    <div className="setting-item">
      <div>
        <div id={title} className="setting-title">{t('shell.settings.builtInMenu.title')}</div>
        <div id={description} className="setting-desc">{t('shell.settings.builtInMenu.description')}</div>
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
