import { Select } from '@douyinfe/semi-ui';
import { useId } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { APP_LOCALES, APP_LOCALE_NAMES, isAppLocale } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { chooseAppLanguage } from './app-language';
import { useSaveUserPreferences } from './useSaveUserPreferences';

export function AppLanguageSetting({ getPopupContainer }: { getPopupContainer?: () => HTMLElement }) {
  const { user } = useAuth();
  const labelId = useId();
  const { locale, t } = useI18n();
  const save = useSaveUserPreferences();

  return (
    <div className="setting-item">
      <div>
        <div className="setting-title" id={labelId}>{t('preferences.language.title')}</div>
        <div className="setting-desc">{t('preferences.language.description')}</div>
      </div>
      <Select
        aria-labelledby={labelId}
        value={locale}
        style={{ width: 125 }}
        size="small"
        className="language-select"
        dropdownClassName="settings-language-dropdown"
        getPopupContainer={getPopupContainer}
        onChange={value => {
          if (!isAppLocale(value)) return;
          void chooseAppLanguage(user, value, selectionId => save({ language: value }, selectionId));
        }}
      >
        {APP_LOCALES.map(language => <Select.Option key={language} value={language}>
          {APP_LOCALE_NAMES[language]}
        </Select.Option>)}
      </Select>
    </div>
  );
}
