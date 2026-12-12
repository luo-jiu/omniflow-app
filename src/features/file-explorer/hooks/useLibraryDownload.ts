import { useCallback, useLayoutEffect, useRef } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { captureLibraryWindowScope } from '@/service/library-window-changes';
import { localizeApiError } from '@/service/request/localize-api-error';
import { useLiveI18n } from '@/shared/i18n/react';
import { ArchiveDownloadBlocked, downloadLibraryNodes, MissingDownloadLink, type LibraryDownloadTarget } from '../services/library-download';

export function useLibraryDownload(active: boolean, libraryId: number | null, resourceKey?: unknown, reloadToken?: number) {
  const { translate } = useLiveI18n();
  const generation = useRef(0);
  useLayoutEffect(() => () => {
    generation.current++;
  }, [active, libraryId, resourceKey, reloadToken]);

  return useCallback(async (target: LibraryDownloadTarget | readonly LibraryDownloadTarget[], isCurrent?: () => boolean) => {
    if (!active || !libraryId) return;
    const ticket = generation.current;
    const scope = captureLibraryWindowScope(libraryId);
    const sameAccount = () => captureLibraryWindowScope(libraryId) === scope;
    const current = () => generation.current === ticket && (!isCurrent || isCurrent()) && sameAccount();
    try {
      const names = await downloadLibraryNodes(libraryId, 'id' in target ? [target] : target, current, scope ? sameAccount : current);
      if (!names?.length || !current()) return;
      Toast.success(names.length === 1
        ? translate('files.feedback.downloaded', { name: names[0] })
        : translate('files.feedback.downloadedItems', { count: names.length }));
    } catch (error) {
      if (!current()) return;
      if (error instanceof ArchiveDownloadBlocked) {
        Toast.warning(translate('files.feedback.archiveDownloadBlocked'));
        return;
      }
      Toast.error(error instanceof MissingDownloadLink
        ? translate('media.download.fileLinkMissing')
        : localizeApiError(error, translate, translate('media.download.failed')));
    }
  }, [active, libraryId, translate]);
}
