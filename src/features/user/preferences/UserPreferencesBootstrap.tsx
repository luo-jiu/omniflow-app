import { useContext, useEffect, useLayoutEffect } from 'react';
import { AppearanceControlContext } from '@/features/appearance/appearance.context';
import { useAuth } from '@/hooks/useAuth';
import { setAutoImportEnabled, setAutoImportWatchDirectory } from '@/features/file-explorer/auto-import/settings';
import { setFileTreeShowSuffix } from '@/utils/fileTreeSettings';
import { resolveUserPreferences } from './user-preferences';
import { bindAppLanguage, getCurrentAppLanguage } from './app-language';
import { Toast } from '@douyinfe/semi-ui';
import { getTranslator } from '@/shared/i18n';

const UserPreferencesBootstrap = () => {
  const { user, loading, setUserInfo } = useAuth();
  const appearance = useContext(AppearanceControlContext);
  const accountScope = user?.id ? `user:${user.id}` : 'anonymous';
  const legacyMode = user ? resolveUserPreferences(user.ext).theme : 'system';
  const bindAccount = appearance?.bindAccount;
  useLayoutEffect(() => { bindAccount?.(accountScope, legacyMode); }, [accountScope, bindAccount, legacyMode]);
  useLayoutEffect(() => {
    if (user || !loading) bindAppLanguage(user, setUserInfo, () => {
      if (document.hasFocus()) Toast.warning(getTranslator(getCurrentAppLanguage())('preferences.language.saveFailed'));
    });
  }, [loading, setUserInfo, user]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const preferences = resolveUserPreferences(user.ext);

    setFileTreeShowSuffix(preferences.fileTreeShowSuffix);
    setAutoImportEnabled(preferences.autoImportEnabled);
    setAutoImportWatchDirectory(preferences.autoImportWatchDirectory);
  }, [user]);

  return null;
};

export default UserPreferencesBootstrap;
