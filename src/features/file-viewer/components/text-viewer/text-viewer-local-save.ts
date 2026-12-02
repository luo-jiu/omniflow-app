import { DEFAULT_LOCALE, getTranslator, type AppLocale } from '@/shared/i18n';

interface TextViewerLocalSaveBridge {
  saveDownloadFile: (defaultFileName: string, options?: {
    filters?: Array<{
      name: string;
      extensions: string[];
    }>;
  }) => Promise<{
    canceled: boolean;
    filePath: string;
  }>;
  writeTextFile: (filePath: string, content: string) => Promise<string>;
}

function resolveFileExtension(fileName: string): string | null {
  const normalized = String(fileName || '').trim();
  const separatorIndex = normalized.lastIndexOf('.');
  if (separatorIndex <= 0 || separatorIndex === normalized.length - 1) return null;
  const extension = normalized.slice(separatorIndex + 1).toLowerCase();
  return /^[a-z0-9]+$/i.test(extension) ? extension : null;
}

export function resolveTextFileDialogFilters(fileName: string, locale: AppLocale = DEFAULT_LOCALE) {
  const t = getTranslator(locale);
  const extension = resolveFileExtension(fileName);
  return extension
    ? [
      { name: t('viewer.text.extensionFiles', { extension: extension.toUpperCase() }), extensions: [extension] },
      { name: t('viewer.text.allFiles'), extensions: ['*'] },
    ]
    : [{ name: t('viewer.text.allFiles'), extensions: ['*'] }];
}

export async function saveTextContentToDesktop(
  bridge: TextViewerLocalSaveBridge,
  fileName: string,
  content: string,
  locale: AppLocale = DEFAULT_LOCALE,
): Promise<string | null> {
  const defaultFileName = String(fileName || '').trim() || getTranslator(locale)('viewer.text.untitled');
  const saveResult = await bridge.saveDownloadFile(defaultFileName, {
    filters: resolveTextFileDialogFilters(defaultFileName, locale),
  });
  if (!saveResult || saveResult.canceled || !saveResult.filePath) return null;
  return bridge.writeTextFile(saveResult.filePath, content);
}
