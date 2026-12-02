import PluginManagement from '@/features/plugin-management/PluginManagement';
import AppearanceSettings from '@/features/appearance/AppearanceSettings';
import DirectoryTreeIndentSetting from '@/features/file-explorer/components/DirectoryTreeIndentSetting';
import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import styled, { createGlobalStyle, css } from 'styled-components';
import { Button, Input, Switch, Toast } from '@douyinfe/semi-ui';
import { useAuth } from '@/hooks/useAuth';
import { getFileTreeShowSuffix, setFileTreeShowSuffix } from '@/utils/fileTreeSettings';
import {
  getAutoImportEnabled,
  getAutoImportWatchDirectory,
  setAutoImportEnabled,
  setAutoImportWatchDirectory,
} from '@/features/file-explorer/auto-import/settings';
import { pickAutoImportDirectoryFromDesktop } from '@/features/file-explorer/services/desktop-auto-import.api';
import { resolveUserPreferences, type UserPreferences } from '@/features/user/preferences/user-preferences';
import { useSaveUserPreferences } from '@/features/user/preferences/useSaveUserPreferences';
import { AppLanguageSetting } from '@/features/user/preferences/AppLanguageSetting';
import { useI18n } from '@/shared/i18n/react';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import {
  getLocalChromeBookmarkImportHint,
  importChromeBookmarksFromText,
  loadLocalChromeBookmarkFile,
  pickChromeBookmarkImportFile,
} from '@/features/embedded-browser/bookmarks/import/chrome-bookmark-import';
import { getAppPopupContainer } from '@/utils/popup-container';
import BrowserFileMappingsPage from '@/views/browser-file-mappings';
import StorageSettings from '@/views/storage-settings';
import TagManagement from '@/views/tag-management';
import type { SystemWorkspaceViewProps } from '../../types';
import AppUpdateSettings from '@/features/app-update/components/AppUpdateSettings';
import FileLabelOpenSetting from './FileLabelOpenSetting';
import BuiltInMenuSetting from './BuiltInMenuSetting';
import SettingsSections from './SettingsSections';
import { buttonStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';

const ThemeFoundationPreview = lazy(() => import('@/features/appearance/ThemeFoundationPreview'));

const actionButtonTypography = css`
  font-size: 12px;
  font-weight: 600;
  line-height: 30px;
`;

const SettingsWrapper = styled.div`
  width: 100%;
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
  margin: 0;
  ${textToneStyles('primary')}

  .setting-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    padding: 16px 0;
  }

  .setting-title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
  }

  .setting-item > div:first-child { min-width: 0; overflow-wrap: anywhere; }

  .setting-desc {
    font-size: 12px;
    margin-top: 4px;
    ${textToneStyles('muted')}
    line-height: 1.6;
  }

  .setting-control-group {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    width: 360px;
    max-width: 55%;
    justify-content: flex-end;
  }

  .setting-path-input {
    flex: 1;
    min-width: 0;
  }

  .setting-path-input .semi-input-wrapper,
  .setting-path-input .semi-input {
    font-size: 12px;
  }

  .setting-path-input .semi-input-wrapper {
    min-height: 30px;
  }

  .settings-action-btn {
    box-sizing: border-box;
    height: 30px;
    min-height: 30px;
    min-width: 72px;
    padding: 0 12px;
    border-radius: var(--app-radius-medium);
    ${actionButtonTypography}
    white-space: nowrap;
    transform: none;
  }

  .settings-action-btn.manage {
    border: 1px solid transparent;
    ${buttonStyles('outline')}
    ${actionButtonTypography}
  }

  .settings-action-btn.exit {
    border: 1px solid transparent;
    ${buttonStyles('secondary')}
    ${actionButtonTypography}
  }

  /* 更新已下载时由消费者显式选择实心主按钮，不能被管理入口的描边外观覆盖。 */
  .settings-action-btn.manage:is(.semi-button-primary, .semi-button-primary-disabled):not(.semi-button-borderless):not(.semi-button-light):not(.semi-button-outline) {
    ${buttonStyles('primary')}
    ${actionButtonTypography}
  }

  .language-select {
    font-size: 12px;
  }

  .language-select.semi-select {
    height: 30px;
    max-height: 30px !important;
    overflow: hidden !important;
  }

  .language-select.semi-select::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  .language-select.semi-select,
  .language-select .semi-select-selection {
    height: 30px;
    min-height: 30px;
    max-height: 30px;
    font-size: 12px;
  }

  .language-select .semi-select-selection {
    align-items: center;
    overflow: hidden !important;
    padding-top: 0;
    padding-bottom: 0;
  }

  .language-select .semi-select-selection-placeholder,
  .language-select .semi-select-selection-rendered,
  .language-select .semi-select-selection-text,
  .language-select .semi-select-selection span {
    overflow: hidden !important;
  }

  .language-select .semi-select-selection-text {
    max-height: none !important;
    line-height: 30px;
    white-space: nowrap;
  }

  .language-select .semi-select-selection-text::-webkit-scrollbar {
    display: none;
  }

  .language-select .semi-select-arrow {
    align-self: center;
  }

  .chrome-bookmark-actions {
    width: auto;
  }

  .chrome-bookmark-actions .settings-action-btn {
    width: 92px;
    flex: 0 0 92px;
    padding: 0 10px;
  }

  .app-update-copy {
    flex: 1;
    min-width: 0;
  }

  .app-update-actions {
    width: 360px;
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    flex-shrink: 0;
  }

  .app-update-actions .settings-action-btn {
    min-width: 108px;
  }

  .app-version {
    font-size: 12px;
    ${textToneStyles('muted')}
    font-variant-numeric: tabular-nums;
  }

  .app-update-setting .setting-desc.is-error {
    color: var(--app-danger-text);
  }

  .app-update-progress {
    width: min(280px, 100%);
    height: 4px;
    margin-top: 8px;
    border-radius: 999px;
    overflow: hidden;
    background: var(--semi-color-fill-1);
  }

  .app-update-progress > span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--semi-color-primary);
    transition: width 0.16s ease;
  }
`;

const SettingsDropdownStyle = createGlobalStyle`
  .settings-language-dropdown .semi-select-option {
    min-height: 26px;
    padding-top: 4px;
    padding-bottom: 4px;
    font-size: 12px;
    line-height: 18px;
  }

  .settings-language-dropdown .semi-select-option-selected {
    font-weight: 600;
  }
`;

const SettingsWorkspace: React.FC<SystemWorkspaceViewProps> = ({
  onSettingsSectionChange,
  settingsSection = 'home',
}) => {
  const lastCategory = useRef('appearance');
  const rememberCategory = useCallback((id: string) => { lastCategory.current = id; }, []);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [themePreviewOpen, setThemePreviewOpen] = useState(false);
  const { user } = useAuth();
  const { t } = useI18n();
  const savePreferences = useSaveUserPreferences();
  const [showFileSuffix, setShowFileSuffix] = useState<boolean>(() => getFileTreeShowSuffix());
  const [autoImportEnabled, setAutoImportEnabledState] = useState<boolean>(() => getAutoImportEnabled());
  const [autoImportWatchDirectory, setAutoImportWatchDirectoryState] = useState<string>(() => getAutoImportWatchDirectory());

  useEffect(() => {
    if (!user) {
      return;
    }

    const preferences = resolveUserPreferences(user.ext);
    setShowFileSuffix(preferences.fileTreeShowSuffix);
    setAutoImportEnabledState(preferences.autoImportEnabled);
    setAutoImportWatchDirectoryState(preferences.autoImportWatchDirectory);
  }, [user]);

  const persistPreferences = async (patch: UserPreferences) => {
    const saved = await savePreferences(patch);
    if (!saved) Toast.warning(getTranslator(getCurrentAppLanguage())('preferences.saveFailed'));
    return saved;
  };

  const persistAutoImportWatchDirectory = async (value: string) => {
    setAutoImportWatchDirectoryState(value);
    setAutoImportWatchDirectory(value);
    return persistPreferences({ autoImportWatchDirectory: value });
  };

  const handlePickAutoImportDirectory = async () => {
    try {
      const directoryPath = await pickAutoImportDirectoryFromDesktop();
      if (!directoryPath) {
        return;
      }
      const saved = await persistAutoImportWatchDirectory(directoryPath);
      if (saved) {
        Toast.success(getTranslator(getCurrentAppLanguage())('shell.settings.watchDirectorySaved'));
      }
    } catch {
      Toast.error(getTranslator(getCurrentAppLanguage())('shell.settings.watchDirectoryFailed'));
    }
  };

  const handleImportChromeBookmarks = async (sourceMode: 'local' | 'file') => {
    try {
      const picked = sourceMode === 'local'
        ? await loadLocalChromeBookmarkFile()
        : await pickChromeBookmarkImportFile();
      if (!picked) {
        return;
      }
      const source = sourceMode === 'local'
        ? `chrome-local:${picked.filePath || getLocalChromeBookmarkImportHint()}`
        : `chrome-file:${picked.filePath || 'selected-file'}`;
      const result = await importChromeBookmarksFromText(picked.content, source);
      Toast.success(getTranslator(getCurrentAppLanguage())('shell.settings.bookmarksImported', { count: result.importedCount }));
    } catch {
      Toast.error(getTranslator(getCurrentAppLanguage())('shell.settings.importFailed'));
    }
  };

  const goHome = () => {
    onSettingsSectionChange?.('home');
  };

  if (pluginsOpen) return <PluginManagement onBack={() => setPluginsOpen(false)} />;

  if (themePreviewOpen) return <Suspense fallback={null}>
    <ThemeFoundationPreview embedded onBack={() => setThemePreviewOpen(false)} />
  </Suspense>;

  if (settingsSection === 'tags') {
    return <TagManagement embedded onBack={goHome} />;
  }

  if (settingsSection === 'storage') {
    return <StorageSettings embedded onBack={goHome} />;
  }

  if (settingsSection === 'browser-mappings') {
    return <BrowserFileMappingsPage embedded onBack={goHome} />;
  }

  return (
    <SettingsWrapper>
      <SettingsDropdownStyle />
      <SettingsSections initialCategory={lastCategory.current} onCategoryChange={rememberCategory}>
      <section data-settings-section="appearance" aria-labelledby="settings-appearance-title">
        <h2 className="settings-section-title" id="settings-appearance-title">{t('shell.settings.appearance')}</h2>
        <AppearanceSettings
          onModeSaved={(mode) => { void persistPreferences({ theme: mode }); }}
          onOpenPreview={() => {
            lastCategory.current = 'appearance';
            setThemePreviewOpen(true);
          }}
        />
      </section>

      <section data-settings-section="general" aria-labelledby="settings-general-title">
      <h2 className="settings-section-title" id="settings-general-title">{t('shell.settings.general')}</h2>
      <AppLanguageSetting getPopupContainer={getAppPopupContainer} />
      </section>

      <section data-settings-section="personalization" aria-labelledby="settings-personalization-title">
        <h2 className="settings-section-title" id="settings-personalization-title">{t('shell.settings.personalization')}</h2>
        <FileLabelOpenSetting />
        <BuiltInMenuSetting />
      </section>

      <section data-settings-section="files" aria-labelledby="settings-files-title">
      <h2 className="settings-section-title" id="settings-files-title">{t('shell.settings.files')}</h2>
      <DirectoryTreeIndentSetting />
      <div className="setting-item">
        <div>
          <div className="setting-title">{t('shell.settings.fileExtensions')}</div>
          <div className="setting-desc">{t('shell.settings.fileExtensionsHelp')}</div>
        </div>
        <Switch
          size="small"
          checked={showFileSuffix}
          onChange={(checked) => {
            setShowFileSuffix(checked);
            setFileTreeShowSuffix(checked);
            void persistPreferences({ fileTreeShowSuffix: checked });
          }}
        />
      </div>

      <div className="setting-item">
        <div>
          <div className="setting-title">{t('shell.settings.autoImport')}</div>
          <div className="setting-desc">{t('shell.settings.autoImportHelp')}</div>
        </div>
        <Switch
          size="small"
          checked={autoImportEnabled}
          onChange={(checked) => {
            setAutoImportEnabledState(checked);
            setAutoImportEnabled(checked);
            void persistPreferences({ autoImportEnabled: checked });
          }}
        />
      </div>

      <div className="setting-item">
        <div>
          <div className="setting-title">{t('shell.settings.watchDirectory')}</div>
          <div className="setting-desc">{t('shell.settings.watchDirectoryHelp')}</div>
        </div>
        <div className="setting-control-group">
          <Input
            className="setting-path-input"
            value={autoImportWatchDirectory}
            placeholder={t('shell.settings.watchDirectoryPlaceholder')}
            onChange={(value) => {
              setAutoImportWatchDirectoryState(value);
            }}
            onBlur={() => {
              void persistAutoImportWatchDirectory(autoImportWatchDirectory);
            }}
          />
          <Button
            theme="borderless"
            className="settings-action-btn manage"
            onClick={() => {
              void handlePickAutoImportDirectory();
            }}
          >
            {t('shell.settings.choose')}
          </Button>
        </div>
      </div>

      <div className="setting-item">
        <div>
          <div className="setting-title">{t('shell.settings.tagManagement')}</div>
          <div className="setting-desc">{t('shell.settings.tagManagementHelp')}</div>
        </div>
        <Button
          theme="borderless"
          onClick={() => onSettingsSectionChange?.('tags')}
          className="settings-action-btn manage"
        >
          {t('shell.settings.manage')}
        </Button>
      </div>

      <div className="setting-item">
        <div>
          <div className="setting-title">{t('shell.settings.storage')}</div>
          <div className="setting-desc">{t('shell.settings.storageHelp')}</div>
        </div>
        <Button
          theme="borderless"
          onClick={() => onSettingsSectionChange?.('storage')}
          className="settings-action-btn manage"
        >
          {t('shell.settings.manage')}
        </Button>
      </div>
      </section>

      <section data-settings-section="browser" aria-labelledby="settings-browser-title">
      <h2 className="settings-section-title" id="settings-browser-title">{t('shell.settings.browser')}</h2>
      <div className="setting-item">
        <div>
          <div className="setting-title">{t('shell.settings.browserMapping')}</div>
          <div className="setting-desc">{t('shell.settings.browserMappingHelp')}</div>
        </div>
        <Button theme="borderless" onClick={() => onSettingsSectionChange?.('browser-mappings')} className="settings-action-btn manage">{t('shell.settings.manage')}</Button>
      </div>
      <div className="setting-item">
        <div>
          <div className="setting-title">{t('shell.settings.importChrome')}</div>
          <div className="setting-desc">{t('shell.settings.importChromeHelp')}</div>
        </div>
        <div className="setting-control-group chrome-bookmark-actions">
          <Button
            theme="borderless"
            onClick={() => {
              void handleImportChromeBookmarks('local');
            }}
            className="settings-action-btn manage"
          >
            {t('shell.settings.importLocal')}
          </Button>
          <Button
            theme="borderless"
            onClick={() => {
              void handleImportChromeBookmarks('file');
            }}
            className="settings-action-btn manage"
          >
            {t('shell.settings.importFile')}
          </Button>
        </div>
      </div>
      </section>

      <section data-settings-section="plugins" aria-labelledby="settings-plugins-title">
      <h2 className="settings-section-title" id="settings-plugins-title">{t('shell.settings.plugins')}</h2>
      <div className="setting-item"><div><div className="setting-title">{t('shell.settings.pluginsTitle')}</div><div className="setting-desc">{t('shell.settings.pluginsDescription')}</div></div><button type="button" className="settings-action-btn manage" onClick={() => setPluginsOpen(true)}>{t('shell.settings.managePlugins')}</button></div>
      </section>

      <section data-settings-section="about" aria-labelledby="settings-about-title">
      <h2 className="settings-section-title" id="settings-about-title">{t('shell.settings.aboutUpdates')}</h2>
      <AppUpdateSettings />
      <div className="setting-desc">Omniflow App</div>
      </section>
      </SettingsSections>
    </SettingsWrapper>
  );
};

export default SettingsWorkspace;
