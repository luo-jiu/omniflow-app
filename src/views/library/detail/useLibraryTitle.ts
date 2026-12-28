import { useEffect, useState } from 'react';
import { API_CONFIG } from '@/config/api';
import { fetchLibrary } from '@/features/file-explorer/services/file.api';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { runtimeLogger } from '@/utils/runtimeLogger';

export function useLibraryTitle(libraryId: number) {
  const accountScope = useViewerAccountScope();
  const scopeKey = JSON.stringify([accountScope, API_CONFIG.BASE_URL, libraryId]);
  const [title, setTitle] = useState<{ scopeKey: string; name?: string }>();

  const enabled = Boolean(accountScope && Number.isSafeInteger(libraryId) && libraryId > 0);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void Promise.resolve().then(async () => {
      if (!current) return;
      const library = await fetchLibrary(libraryId);
      if (current) setTitle({ scopeKey, name: library.name });
    }).catch(error => {
      if (!current) return;
      setTitle({ scopeKey });
      runtimeLogger.warn('资料库名称加载失败:', error);
    });
    return () => { current = false; };
  }, [enabled, libraryId, scopeKey]);

  const result = title?.scopeKey === scopeKey ? title : undefined;
  return { title: result?.name, loading: enabled && !result };
}
