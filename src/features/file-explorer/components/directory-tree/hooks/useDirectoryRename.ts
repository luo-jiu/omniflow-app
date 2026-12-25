import { useState } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { getTranslator, type Translate } from '@/shared/i18n';
import { buildFileFullName, splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { validateWindowsLikeFileName } from '@/utils/windowsFileName';
import type { Node as RepositoryNode } from '../../../hooks/use-repository-tree/types';
import { renameNode } from '../../../services/file.api';
import type { DirectoryTreeProps } from '../types';

export function useDirectoryRename(
  libraryId: number,
  onRenameSuccess: DirectoryTreeProps['onRenameSuccess'],
  t: Translate,
) {
  const [key, setKey] = useState<string | null>(null);
  const [name, setName] = useState('');

  function beginRename(node: RepositoryNode) {
    const base = node.data?.rawName || node.label || '';
    const ext = node.data?.rawExt ?? node.ext ?? '';
    setKey(node.key);
    setName(node.isLeaf ? buildFileFullName(base, ext) : base);
  }

  function renameCreatedDirectory(newKey: string, initialName: string) {
    setName(initialName);
    setKey(newKey);
  }

  function cancel() {
    setKey(null);
    setName('');
  }

  async function confirm(node: RepositoryNode) {
    if (name.trim() === '') {
      Toast.warning(t('files.feedback.nameRequired'));
      setKey(null);
      return;
    }

    const isFile = node.isLeaf === true;
    const base = String(node.data?.rawName || node.label || '');
    const ext = String(node.data?.rawExt ?? node.ext ?? '').replace(/^\./, '');
    const current = isFile ? buildFileFullName(base, ext) : base;
    if (name === current) {
      cancel();
      return;
    }

    if (!validateWindowsLikeFileName(name).valid) {
      Toast.warning(t('files.feedback.nameRequired'));
      return;
    }
    const next = isFile ? splitFileBaseNameAndExt(name) : { name, ext: undefined };
    if (!next.name) {
      Toast.warning(t('files.feedback.nameRequired'));
      return;
    }

    try {
      await renameNode({ libraryId, id: node.id, ...next });
      Toast.success(getTranslator(getCurrentAppLanguage())('request.rename.succeeded'));
      onRenameSuccess?.(node.key, next);
      cancel();
    } catch (error) {
      runtimeLogger.error('重命名失败:', error);
      const translate = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(error, translate, translate('request.rename.failed')));
    }
  }

  return { beginRename, renameCreatedDirectory, edit: { key, name, onChange: setName, confirm, cancel } };
}
