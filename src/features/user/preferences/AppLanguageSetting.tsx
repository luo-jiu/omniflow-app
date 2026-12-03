import { CompactSelect } from '@/components/ui/compact-select';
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
      <CompactSelect
        aria-labelledby={labelId}
        value={locale}
        style={{ width: 'min(125px, 45%)', flexShrink: 0 }}
        getPopupContainer={getPopupContainer}
        optionList={APP_LOCALES.map(value => ({ value, label: APP_LOCALE_NAMES[value] }))}
        onChange={value => {
          if (!isAppLocale(value)) return;
          void chooseAppLanguage(user, value, selectionId => save({ language: value }, selectionId));
        }}
      />
    </div>
  );
}
