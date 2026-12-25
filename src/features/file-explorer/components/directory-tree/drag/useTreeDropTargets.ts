import { useCallback, useEffect, useRef, useState, type DragEvent, type RefObject } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { hasExternalUploadData } from '@/features/file-explorer/services/external-browser-resource-upload.api';
import type { Translate } from '@/shared/i18n';
import { type ExternalUploadResolution, resolveExternalUpload, resolveVisibleTreeNodeAtPoint } from '../utils/external-upload';
import { removeStaleTreeDragPreviews } from './tree-drag-preview';
import type { DragExpansion, TreeDragSession } from './tree-drag-session';

interface DropTargets {
  wrapperRef: RefObject<HTMLDivElement>;
  visibleNodesByKey: ReadonlyMap<string, RepositoryNode>;
  expandedKeys: string[];
  ensureLazyLoadThenExpand: (node: RepositoryNode) => void;
  handleExternalDropOnFolder: (node: RepositoryNode, event: DragEvent) => void;
  t: Translate;
}

const isExternalFileDrag = (e: DragEvent) => hasExternalUploadData(e.dataTransfer);

function shouldShowExternalUploadHover(node: RepositoryNode | null, resolution: ExternalUploadResolution) {
  return Boolean(node && resolution.targetNode && resolution.targetKey
    && String(node.type) === 'dir' && String(node.key || '') === resolution.targetKey);
}

export function useTreeDropTargets(session: TreeDragSession, expansion: DragExpansion, targets: DropTargets) {
  const { treeDataRef, internal } = session;
  const { expandedKeysRef, applyTemporaryExpandedKeys } = expansion;
  const { wrapperRef, visibleNodesByKey, expandedKeys, ensureLazyLoadThenExpand, handleExternalDropOnFolder, t } = targets;
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const expandTimerRef = useRef<number | null>(null);
  const externalSnapshot = useRef<string[] | null>(null);

  const cancelExpansion = useCallback(() => {
    if (expandTimerRef.current) {
      window.clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
  }, []);

  const restoreExternalDragExpandedKeys = useCallback(() => {
    if (externalSnapshot.current !== null) applyTemporaryExpandedKeys(externalSnapshot.current);
    cancelExpansion();
    externalSnapshot.current = null;
  }, [applyTemporaryExpandedKeys, cancelExpansion]);

  function clearExternalUploadHover(targetKey?: string | null) {
    setDragOverKey(prev => targetKey === undefined || prev === targetKey ? null : prev);
    cancelExpansion();
  }

  function applyExternalUploadHover(resolution: ExternalUploadResolution) {
    setDragOverKey(resolution.targetKey);
    externalSnapshot.current ??= [...expandedKeysRef.current];
  }

  function retainDragDirectories(retain: (key: string) => boolean, all: boolean) {
    internal.current.expanded = internal.current.expanded.filter(retain);
    if (all) externalSnapshot.current = null;
    else if (externalSnapshot.current) externalSnapshot.current = externalSnapshot.current.filter(retain);
    clearExternalUploadHover();
  }

  function handleExternalUploadDrop(e: DragEvent, resolution: ExternalUploadResolution) {
    if (resolution.blockedReason) {
      e.preventDefault();
      e.stopPropagation();
      if (resolution.blockedReason === 'archive') Toast.warning(t('files.feedback.archiveDragUpload'));
      restoreExternalDragExpandedKeys();
      return;
    }
    if (!resolution.targetNode) {
      clearExternalUploadHover();
      restoreExternalDragExpandedKeys();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    try {
      handleExternalDropOnFolder(resolution.targetNode, e);
    } finally {
      clearExternalUploadHover();
      restoreExternalDragExpandedKeys();
    }
  }

  // File siblings share the same parent lookup while Semi renders this tree.
  // A late label render or a pointer hit must still consult the current tree.
  const renderTree = treeDataRef.current;
  const fileTargets = new Map<number, ExternalUploadResolution>();
  function rowTarget(node: RepositoryNode, isFolder: boolean) {
    const tree = treeDataRef.current;
    if (isFolder || tree !== renderTree) return resolveExternalUpload(node, tree);
    const parentId = Number(node.parentId || 0);
    const cached = fileTargets.get(parentId);
    if (cached) return cached;
    const target = resolveExternalUpload(node, tree);
    fileTargets.set(parentId, target);
    return target;
  }

  function rowDragHandlers(treeNode: RepositoryNode, isFolder: boolean, isArchiveFolder: boolean) {
    const externalUpload = rowTarget(treeNode, isFolder);

    // 拖拽悬停：外部文件和内部树节点都支持延时自动展开目录
    const onDragEnter = (e: DragEvent) => {
      const isExternalDrag = isExternalFileDrag(e);
      const isInternalTreeDrag = internal.current.ids.length > 0;
      if (!isExternalDrag && !isInternalTreeDrag) return;
      if (isExternalDrag && externalUpload.blockedReason) {
        return;
      }
      if (!isFolder && !externalUpload.targetNode) return;

      if (isExternalDrag) {
        e.preventDefault();
        e.stopPropagation();
        if (shouldShowExternalUploadHover(treeNode, externalUpload)) {
          applyExternalUploadHover(externalUpload);
        } else {
          clearExternalUploadHover();
        }
      }

      if (!isFolder || isArchiveFolder) {
        return;
      }

      if (!expandedKeys.includes(treeNode.key)) {
        cancelExpansion();
        expandTimerRef.current = window.setTimeout(() => {
          ensureLazyLoadThenExpand(treeNode);
        }, 500);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (isExternalFileDrag(e)) {
        if (externalUpload.blockedReason) return;
        if (!isFolder && !externalUpload.targetNode) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    };
    const onDragLeave = (e: DragEvent) => {
      const isExternalDrag = isExternalFileDrag(e);
      const isInternalTreeDrag = internal.current.ids.length > 0;
      if (!isExternalDrag && !isInternalTreeDrag) return;
      if (isExternalDrag && externalUpload.blockedReason) return;
      if (!isFolder && !externalUpload.targetNode) return;
      if (isExternalDrag) {
        e.stopPropagation();
        return;
      }
      clearExternalUploadHover(externalUpload.targetKey);
    };
    const onDrop = (e: DragEvent) => {
      const isExternalDrag = isExternalFileDrag(e);
      const isInternalTreeDrag = internal.current.ids.length > 0;
      if (!isExternalDrag && !isInternalTreeDrag) return;
      clearExternalUploadHover(externalUpload.targetKey);
      if (!isExternalDrag) return;
      handleExternalUploadDrop(e, externalUpload);
    };
    return { onDragEnter, onDragOver, onDragLeave, onDrop };
  }

  useEffect(() => {
    removeStaleTreeDragPreviews();
    return () => {
      removeStaleTreeDragPreviews();
    };
  }, []);

  useEffect(() => {
    const endExternalDragSession = () => {
      restoreExternalDragExpandedKeys();
    };

    window.addEventListener('drop', endExternalDragSession);
    window.addEventListener('dragend', endExternalDragSession);

    return () => {
      window.removeEventListener('drop', endExternalDragSession);
      window.removeEventListener('dragend', endExternalDragSession);
    };
  }, [restoreExternalDragExpandedKeys]);

  const resolveExternalUploadAtPointer = (clientX: number, clientY: number) => {
    const container = wrapperRef.current?.parentElement ?? null;
    const hoveredNode = resolveVisibleTreeNodeAtPoint(clientX, clientY, container, visibleNodesByKey);
    const resolution = resolveExternalUpload(hoveredNode, treeDataRef.current || []);
    return { hoveredNode, resolution };
  };

  const handleTreeContainerExternalDragOverCapture = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) {
      return;
    }
    e.preventDefault();
    const { hoveredNode, resolution } = resolveExternalUploadAtPointer(e.clientX, e.clientY);
    if (resolution.targetNode && !resolution.blockedReason) {
      e.dataTransfer.dropEffect = 'copy';
    } else {
      e.dataTransfer.dropEffect = 'none';
    }

    if (shouldShowExternalUploadHover(hoveredNode, resolution)) {
      applyExternalUploadHover(resolution);
    } else {
      clearExternalUploadHover();
    }
  };

  const handleTreeContainerExternalDropCapture = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const { resolution } = resolveExternalUploadAtPointer(e.clientX, e.clientY);
    handleExternalUploadDrop(e, resolution);
  };

  const handleTreeContainerExternalDragLeaveCapture = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) {
      return;
    }
    const wrapper = wrapperRef.current;
    const nextTarget = e.relatedTarget as Node | null;
    if (wrapper && nextTarget && wrapper.contains(nextTarget)) {
      return;
    }
    clearExternalUploadHover();
  };

  return {
    dragOverKey, rowDragHandlers, retainDragDirectories,
    handleTreeContainerExternalDragOverCapture, handleTreeContainerExternalDropCapture,
    handleTreeContainerExternalDragLeaveCapture,
  };
}
