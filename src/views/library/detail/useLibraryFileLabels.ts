import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { API_CONFIG } from '@/config/api';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { readFileLabelPresets, resolveFileLabelPresets } from '@/features/file-labels/services/file-label-presets';
import { queryLibraryTags, updateNodeTags, type TagItem } from '@/features/tag-management/services/tag.api';
import { runtimeLogger } from '@/utils/runtimeLogger';

type CatalogState = { scopeKey: string; revision: number; tags: TagItem[]; nextCursor?: string };
const SIDEBAR_PAGE_SIZE = 24;

function readCustomLabels(libraryId: number, cursor?: string) {
  return queryLibraryTags({ libraryId, usage: 'file_label', enabled: true, limit: SIDEBAR_PAGE_SIZE, cursor });
}

export function useLibraryFileLabels(libraryId: number) {
  const accountScope = useViewerAccountScope();
  const scopeKey = JSON.stringify([accountScope, API_CONFIG.BASE_URL, libraryId]);
  const [selection, setSelection] = useState<{ scopeKey: string; tag: TagItem }>();
  const [catalog, setCatalog] = useState<CatalogState>();
  const [revision, refresh] = useReducer((current: number) => current + 1, 0);
  const pageRequest = useRef<symbol | null>(null);

  useEffect(() => {
    if (!accountScope) return;
    let current = true;
    void Promise.all([
      readFileLabelPresets(libraryId),
      readCustomLabels(libraryId),
    ]).then(([presets, page]) => {
      if (!current) return;
      const tags = [
        ...presets.filter(tag => tag.enabled !== 0),
        ...page.entries.filter(tag => tag.usage === 'file_label' && !tag.presetKey),
      ];
      setCatalog({ scopeKey, revision, tags, nextCursor: page.hasMore ? page.nextCursor : undefined });
    }).catch(error => {
      if (current) runtimeLogger.warn('资料库文件标签加载失败:', error);
    });
    return () => {
      current = false;
      pageRequest.current = null;
    };
  }, [accountScope, libraryId, revision, scopeKey]);

  const nextCursor = catalog?.scopeKey === scopeKey && catalog.revision === revision ? catalog.nextCursor : undefined;
  const loadMore = useCallback(async () => {
    if (!accountScope || !nextCursor || pageRequest.current) return;
    const request = Symbol();
    pageRequest.current = request;
    try {
      const page = await readCustomLabels(libraryId, nextCursor);
      if (pageRequest.current !== request) return;
      if (page.hasMore && page.nextCursor === nextCursor) throw new Error('标签列表分页没有前进');
      setCatalog(previous => {
        if (previous?.scopeKey !== scopeKey || previous.revision !== revision || previous.nextCursor !== nextCursor) return previous;
        const tags = new Map(previous.tags.map(tag => [tag.id, tag]));
        for (const tag of page.entries) {
          if (tag.usage === 'file_label' && !tag.presetKey) tags.set(tag.id, tag);
        }
        return { ...previous, tags: [...tags.values()], nextCursor: page.hasMore ? page.nextCursor : undefined };
      });
    } catch (error) {
      if (pageRequest.current !== request) return;
      runtimeLogger.warn('资料库文件标签续页失败:', error);
      setCatalog(previous => {
        if (previous?.scopeKey !== scopeKey || previous.revision !== revision || previous.nextCursor !== nextCursor) return previous;
        return { ...previous, nextCursor: undefined };
      });
    } finally {
      if (pageRequest.current === request) pageRequest.current = null;
    }
  }, [accountScope, libraryId, nextCursor, revision, scopeKey]);

  const catalogLabels = catalog?.scopeKey === scopeKey ? catalog.tags : resolveFileLabelPresets(libraryId);
  const chosen = selection?.scopeKey === scopeKey ? selection.tag : null;
  const currentLabel = chosen && catalogLabels.find(tag => chosen.presetKey ? tag.presetKey === chosen.presetKey : tag.id === chosen.id);
  const activeLabel = currentLabel || chosen;
  const labels = chosen && !chosen.presetKey && !currentLabel ? [...catalogLabels, chosen] : catalogLabels;
  const selectLabel = useCallback((tag: TagItem) => {
    if (tag.libraryId === libraryId) setSelection({ scopeKey, tag });
  }, [libraryId, scopeKey]);

  const publishChange = useCallback((nodeIds: readonly number[]) => {
    if (!accountScope) return;
    const event = { accountScope, backendScope: API_CONFIG.BASE_URL, libraryId, affectedParentIds: [], fileLabelsChanged: true };
    if (nodeIds.length === 0) notifyLibraryNodesMutated(event);
    else for (const nodeId of nodeIds) notifyLibraryNodesMutated({ ...event, nodeId });
  }, [accountScope, libraryId]);

  const onChanged = useCallback((nodeIds: readonly number[]) => {
    refresh();
    publishChange(nodeIds);
  }, [publishChange]);

  const removeLabel = useCallback(async (nodeId: number) => {
    if (!activeLabel || activeLabel.id <= 0) return;
    await updateNodeTags(nodeId, { libraryId, addTagIds: [], removeTagIds: [activeLabel.id] });
    publishChange([nodeId]);
  }, [activeLabel, libraryId, publishChange]);

  return {
    accountScope, scopeKey,
    activeLabel, labels, onChanged, removeLabel, revision, selectLabel,
    hasMore: Boolean(nextCursor), loadMore,
  };
}
