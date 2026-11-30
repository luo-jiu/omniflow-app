import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@douyinfe/semi-ui';
import { queryLibraryTags, type LibraryTagPage, type NodeFileLabelBadgesEntry, type TagItem } from '@/features/tag-management/services/tag.api';
import { openOverlaySession, type OverlaySession } from '@/service/overlay/overlay.api';
import { auth } from '@/utils/auth';
import {
  FileLabelPickerDialog,
  type FileLabelChoice, type FileLabelPickerDraft, type FileLabelPickerResult, type FileLabelPickerView,
} from '../components/FileLabelPickerDialog';
import { applyFileLabelChanges, createFileLabel, readFileLabelMembership } from '../services/file-label-edits';
import { FILE_LABEL_PRESETS, readFileLabelPresets } from '../services/file-label-presets';

type OpenPickerInput = { nodeIds: readonly number[]; targetName?: string; startCreating?: boolean };
type ToggleQuickLabelInput = { nodeIds: readonly number[]; label: TagItem };
type Fallback = { key: number; view: FileLabelPickerView; resolve: (result: FileLabelPickerResult) => void };
type PickerOptions = {
  libraryId: number;
  scopeKey: string;
  onChanged?: (nodeIds: readonly number[]) => void;
  onCreated: (tag: TagItem) => void;
  onSelect?: (tag: TagItem) => void;
};

const EMPTY_DRAFT: FileLabelPickerDraft = { desired: {}, customName: '', customColor: FILE_LABEL_PRESETS[4].color, creating: false };
const PALETTE_PAGE_SIZE = 24;

function readPickerPage(libraryId: number, keyword: string, cursor?: string) {
  return queryLibraryTags({ libraryId, usage: 'file_label', keyword, cursor, limit: PALETTE_PAGE_SIZE });
}

function buildChoices(tags: readonly TagItem[], membership: readonly NodeFileLabelBadgesEntry[], count: number): FileLabelChoice[] {
  const totals = new Map<number, number>();
  membership.forEach(entry => entry.tags.forEach(tag => totals.set(tag.id, (totals.get(tag.id) ?? 0) + 1)));
  return tags.map(tag => {
    const selected = totals.get(tag.id) ?? 0;
    return {
      id: tag.id,
      name: tag.name,
      color: tag.color,
      presetKey: tag.presetKey,
      enabled: tag.enabled !== 0 && !tag.deleted,
      state: selected === 0 ? 'none' : selected === count ? 'all' : 'some',
    };
  });
}

function getError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function captureOperationScope(controller: AbortController) {
  const token = auth.getToken();
  const username = auth.getUsername();
  return () => !controller.signal.aborted && token === auth.getToken() && username === auth.getUsername();
}

export function useFileLabelPicker({ libraryId, scopeKey, onChanged, onCreated, onSelect }: PickerOptions) {
  const [fallback, setFallback] = useState<Fallback | null>(null);
  const active = useRef<AbortController | null>(null);
  const overlay = useRef<OverlaySession<'file-label-picker'> | null>(null);
  const fallbackRef = useRef<Fallback | null>(null);
  const nextFallbackKey = useRef(0);
  const callbacks = useRef({ onChanged, onCreated, onSelect });
  useLayoutEffect(() => { callbacks.current = { onChanged, onCreated, onSelect }; }, [onChanged, onCreated, onSelect]);

  useLayoutEffect(() => () => {
    active.current?.abort();
    active.current = null;
    void overlay.current?.cancel().catch(() => false);
    overlay.current = null;
    fallbackRef.current?.resolve({ type: 'cancel' });
    fallbackRef.current = null;
  }, [scopeKey, libraryId]);

  const present = useCallback(async (view: FileLabelPickerView): Promise<FileLabelPickerResult> => {
    if (window.electronOverlay) {
      const session = openOverlaySession('file-label-picker', view);
      overlay.current = session;
      try {
        return await session.result;
      } finally {
        if (overlay.current === session) overlay.current = null;
      }
    }
    return new Promise(resolve => {
      const entry: Fallback = {
        key: nextFallbackKey.current++,
        view,
        resolve(result) {
          if (fallbackRef.current === entry) {
            setFallback(null);
            fallbackRef.current = null;
          }
          resolve(result);
        },
      };
      fallbackRef.current = entry;
      setFallback(entry);
    });
  }, []);

  const openFileLabelPicker = useCallback(async ({ nodeIds: requestedIds, targetName, startCreating }: OpenPickerInput) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const isCurrent = captureOperationScope(controller);
    const nodeIds = [...new Set(requestedIds)];
    const createOnly = nodeIds.length === 0 && startCreating === true;
    try {
      if (createOnly) {
        let draft = { ...EMPTY_DRAFT, creating: true };
        let error: string | undefined;
        while (isCurrent()) {
          const result = await present({
            createOnly, count: 0, presets: [], entries: [], keyword: '', pageIndex: 0, hasMore: false, draft, error,
          });
          if (!isCurrent() || result.type !== 'confirm') return;
          const { customName, customColor } = result.draft;
          draft = { ...draft, customName, customColor };
          try {
            const tag = await createFileLabel(libraryId, { name: customName.trim(), color: customColor });
            if (!isCurrent()) return;
            callbacks.current.onCreated(tag);
            Toast.success('标签已创建');
            return;
          } catch (cause) {
            error = getError(cause, '无法创建标签');
          }
        }
        return;
      }
      const [initialPresets, firstPage, initialMembership] = await Promise.all([
        readFileLabelPresets(libraryId),
        readPickerPage(libraryId, ''),
        readFileLabelMembership(libraryId, nodeIds, isCurrent),
      ]);
      let presets = initialPresets;
      let membership = initialMembership;
      const known = new Map<number, TagItem>();
      let keyword = '';
      let previousCursors: Array<string | undefined> = [undefined];
      let page: LibraryTagPage = firstPage;
      let draft = startCreating ? { ...EMPTY_DRAFT, creating: true } : EMPTY_DRAFT;
      let error: string | undefined;
      while (isCurrent()) {
        const tags = page.entries.filter(tag => !tag.presetKey);
        [...presets, ...tags].forEach(tag => known.set(tag.id, tag));
        const result = await present({
          targetName,
          count: nodeIds.length,
          presets: buildChoices(presets, membership, nodeIds.length),
          entries: buildChoices(tags, membership, nodeIds.length),
          keyword,
          pageIndex: previousCursors.length - 1,
          hasMore: page.hasMore,
          draft,
          error,
        });
        if (!isCurrent() || result.type === 'cancel') return;
        if (result.type === 'select') {
          const tag = known.get(result.id);
          if (nodeIds.length === 0 && tag) callbacks.current.onSelect?.(tag);
          return;
        }

        draft = result.draft;
        error = undefined;
        if (result.type === 'browse') {
          const nextKeyword = result.page === 'search' ? Array.from(result.keyword.trim()).slice(0, 64).join('') : keyword;
          const nextCursors = result.page === 'search' ? [undefined]
            : result.page === 'previous' ? previousCursors.slice(0, -1) : [...previousCursors, page.nextCursor];
          try {
            page = await readPickerPage(libraryId, nextKeyword, nextCursors[nextCursors.length - 1]);
            keyword = nextKeyword;
            previousCursors = nextCursors;
          } catch (cause) {
            error = getError(cause, '无法读取标签');
          }
          continue;
        }

        try {
          const desired = new Map<number, boolean>();
          const pending = { ...draft.desired };
          for (const [key, checked] of Object.entries(draft.desired)) {
            if (!isCurrent()) return;
            const id = Number(key);
            let tag = known.get(id);
            if (!tag || typeof checked !== 'boolean') continue;
            if (tag.id < 0) {
              if (!checked || !tag.presetKey || nodeIds.length === 0) continue;
              const materializedTag = await createFileLabel(libraryId, tag);
              if (!isCurrent()) return;
              callbacks.current.onCreated(materializedTag);
              tag = materializedTag;
              presets = presets.map(preset => preset.presetKey === materializedTag.presetKey ? materializedTag : preset);
              known.set(tag.id, tag);
              delete pending[id];
              pending[tag.id] = checked;
              draft = { ...draft, desired: pending };
            }
            desired.set(tag.id, checked);
          }
          if (draft.customName.trim() && isCurrent()) {
            const tag = await createFileLabel(libraryId, {
              name: draft.customName.trim(),
              color: draft.customColor,
            });
            if (!isCurrent()) return;
            callbacks.current.onCreated(tag);
            if (nodeIds.length === 0) {
              Toast.success('标签已创建');
              return;
            }
            known.set(tag.id, tag);
            pending[tag.id] = true;
            desired.set(tag.id, true);
            draft = { ...EMPTY_DRAFT, desired: pending };
          }
          if (desired.size === 0 || !isCurrent()) return;
          membership = await readFileLabelMembership(libraryId, nodeIds, isCurrent);
          const { updated, unresolved } = await applyFileLabelChanges(libraryId, nodeIds, desired, membership, isCurrent);
          if (!isCurrent()) return;
          if (updated.length || unresolved.length) callbacks.current.onChanged?.([...updated, ...unresolved]);
          if (unresolved.length === 0) {
            Toast.success('文件标签已保存');
            return;
          }
          error = `${updated.length ? `已保存 ${updated.length} 项，` : ''}${unresolved.length} 项未确认，请核对后重试`;
          membership = await readFileLabelMembership(libraryId, nodeIds, isCurrent);
          page = await readPickerPage(libraryId, keyword, previousCursors[previousCursors.length - 1]);
        } catch (cause) {
          error = getError(cause, '无法保存文件标签');
        }
      }
    } catch (cause) {
      if (isCurrent()) Toast.error(getError(cause, '无法打开文件标签'));
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [libraryId, present]);

  const toggleQuickFileLabel = useCallback(async ({ nodeIds: requestedIds, label: target }: ToggleQuickLabelInput) => {
    if (active.current || requestedIds.length === 0) return;
    if (target.libraryId !== libraryId || target.usage !== 'file_label'
      || (!target.presetKey && (!Number.isSafeInteger(target.id) || target.id <= 0))) return;
    const controller = new AbortController();
    active.current = controller;
    const isCurrent = captureOperationScope(controller);
    const nodeIds = [...new Set(requestedIds)];
    try {
      const presetKey = target.presetKey;
      const [presets, membership] = await Promise.all([
        presetKey ? readFileLabelPresets(libraryId) : [],
        readFileLabelMembership(libraryId, nodeIds, isCurrent),
      ]);
      let label = presetKey ? presets.find(label => label.presetKey === presetKey) : target;
      if (!isCurrent() || !label) return;
      const id = label.id;
      const taggedIds = new Set(membership.filter(entry => entry.tags.some(tag => tag.id === id)).map(entry => entry.nodeId));
      const add = nodeIds.some(nodeId => !taggedIds.has(nodeId));
      if (add && (label.enabled === 0 || label.deleted)) throw new Error(`「${label.name}」已停用`);
      if (label.id < 0) {
        label = await createFileLabel(libraryId, label);
        if (!isCurrent()) return;
        callbacks.current.onCreated(label);
      }

      const { updated, unresolved } = await applyFileLabelChanges(
        libraryId, nodeIds, new Map([[label.id, add]]), membership, isCurrent,
      );
      if (!isCurrent()) return;
      if (updated.length || unresolved.length) callbacks.current.onChanged?.([...updated, ...unresolved]);
      if (unresolved.length) Toast.warning(`${unresolved.length} 项的标签状态待确认`);
    } catch (error) {
      if (isCurrent()) Toast.error(getError(error, '无法更新文件标签'));
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [libraryId]);

  return {
    openFileLabelPicker,
    toggleQuickFileLabel,
    fileLabelPickerFallback: fallback && createPortal(<FileLabelPickerDialog
      key={fallback.key}
      props={fallback.view}
      onResolve={fallback.resolve}
      onCancel={() => fallback.resolve({ type: 'cancel' })}
    />, document.body),
  };
}
