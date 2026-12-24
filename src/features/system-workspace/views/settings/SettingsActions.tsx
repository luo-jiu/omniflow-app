import { Button, Toast } from '@douyinfe/semi-ui';
import { useI18n } from '@/shared/i18n/react';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import {
  getLocalChromeBookmarkImportHint,
  importChromeBookmarksFromText,
  loadLocalChromeBookmarkFile,
  pickChromeBookmarkImportFile,
} from '@/features/embedded-browser/bookmarks/import/chrome-bookmark-import';

type ManagementSettingProps = {
  title: string;
  description: string;
  onManage: () => void;
};

export function ManagementSetting({ title, description, onManage }: ManagementSettingProps) {
  const { t } = useI18n();
  return (
    <div className="setting-item">
      <div>
        <div className="setting-title">{title}</div>
        <div className="setting-desc">{description}</div>
      </div>
      <Button theme="borderless" onClick={onManage} className="settings-action-btn manage">
        {t('shell.settings.manage')}
      </Button>
    </div>
  );
}

async function handleImportChromeBookmarks(sourceMode: 'local' | 'file') {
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
}

export function ChromeBookmarkImportSetting() {
  const { t } = useI18n();
  return (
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
  );
}
