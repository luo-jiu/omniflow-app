import PluginManagement from '@/features/plugin-management/PluginManagement';
import AppearanceSettings from '@/features/appearance/AppearanceSettings';
import FileLabelOpenSetting from '@/features/system-workspace/views/settings/FileLabelOpenSetting';
import BuiltInMenuSetting from '@/features/system-workspace/views/settings/BuiltInMenuSetting';
import DirectoryTreeIndentSetting from '@/features/file-explorer/components/DirectoryTreeIndentSetting';
import React, { lazy, Suspense, useEffect, useState } from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import { Typography, Divider, Switch, Button, Input, Toast } from '@douyinfe/semi-ui';
import { IconChevronLeft } from '@douyinfe/semi-icons';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate } from 'react-router-dom';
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

const ThemeFoundationPreview = lazy(() => import('@/features/appearance/ThemeFoundationPreview'));

const SettingsPageWrapper = styled.div`
  position: relative;
  width: 100%;
  height: 100%;
  overflow: auto;
  background: var(--app-bg);

  .top-drag-region {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 38px;
    -webkit-app-region: drag;
    z-index: 0;
  }
`;

const SettingsWrapper = styled.div`
  --page-heading-indent: 39px;

  position: relative;
  z-index: 1;
  padding: 38px 46px;
  padding-top: 43px;
  max-width: 616px;
  margin: 0 auto;
  width: 100%;
  color: var(--semi-color-text-0);
  -webkit-app-region: drag;

  & > * {
    -webkit-app-region: no-drag;
  }

  .settings-header {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 7px;
  }

  .page-back-button {
    flex-shrink: 0;
    padding: 5px;
    border-radius: 7px;
  }

  .page-title {
    margin: 0;
    font-size: 23px;
    font-weight: 700;
    line-height: 1.15;
  }

  .settings-subtitle {
    margin-left: var(--page-heading-indent);
    margin-bottom: 23px;
    max-width: 482px;
    color: var(--semi-color-text-2);
    font-size: 12px;
    line-height: 1.6;
  }

  .setting-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    padding: 16px 0;
  }

  .setting-title {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.35;
  }

  .setting-desc {
    font-size: 11px;
    margin-top: 4px;
    color: var(--semi-color-text-2);
    line-height: 1.6;
  }

  .setting-control-group {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    width: min(56vw, 308px);
    justify-content: flex-end;
  }

  .setting-path-input {
    flex: 1;
    min-width: 0;
  }

  .setting-path-input .semi-input-wrapper,
  .setting-path-input .semi-input {
    font-size: 11px;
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
    border-radius: 6px;
    font-size: 11px;
    font-weight: 600;
    line-height: 30px;
    white-space: nowrap;
    transform: none;
  }

  .settings-action-btn.manage {
    border: 1px solid var(--semi-color-border);
    color: var(--semi-color-text-0);
    background: var(--semi-color-bg-0);
  }

  .settings-action-btn.manage:hover {
    background: var(--semi-color-bg-0);
    border-color: var(--semi-color-primary);
    color: var(--semi-color-primary);
  }

  .settings-action-btn.manage:active {
    background: var(--semi-color-bg-0);
    border-color: color-mix(in srgb, var(--semi-color-primary) 78%, var(--semi-color-border) 22%);
    color: color-mix(in srgb, var(--semi-color-primary) 88%, var(--semi-color-text-0) 12%);
  }

  .settings-action-btn.manage:focus-visible {
    background: var(--semi-color-bg-0);
    border-color: var(--semi-color-primary);
    color: var(--semi-color-primary);
  }

  .settings-action-btn.exit {
    border: 1px solid var(--semi-color-border);
    color: var(--semi-color-text-0);
    background: var(--semi-color-fill-0);
  }

  .settings-action-btn.exit:hover {
    background: var(--semi-color-fill-1);
    border-color: color-mix(in srgb, var(--semi-color-border) 85%, var(--semi-color-text-2));
  }

  .settings-action-btn.exit:active {
    background: var(--semi-color-fill-2);
  }

  .language-select {
    font-size: 11px;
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
    font-size: 11px;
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
`;

const SettingsDropdownStyle = createGlobalStyle`
  .settings-language-dropdown .semi-select-option {
    min-height: 26px;
    padding-top: 4px;
    padding-bottom: 4px;
    font-size: 11px;
    line-height: 18px;
  }

  .settings-language-dropdown .semi-select-option-selected {
    font-weight: 600;
  }
`;

const Settings: React.FC = () => {
  const { Title, Text } = Typography;
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [themePreviewOpen, setThemePreviewOpen] = useState(false);
  const { user } = useAuth();
  const { t } = useI18n();
  const savePreferences = useSaveUserPreferences();
  const navigate = useNavigate();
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

  if (pluginsOpen) return <PluginManagement onBack={() => setPluginsOpen(false)} />;
  if (themePreviewOpen) return (
    <SettingsPageWrapper>
      <Suspense fallback={null}>
        <ThemeFoundationPreview onBack={() => setThemePreviewOpen(false)} />
      </Suspense>
    </SettingsPageWrapper>
  );

  return (
    <SettingsPageWrapper>
      <SettingsDropdownStyle />
      <div className="top-drag-region" />
      <SettingsWrapper>
        <div className="settings-header">
          <Button
            icon={<IconChevronLeft style={{ fontSize: 14 }} />}
            theme="borderless"
            onClick={() => navigate(-1)}
            className="page-back-button"
            aria-label={t('shell.settings.goBack')}
          />
          <Title heading={2} className="page-title">{t('shell.settings.title')}</Title>
        </div>

        <div className="settings-subtitle">
          {t('shell.settings.subtitle')}
        </div>

        <Divider style={{ margin: '13px 0' }} />

        <div className="setting-item"><div><div className="setting-title">{t('shell.settings.pluginsTitle')}</div><div className="setting-desc">{t('shell.settings.pluginsDescription')}</div></div><button className="settings-action-btn manage" onClick={() => setPluginsOpen(true)}>{t('shell.settings.managePlugins')}</button></div>
        <AppearanceSettings
          showHeading
          onModeSaved={(mode) => { void persistPreferences({ theme: mode }); }}
          onOpenPreview={() => setThemePreviewOpen(true)}
        />

        <AppLanguageSetting />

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
            onClick={() => navigate('/settings/tags')}
            className="settings-action-btn manage"
          >
            {t('shell.settings.manage')}
          </Button>
        </div>

        <div className="setting-item">
          <div>
            <div className="setting-title">{t('shell.settings.browserMapping')}</div>
            <div className="setting-desc">{t('shell.settings.browserMappingHelp')}</div>
          </div>
          <Button
            theme="borderless"
            onClick={() => navigate('/settings/browser-file-mappings')}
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
            onClick={() => navigate('/settings/storage')}
            className="settings-action-btn manage"
          >
            {t('shell.settings.manage')}
          </Button>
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

        <Divider style={{ margin: '16px 0' }} />

        <section aria-labelledby="standalone-personalization-title">
          <Title id="standalone-personalization-title" heading={3} style={{ fontSize: 16, marginBottom: 7, lineHeight: 1.2 }}>{t('shell.settings.personalization')}</Title>
          <FileLabelOpenSetting />
          <BuiltInMenuSetting />
        </section>

        <Divider style={{ margin: '16px 0' }} />

        <div>
          <Title heading={3} style={{ fontSize: 16, marginBottom: 7, lineHeight: 1.2 }}>{t('shell.settings.about')}</Title>
          <Text style={{ fontSize: 11, color: 'var(--semi-color-text-2)' }}>Omniflow App v0.0.1</Text>
        </div>

        <div style={{ marginTop: 38, textAlign: 'center' }}>
          <Button
            theme="light"
            type="secondary"
            size="small"
            onClick={() => navigate(-1)}
            className="settings-action-btn exit"
          >
            {t('shell.settings.back')}
          </Button>
        </div>
      </SettingsWrapper>
    </SettingsPageWrapper>
  );
};

export default Settings;
