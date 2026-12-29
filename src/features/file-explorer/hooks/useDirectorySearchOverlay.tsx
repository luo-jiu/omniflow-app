import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { openOverlaySession, type OverlaySession } from '@/service/overlay/overlay.api';
import { locateNodeInDirectoryTree } from '../services/tree-locate';
import { useLiveI18n } from '@/shared/i18n/react';
import { runtimeLogger } from '@/utils/runtimeLogger';
import DirectorySearchDialog from '../components/directory-tree/modals/DirectorySearchDialog';

export function useDirectorySearchOverlay(libraryId: number, visible = true) {
  const { translate } = useLiveI18n();
  const accountScope = useViewerAccountScope();
  const scope = JSON.stringify([libraryId, accountScope]);
  const [fallbackScope, setFallbackScope] = useState<string | null>(null);
  const sessionRef = useRef<OverlaySession<'directory-search'> | null>(null);

  const cancelNative = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;
    void session.cancel().catch(error => runtimeLogger.warn('关闭资料库搜索失败:', error));
  }, []);

  useLayoutEffect(() => {
    setFallbackScope(null);
    return cancelNative;
  }, [cancelNative, scope, visible]);

  const closeFallback = useCallback(() => setFallbackScope(null), []);
  const locate = useCallback((nodeId: number) => {
    if (!Number.isSafeInteger(nodeId) || nodeId <= 0) return;
    closeFallback();
    locateNodeInDirectoryTree({ libraryId, nodeId });
  }, [closeFallback, libraryId]);
  const openSearch = useCallback(() => {
    if (!visible || sessionRef.current) return;
    if (!window.electronOverlay) {
      setFallbackScope(scope);
      return;
    }
    const reportFailure = (error: unknown) => {
      runtimeLogger.warn('打开资料库搜索失败:', error);
      Toast.error(translate('files.search.failed'));
    };
    try {
      const session = openOverlaySession('directory-search', { libraryId });
      sessionRef.current = session;
      void session.result.then(result => {
        if (sessionRef.current === session && result.type === 'locate') locate(result.nodeId);
      }).catch(error => {
        if (sessionRef.current === session) reportFailure(error);
      }).finally(() => {
        if (sessionRef.current === session) sessionRef.current = null;
      });
    } catch (error) {
      reportFailure(error);
    }
  }, [libraryId, locate, scope, translate, visible]);

  const searchFallback = visible && fallbackScope === scope
    ? createPortal(<DirectorySearchDialog libraryId={libraryId} onClose={closeFallback} onLocate={locate} />, document.body)
    : null;

  return { openSearch, searchFallback };
}
