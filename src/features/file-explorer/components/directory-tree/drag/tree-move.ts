import { Toast } from '@douyinfe/semi-ui';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { moveNodesBatch } from '@/features/file-explorer/services/file.api';
import { hasExternalUploadData } from '@/features/file-explorer/services/external-browser-resource-upload.api';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { Translate } from '@/shared/i18n';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { resolveNodeBaseName } from '../utils/tree-node';
import { moveSelection } from './move-selection';
import { removeStaleTreeDragPreviews } from './tree-drag-preview';
import { dragEvent, type DragExpansion, type TreeDragInfo, type TreeDragSession } from './tree-drag-session';

interface MoveSelection {
  visibleNodesLinear: readonly RepositoryNode[];
  selectedNodeIds: number[];
  commitSelection: (ids: number[], anchor: string | null) => void;
}

interface MoveTarget {
  treeData: RepositoryNode[];
  rootParentId: number | null;
  resolveRootParentId: () => number | null;
  refresh?: (ids: number[]) => Promise<boolean>;
  t: Translate;
}

function resolveMove(
  info: TreeDragInfo, session: TreeDragSession, selection: MoveSelection, target: MoveTarget,
) {
  const { t, rootParentId } = target;
  const dragNode = info?.dragNode;
  const dropNode = info?.node;
  if (!dragNode || !dropNode) {
    Toast.error(t('files.feedback.dragDataInvalid'));
    return;
  }
  const dropId = Number(dropNode.id);
  if (!Number.isFinite(dropId)) {
    Toast.error(t('files.feedback.dragNodeInvalid'));
    return;
  }

  const parentId = Number(dropNode.parentId);
  const gapParent = Number.isFinite(parentId) && parentId > 0 ? parentId : (rootParentId ?? 0);
  const dragId = Number(dragNode.id);
  const dragIds = session.internal.current.ids;
  const ids = dragIds.length ? dragIds : (Number.isFinite(dragId) && dragId > 0 ? [dragId] : selection.selectedNodeIds);
  const moving = moveSelection(session.treeDataRef.current, selection.visibleNodesLinear, ids, info.dropToGap ? gapParent : undefined);
  if (!moving.nodes.length) {
    Toast.warning(t('files.feedback.chooseMove'));
    return;
  }

  let newParentId = dropId;
  let beforeNodeId: number | null = null;
  if (info.dropToGap) {
    const position = Number(info.dropPosition ?? 0);
    const index = Number(String(dropNode.pos || '').split('-').pop() || 0);
    const relative = Number.isFinite(index) ? position - index : position;
    newParentId = gapParent;
    beforeNodeId = moving.gapBefore(target.treeData, rootParentId, dropId, relative < 0);
  } else if (dropNode.isLeaf === true) {
    Toast.warning(t('files.feedback.dropOnFolder'));
    return;
  }
  if (!Number.isFinite(newParentId) || newParentId <= 0) {
    const root = target.resolveRootParentId();
    if (root === null) return;
    newParentId = root;
  }
  if (moving.containsDestination(newParentId)) {
    Toast.warning(t('files.feedback.cannotMoveToDescendant'));
    return;
  }
  const items = moving.nodes.map(node => ({ nodeId: Number(node.id), name: resolveNodeBaseName(node) }))
    .filter(item => Number.isFinite(item.nodeId) && item.nodeId > 0);
  if (!items.length) {
    Toast.error(t('files.feedback.moveNameInvalid'));
    return;
  }
  return { items, newParentId, beforeNodeId, libraryId: session.libraryId };
}

export function createTreeMoveHandlers(
  session: TreeDragSession, expansion: DragExpansion, selection: MoveSelection, target: MoveTarget,
) {
  const { internal } = session;
  const { selectedNodeIds } = selection;
  const { t } = target;

  function finish(restore: boolean) {
    const state = internal.current;
    state.pending = false;
    if (restore && state.expanded.length) expansion.applyTemporaryExpandedKeys(state.expanded);
    state.expanded = [];
    state.ids = [];
  }

  function onTreeDragStart(info: TreeDragInfo) {
    runtimeLogger.debug('开始拖拽', info);
    const state = internal.current;
    state.pending = false;
    const node = info?.node || info?.dragNode;
    const id = Number(node?.id);
    if (!Number.isFinite(id) || id <= 0) {
      finish(false);
      return;
    }
    const selected = selectedNodeIds.includes(id);
    const ids = selected ? [...selectedNodeIds] : [id];
    if (!selected) selection.commitSelection(ids, String(node?.key || ''));
    state.ids = ids;
    session.beginTransfer(info, node, ids);

    const { nodes } = moveSelection(session.treeDataRef.current, selection.visibleNodesLinear, ids);
    const snapshot = expansion.expandedKeysRef.current;
    const folders = new Set(nodes.filter(entry => String(entry.type) === 'dir' && entry.key).map(entry => String(entry.key)));
    const next = folders.size ? snapshot.filter(key => !folders.has(key)) : snapshot;
    state.expanded = next.length === snapshot.length ? [] : snapshot;
    if (state.expanded.length) expansion.applyTemporaryExpandedKeys(next);
  }

  function onTreeDragEnd(info: TreeDragInfo) {
    runtimeLogger.debug('拖拽结束', info);
    session.releaseTransfer();
    if (!internal.current.pending) finish(true);
    else internal.current.ids = [];
    removeStaleTreeDragPreviews();
  }

  async function move(info: TreeDragInfo) {
    runtimeLogger.debug('放下节点', info);
    const payload = resolveMove(info, session, selection, target);
    if (!payload) {
      finish(true);
      return;
    }
    try {
      const result = await moveNodesBatch(payload);
      if (target.refresh && result.affectedParentIds.length > 0) await target.refresh(result.affectedParentIds);
      const count = payload.items.length;
      Toast.success(t(count > 1 ? 'files.feedback.movedMany' : 'files.feedback.movedOne', { count }));
      finish(false);
    } catch (error) {
      runtimeLogger.error('移动节点失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.moveFailed')));
      finish(true);
    } finally {
      internal.current.pending = false;
    }
  }

  function onTreeDrop(info: TreeDragInfo) {
    const event = dragEvent(info);
    if (event && hasExternalUploadData(event.dataTransfer)) {
      removeStaleTreeDragPreviews();
      return;
    }
    internal.current.pending = true;
    removeStaleTreeDragPreviews();
    void move(info);
  }

  return { onTreeDragStart, onTreeDragEnd, onTreeDrop };
}
