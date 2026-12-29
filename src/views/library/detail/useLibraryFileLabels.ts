import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { arrayMove } from '@dnd-kit/sortable';
import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { removeFileLabelFromNodes } from '@/features/file-labels/services/file-label-edits';
import { readFileLabelPresets, resolveFileLabelPresets } from '@/features/file-labels/services/file-label-presets';
import { getFileLabelOrderKey, QUICK_FILE_LABEL_COUNT, type FileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import { deleteLibraryTag, queryLibraryTags, updateLibraryTag, type TagItem } from '@/features/tag-management/services/tag.api';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { useLiveI18n } from '@/shared/i18n/react';
import { findFileLabelPreset, formatFileLabelPresetName } from '@/shared/file-label-presets';
import { localizeApiError } from '@/service/request/localize-api-error';
import { ApiResponseError, resolveApiFailureKind } from '@/service/request/api-error';
import { getTranslator } from '@/shared/i18n';
import { runtimeLogger } from '@/utils/runtimeLogger';

type CatalogState = { scopeKey: string; tags: TagItem[]; pagesRead?: number; nextCursor?: string };
type LabelKey = FileLabelOrderKey;
type CatalogChanges = Map<LabelKey, TagItem | null>;
type CatalogRead = { changes: CatalogChanges; openedDuringReload?: Map<number, TagItem> };
const SIDEBAR_PAGE_SIZE = 24;
const MAX_QUERY_IDS = 100;
const EMPTY_ORDER: readonly LabelKey[] = [];

function readLabelOrder(storageKey: string): readonly LabelKey[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (Array.isArray(stored)) return [...new Set(stored.filter((key): key is LabelKey =>
      typeof key === 'number' ? Number.isSafeInteger(key) && key > 0 : Boolean(findFileLabelPreset(key))))];
  } catch { /* Local display preferences are optional. */ }
  return EMPTY_ORDER;
}

function readCustomLabels(libraryId: number, cursor?: string) {
  return queryLibraryTags({ libraryId, usage: 'file_label', limit: SIDEBAR_PAGE_SIZE, cursor });
}

async function readCustomLabelsById(libraryId: number, ids: number[], isCurrent: () => boolean) {
  const tags: TagItem[] = [];
  let invalid = false;
  async function readBatch(batch: number[]): Promise<void> {
    if (!isCurrent()) return;
    try {
      const page = await queryLibraryTags({ libraryId, usage: 'file_label', ids: batch, limit: batch.length });
      tags.push(...page.entries);
    } catch (error) {
      if (!(error instanceof ApiResponseError) || resolveApiFailureKind(error) !== 'invalid-file-label') throw error;
      // 仅隔离旧页签或本机排序中失效的 ID。保留同批有效标签，其他失败仍须整页报告。
      invalid = true;
      if (batch.length === 1) return;
      const middle = Math.floor(batch.length / 2);
      await readBatch(batch.slice(0, middle));
      await readBatch(batch.slice(middle));
    }
  }
  for (let start = 0; start < ids.length && isCurrent(); start += MAX_QUERY_IDS) {
    await readBatch(ids.slice(start, start + MAX_QUERY_IDS));
  }
  return { tags, invalid };
}

function isCustomFileLabel(tag: TagItem) {
  return tag.usage === 'file_label' && !tag.presetKey && !tag.deleted && !tag.legacy;
}

function mergeCatalog(tags: readonly TagItem[], changes: CatalogChanges) {
  const merged = new Map(tags.map(tag => [tag.presetKey ?? tag.id, tag]));
  for (const [key, tag] of changes) {
    if (tag) merged.set(key, tag);
    else merged.delete(key);
  }
  return [...merged.values()];
}

export function useLibraryFileLabels(libraryId: number, openLabelKeys: readonly LabelKey[] = EMPTY_ORDER) {
  const { locale, translate } = useLiveI18n();
  const accountScope = useViewerAccountScope();
  const backendScope = API_CONFIG.BASE_URL;
  const scopeKey = JSON.stringify([accountScope, backendScope, libraryId]);
  const orderStorageKey = `omniflow:file-label-order:v1:${scopeKey}`;
  const savedOrder = useMemo(() => accountScope ? readLabelOrder(orderStorageKey) : EMPTY_ORDER, [accountScope, orderStorageKey]);
  const [orderChange, setOrderChange] = useState<{ scopeKey: string; keys: readonly LabelKey[] }>();
  useEffect(() => {
    if (!accountScope || typeof window === 'undefined') return;
    const applyPeerOrder = (event: StorageEvent) => {
      if (event.key === orderStorageKey || event.key === null) setOrderChange({ scopeKey, keys: readLabelOrder(orderStorageKey) });
    };
    window.addEventListener('storage', applyPeerOrder);
    return () => window.removeEventListener('storage', applyPeerOrder);
  }, [accountScope, orderStorageKey, scopeKey]);
  const order = orderChange?.scopeKey === scopeKey ? orderChange.keys : savedOrder;
  const [catalog, setCatalog] = useState<CatalogState>();
  const [revision, refresh] = useReducer((current: number) => current + 1, 0);
  const liveScope = useRef<{ key: string }>();
  // Replay writes that finish while a catalog request is in flight over that request's snapshot.
  const serverRefresh = useRef<Promise<number[] | undefined>>();
  const warnedInvalidScope = useRef<string>();
  const pendingRead = useRef<CatalogRead | null>(null);

  useLayoutEffect(() => {
    liveScope.current = { key: scopeKey };
    return () => {
      liveScope.current = undefined;
      serverRefresh.current = undefined;
      pendingRead.current = null;
    };
  }, [scopeKey]);

  const readContext = useRef({ order, openLabelKeys, catalog });
  useLayoutEffect(() => { readContext.current = { order, openLabelKeys, catalog }; }, [order, openLabelKeys, catalog]);

  const reloadCatalog = useCallback(async (restorePages = false) => {
    if (!accountScope || liveScope.current?.key !== scopeKey) return;
    const context = readContext.current;
    const pagesWanted = restorePages && context.catalog?.scopeKey === scopeKey ? context.catalog.pagesRead ?? 1 : 1;
    const openIds = context.openLabelKeys.filter((key): key is number => typeof key === 'number');
    const promoted = context.order.filter((key): key is number => typeof key === 'number').slice(0, SIDEBAR_PAGE_SIZE);
    const lookupIds = new Set([...openIds, ...promoted]);
    const read = { changes: new Map<LabelKey, TagItem | null>(), openedDuringReload: new Map<number, TagItem>() };
    pendingRead.current = read;
    const isCurrent = () => pendingRead.current === read;
    try {
      const [presets, first, saved] = await Promise.all([
        readFileLabelPresets(libraryId),
        readCustomLabels(libraryId),
        readCustomLabelsById(libraryId, [...lookupIds], isCurrent),
      ]);
      let page = first;
      const custom = [...page.entries];
      let pagesRead = 1;
      while (pagesRead < pagesWanted && page.hasMore && page.nextCursor && isCurrent()) {
        const cursor = page.nextCursor;
        page = await readCustomLabels(libraryId, cursor);
        if (page.hasMore && page.nextCursor === cursor) throw new Error('标签列表分页没有前进');
        custom.push(...page.entries);
        pagesRead += 1;
      }
      if (!isCurrent()) return;
      // A picker can open an off-page tag after this reload captured the IDs to verify.
      const newOpens = [...read.openedDuringReload.values()].filter(tag => !lookupIds.has(tag.id));
      const tags = mergeCatalog([...newOpens, ...presets, ...custom.filter(isCustomFileLabel), ...saved.tags.filter(isCustomFileLabel)], read.changes);
      setCatalog({ scopeKey, tags, pagesRead, nextCursor: page.hasMore ? page.nextCursor : undefined });
      if (saved.invalid && warnedInvalidScope.current !== scopeKey) {
        Toast.warning(getTranslator(getCurrentAppLanguage())('tags.results.invalidFilter'));
      }
      warnedInvalidScope.current = saved.invalid ? scopeKey : undefined;
      const present = new Set(tags.filter(tag => tag.enabled !== 0).map(tag => tag.id));
      const stillOpen = new Set(readContext.current.openLabelKeys);
      return openIds.filter(id => stillOpen.has(id) && !present.has(id));
    } finally {
      if (isCurrent()) pendingRead.current = null;
    }
  }, [accountScope, libraryId, scopeKey]);

  useEffect(() => {
    void reloadCatalog().catch(error => runtimeLogger.warn('资料库文件标签加载失败:', error));
  }, [reloadCatalog]);

  const nextCursor = catalog?.scopeKey === scopeKey ? catalog.nextCursor : undefined;
  const loadMore = useCallback(async () => {
    if (!accountScope || liveScope.current?.key !== scopeKey || !nextCursor || pendingRead.current) return;
    const changes: CatalogChanges = new Map();
    const read = { changes };
    pendingRead.current = read;
    try {
      const page = await readCustomLabels(libraryId, nextCursor);
      if (pendingRead.current !== read) return;
      if (page.hasMore && page.nextCursor === nextCursor) throw new Error('标签列表分页没有前进');
      setCatalog(previous => {
        if (previous?.scopeKey !== scopeKey || previous.nextCursor !== nextCursor) return previous;
        const tags = mergeCatalog([...previous.tags, ...page.entries.filter(isCustomFileLabel)], changes);
        return { ...previous, tags, pagesRead: (previous.pagesRead ?? 1) + 1, nextCursor: page.hasMore ? page.nextCursor : undefined };
      });
    } catch (error) {
      if (pendingRead.current !== read) return;
      runtimeLogger.warn('资料库文件标签续页失败:', error);
      setCatalog(previous => {
        if (previous?.scopeKey !== scopeKey || previous.nextCursor !== nextCursor) return previous;
        return { ...previous, nextCursor: undefined };
      });
    } finally {
      if (pendingRead.current === read) pendingRead.current = null;
    }
  }, [accountScope, libraryId, nextCursor, scopeKey]);

  const { labels, disabledLabels } = useMemo(() => {
    const ranks = new Map(order.map((key, index) => [key, index]));
    const tags = catalog?.scopeKey === scopeKey ? [...catalog.tags] : resolveFileLabelPresets(libraryId);
    const displayed = tags.map(tag => tag.id < 0 && tag.presetKey
      ? { ...tag, name: formatFileLabelPresetName(tag.presetKey, locale) }
      : tag);
    displayed.sort((left, right) => (ranks.get(getFileLabelOrderKey(left)) ?? order.length) - (ranks.get(getFileLabelOrderKey(right)) ?? order.length)
      || Number(Boolean(right.presetKey)) - Number(Boolean(left.presetKey))
      || (left.presetKey ? 0 : left.id - right.id));
    // Only enabled rows can become quick actions, search tabs or drag targets.
    return {
      labels: displayed.filter(tag => tag.enabled !== 0),
      disabledLabels: displayed.filter(tag => tag.enabled === 0 && tag.id > 0 && !tag.deleted && !tag.legacy),
    };
  }, [catalog, scopeKey, libraryId, order, locale]);
  const quickLabels = useMemo(() => labels.slice(0, QUICK_FILE_LABEL_COUNT), [labels]);
  const reorderLabel = useCallback((source: LabelKey, target: LabelKey) => {
    if (!accountScope || source === target) return;
    const keys = [...new Set([...order, ...labels.map(getFileLabelOrderKey)])];
    const from = keys.indexOf(source);
    const to = keys.indexOf(target);
    if (from < 0 || to < 0) return;
    const next = arrayMove(keys, from, to);
    setOrderChange({ scopeKey, keys: next });
    try { localStorage.setItem(orderStorageKey, JSON.stringify(next)); } catch { /* Keep the current session order. */ }
  }, [accountScope, labels, order, orderStorageKey, scopeKey]);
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

  const refreshFromServer = useCallback(() => {
    const scope = liveScope.current;
    // A manual refresh in flight may predate the version just observed. Read again after it settles.
    const previous = serverRefresh.current;
    const pending = (async () => {
      if (previous) await previous.catch(() => undefined);
      if (scope?.key !== scopeKey || liveScope.current !== scope) return;
      const removedIds = await reloadCatalog(true);
      if (!scope || liveScope.current !== scope) return;
      onChanged([]);
      return removedIds;
    })().finally(() => {
      if (serverRefresh.current === pending) serverRefresh.current = undefined;
    });
    serverRefresh.current = pending;
    return pending;
  }, [onChanged, reloadCatalog, scopeKey]);

  const editCatalog = useCallback((key: LabelKey, tag: TagItem | null) => {
    pendingRead.current?.changes.set(key, tag);
    const changes: CatalogChanges = new Map([[key, tag]]);
    setCatalog(previous => {
      const current = previous?.scopeKey === scopeKey ? previous : { scopeKey, tags: resolveFileLabelPresets(libraryId) };
      return { ...current, tags: mergeCatalog(current.tags, changes) };
    });
  }, [libraryId, scopeKey]);

  const rememberLabel = useCallback((tag: TagItem) => {
    if (liveScope.current?.key !== scopeKey || !accountScope || tag.libraryId !== libraryId || tag.usage !== 'file_label' || tag.deleted) return;
    const key = getFileLabelOrderKey(tag);
    if (isCustomFileLabel(tag)) pendingRead.current?.openedDuringReload?.set(tag.id, tag);
    setCatalog(previous => {
      const current = previous?.scopeKey === scopeKey ? previous : { scopeKey, tags: resolveFileLabelPresets(libraryId) };
      const known = current.tags.find(item => getFileLabelOrderKey(item) === key);
      if (known && (known.id > 0 || tag.id <= 0)) return previous;
      return { ...current, tags: mergeCatalog(current.tags, new Map([[key, tag]])) };
    });
  }, [accountScope, libraryId, scopeKey]);

  const onCreated = useCallback((tag: TagItem) => {
    if (tag.usage !== 'file_label' || tag.deleted || tag.libraryId !== libraryId || liveScope.current?.key !== scopeKey) return;
    editCatalog(tag.presetKey ?? tag.id, tag);
    onChanged([]);
  }, [editCatalog, libraryId, onChanged, scopeKey]);

  const enableLabel = useCallback(async (tag: TagItem) => {
    const scope = liveScope.current;
    if (scope?.key !== scopeKey || !accountScope || tag.libraryId !== libraryId || tag.id <= 0
      || tag.usage !== 'file_label' || tag.enabled !== 0 || tag.deleted || tag.legacy) return;
    try {
      const updated = await updateLibraryTag(libraryId, tag.id, { enabled: 1 });
      if (liveScope.current !== scope) return;
      if (!updated || updated.id !== tag.id || updated.libraryId !== libraryId || updated.enabled !== 1
        || updated.usage !== 'file_label' || updated.deleted || updated.legacy
        || getFileLabelOrderKey(updated) !== getFileLabelOrderKey(tag)) {
        throw new Error('无法核对已启用的文件标签');
      }
      editCatalog(getFileLabelOrderKey(tag), updated);
      onChanged([]);
      Toast.success(translate('tags.sidebar.enabled', { name: updated.name }));
    } catch (error) {
      if (liveScope.current !== scope) return;
      Toast.error(localizeApiError(error, translate, translate('tags.sidebar.enableFailed', { name: tag.name })));
    }
  }, [accountScope, editCatalog, libraryId, onChanged, scopeKey, translate]);

  const renameLabel = useCallback(async (tag: TagItem, name: string, color = tag.color) => {
    const scope = liveScope.current;
    if (scope?.key !== scopeKey || !accountScope || tag.libraryId !== libraryId || !isCustomFileLabel(tag)) return;
    if (name === tag.name && color === tag.color) return;
    const updated = await updateLibraryTag(libraryId, tag.id, {
      ...(name !== tag.name ? { name } : {}),
      ...(color !== tag.color ? { color } : {}),
    });
    if (liveScope.current !== scope) return;
    if (!updated || updated.id !== tag.id || updated.libraryId !== libraryId || !isCustomFileLabel(updated)) {
      throw new Error('无法核对文件标签，请刷新后确认');
    }
    editCatalog(tag.id, updated);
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

  const removeLabel = useCallback(async (nodeIds: readonly number[], tagId: number) => {
    const scope = liveScope.current;
    if (scope?.key !== scopeKey || !accountScope || tagId <= 0 || !nodeIds.length) return [];
    const isCurrent = () => liveScope.current === scope;
    const { updated, unresolved } = await removeFileLabelFromNodes(libraryId, nodeIds, tagId, isCurrent);
    if (!isCurrent()) return [];
    publishChange([...updated, ...unresolved]);
    if (unresolved.length) {
      Toast.warning(getTranslator(getCurrentAppLanguage())('tags.filePicker.updateUnconfirmed', { count: unresolved.length }));
    }
    return updated;
  }, [accountScope, libraryId, publishChange, scopeKey]);

  return {
    accountScope, scopeKey, refreshFromServer,
    labels, disabledLabels, enableLabel, quickLabels, reorderLabel, rememberLabel, deleteLabel, onChanged, onCreated, removeLabel, renameLabel, revision,
    hasMore: Boolean(nextCursor), loadMore,
  };
}
