import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { API_CONFIG } from '@/config/api';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { readFileLabelPresets, resolveFileLabelPresets } from '@/features/file-labels/services/file-label-presets';
import { deleteLibraryTag, queryLibraryTags, updateLibraryTag, updateNodeTags, type FileLabelPresetKey, type TagItem } from '@/features/tag-management/services/tag.api';
import { runtimeLogger } from '@/utils/runtimeLogger';

type CatalogState = { scopeKey: string; tags: TagItem[]; nextCursor?: string };
type LabelKey = FileLabelPresetKey | number;
type CatalogChanges = Map<LabelKey, TagItem | null>;
const SIDEBAR_PAGE_SIZE = 24;

function readCustomLabels(libraryId: number, cursor?: string) {
  return queryLibraryTags({ libraryId, usage: 'file_label', enabled: true, limit: SIDEBAR_PAGE_SIZE, cursor });
}

function isCustomFileLabel(tag: TagItem) {
  return tag.usage === 'file_label' && !tag.presetKey && !tag.deleted;
}

function mergeCatalog(tags: readonly TagItem[], changes: CatalogChanges) {
  const merged = new Map(tags.map(tag => [tag.presetKey ?? tag.id, tag]));
  for (const [key, tag] of changes) {
    if (tag) merged.set(key, tag);
    else merged.delete(key);
  }
  return [...merged.values()];
}

export function useLibraryFileLabels(libraryId: number) {
  const accountScope = useViewerAccountScope();
  const backendScope = API_CONFIG.BASE_URL;
  const scopeKey = JSON.stringify([accountScope, backendScope, libraryId]);
  const [selection, setSelection] = useState<{ scopeKey: string; tag: TagItem }>();
  const [catalog, setCatalog] = useState<CatalogState>();
  const [revision, refresh] = useReducer((current: number) => current + 1, 0);
  const liveScope = useRef<{ key: string }>();
  // Replay writes that finish while a catalog request is in flight over that request's snapshot.
  const pendingRead = useRef<CatalogChanges | null>(null);

  useLayoutEffect(() => {
    liveScope.current = { key: scopeKey };
    return () => {
      liveScope.current = undefined;
      pendingRead.current = null;
    };
  }, [scopeKey]);

  useEffect(() => {
    if (!accountScope) return;
    const changes: CatalogChanges = new Map();
    pendingRead.current = changes;
    void Promise.all([
      readFileLabelPresets(libraryId),
      readCustomLabels(libraryId),
    ]).then(([presets, page]) => {
      if (pendingRead.current !== changes) return;
      const tags = [
        ...presets.filter(tag => tag.enabled !== 0),
        ...page.entries.filter(isCustomFileLabel),
      ];
      setCatalog({ scopeKey, tags: mergeCatalog(tags, changes), nextCursor: page.hasMore ? page.nextCursor : undefined });
    }).catch(error => {
      if (pendingRead.current === changes) runtimeLogger.warn('资料库文件标签加载失败:', error);
    }).finally(() => {
      if (pendingRead.current === changes) pendingRead.current = null;
    });
    return () => {
      if (pendingRead.current === changes) pendingRead.current = null;
    };
  }, [accountScope, libraryId, scopeKey]);

  const nextCursor = catalog?.scopeKey === scopeKey ? catalog.nextCursor : undefined;
  const loadMore = useCallback(async () => {
    if (!accountScope || !nextCursor || pendingRead.current) return;
    const changes: CatalogChanges = new Map();
    pendingRead.current = changes;
    try {
      const page = await readCustomLabels(libraryId, nextCursor);
      if (pendingRead.current !== changes) return;
      if (page.hasMore && page.nextCursor === nextCursor) throw new Error('标签列表分页没有前进');
      setCatalog(previous => {
        if (previous?.scopeKey !== scopeKey || previous.nextCursor !== nextCursor) return previous;
        const tags = mergeCatalog([...previous.tags, ...page.entries.filter(isCustomFileLabel)], changes);
        return { ...previous, tags, nextCursor: page.hasMore ? page.nextCursor : undefined };
      });
    } catch (error) {
      if (pendingRead.current !== changes) return;
      runtimeLogger.warn('资料库文件标签续页失败:', error);
      setCatalog(previous => {
        if (previous?.scopeKey !== scopeKey || previous.nextCursor !== nextCursor) return previous;
        return { ...previous, nextCursor: undefined };
      });
    } finally {
      if (pendingRead.current === changes) pendingRead.current = null;
    }
  }, [accountScope, libraryId, nextCursor, scopeKey]);

  const catalogLabels = catalog?.scopeKey === scopeKey ? catalog.tags : resolveFileLabelPresets(libraryId);
  const chosen = selection?.scopeKey === scopeKey ? selection.tag : null;
  const currentLabel = chosen && catalogLabels.find(tag => chosen.presetKey ? tag.presetKey === chosen.presetKey : tag.id === chosen.id);
  const activeLabel = currentLabel || chosen;
  const labels = chosen && !chosen.presetKey && !currentLabel ? [...catalogLabels, chosen] : catalogLabels;
  const selectLabel = useCallback((tag: TagItem) => {
    if (tag.libraryId === libraryId) setSelection({ scopeKey, tag });
  }, [libraryId, scopeKey]);

  const clearLabel = useCallback((id: number) => {
    setSelection(previous => previous?.scopeKey === scopeKey && previous.tag.id === id ? undefined : previous);
  }, [scopeKey]);

  const publishChange = useCallback((nodeIds: readonly number[]) => {
    if (!accountScope) return;
    const event = { accountScope, backendScope, libraryId, affectedParentIds: [], fileLabelsChanged: true };
    if (nodeIds.length === 0) notifyLibraryNodesMutated(event);
    else for (const nodeId of nodeIds) notifyLibraryNodesMutated({ ...event, nodeId });
  }, [accountScope, backendScope, libraryId]);

  const onChanged = useCallback((nodeIds: readonly number[]) => {
    refresh();
    publishChange(nodeIds);
  }, [publishChange]);

  const editCatalog = useCallback((key: LabelKey, tag: TagItem | null) => {
    pendingRead.current?.set(key, tag);
    const changes: CatalogChanges = new Map([[key, tag]]);
    setCatalog(previous => {
      const current = previous?.scopeKey === scopeKey ? previous : { scopeKey, tags: resolveFileLabelPresets(libraryId) };
      return { ...current, tags: mergeCatalog(current.tags, changes) };
    });
  }, [libraryId, scopeKey]);

  const onCreated = useCallback((tag: TagItem) => {
    if (tag.libraryId !== libraryId) return;
    editCatalog(tag.presetKey ?? tag.id, tag);
    onChanged([]);
  }, [editCatalog, libraryId, onChanged]);

  const renameLabel = useCallback(async (tag: TagItem, name: string) => {
    const scope = liveScope.current;
    if (scope?.key !== scopeKey || !accountScope || tag.libraryId !== libraryId || !isCustomFileLabel(tag)) return;
    const updated = await updateLibraryTag(libraryId, tag.id, { name });
    if (liveScope.current !== scope) return;
    if (!updated || updated.id !== tag.id || updated.libraryId !== libraryId || !isCustomFileLabel(updated)) {
      throw new Error('无法核对标签名称，请刷新后确认');
    }
    editCatalog(tag.id, updated);
    setSelection(previous => previous?.scopeKey === scopeKey && previous.tag.id === tag.id ? { scopeKey, tag: updated } : previous);
    publishChange([]);
  }, [accountScope, editCatalog, libraryId, publishChange, scopeKey]);

  const deleteLabel = useCallback(async (tag: TagItem) => {
    const scope = liveScope.current;
    if (scope?.key !== scopeKey || !accountScope || tag.libraryId !== libraryId || !isCustomFileLabel(tag)) return false;
    await deleteLibraryTag(libraryId, tag.id);
    if (liveScope.current !== scope) return false;
    editCatalog(tag.id, null);
    publishChange([]);
    return true;
  }, [accountScope, editCatalog, libraryId, publishChange, scopeKey]);

  const removeLabel = useCallback(async (nodeId: number) => {
    if (!activeLabel || activeLabel.id <= 0) return;
    await updateNodeTags(nodeId, { libraryId, addTagIds: [], removeTagIds: [activeLabel.id] });
    publishChange([nodeId]);
  }, [activeLabel, libraryId, publishChange]);

  return {
    accountScope, scopeKey,
    activeLabel, labels, clearLabel, deleteLabel, onChanged, onCreated, removeLabel, renameLabel, revision, selectLabel,
    hasMore: Boolean(nextCursor), loadMore,
  };
}
