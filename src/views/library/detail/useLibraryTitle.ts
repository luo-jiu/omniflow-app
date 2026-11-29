import { useEffect, useState } from 'react';
import { API_CONFIG } from '@/config/api';
import { fetchLibrary } from '@/features/file-explorer/services/file.api';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { runtimeLogger } from '@/utils/runtimeLogger';

export function useLibraryTitle(libraryId: number): string | undefined {
  const accountScope = useViewerAccountScope();
  const scopeKey = JSON.stringify([accountScope, API_CONFIG.BASE_URL, libraryId]);
  const [title, setTitle] = useState<{ scopeKey: string; name: string }>();

  useEffect(() => {
    if (!accountScope || !Number.isSafeInteger(libraryId) || libraryId <= 0) return;
    let current = true;
    void fetchLibrary(libraryId).then(library => {
      if (current) setTitle({ scopeKey, name: library.name });
    }).catch(error => {
      if (current) runtimeLogger.warn('资料库名称加载失败:', error);
    });
    return () => { current = false; };
  }, [accountScope, libraryId, scopeKey]);

  return title?.scopeKey === scopeKey ? title.name : undefined;
}
