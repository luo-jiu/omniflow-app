import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type MutableRefObject } from 'react';
import type { Node as RepositoryNode } from '../../../hooks/use-repository-tree/types';
import { useLibraryTreeDeletionSelection } from '../../../hooks/useLibraryTreeDeletionSelection';
import type { DirectoryTreeProps } from '../types';
import { findNodeById, findNodeByKey } from '../utils/tree-node';
import { getTreeSelectionPositions, resolveTreeSelection } from '../utils/tree-selection';

// Selection can outlive an expanded branch, so callbacks need the original
// nodes even when neither endpoint is in the current visible row list.
function selectionEndpoints(tree: RepositoryNode[], ids: number[]) {
  const firstId = ids[0];
  const primaryId = ids[ids.length - 1];
  if (firstId === primaryId) {
    const node: RepositoryNode | null = firstId ? findNodeById(tree, firstId) : null;
    return { firstNode: node, primaryNode: node };
  }

  let firstNode: RepositoryNode | null = null;
  let primaryNode: RepositoryNode | null = null;
  function visit(nodes: RepositoryNode[]) {
    for (const node of nodes) {
      const id = node.id;
      if (!firstNode && id === firstId) firstNode = node;
      if (!primaryNode && id === primaryId) primaryNode = node;
      if (firstNode && primaryNode) return;
      if (node.children?.length) visit(node.children);
      if (firstNode && primaryNode) return;
    }
  }
  visit(tree);
  return { firstNode, primaryNode };
}

type SelectionProps = Pick<DirectoryTreeProps, 'libraryId' | 'onSelectionChange'> & { treeData: RepositoryNode[] };

export function useDirectorySelection(
  { treeData, libraryId, onSelectionChange }: SelectionProps,
  viewerAccountScope: string | null,
  treeDataRef: Readonly<MutableRefObject<RepositoryNode[]>>,
  { visibleNodesLinear, visibleNodesByKey }: {
    visibleNodesLinear: RepositoryNode[];
    visibleNodesByKey: ReadonlyMap<string, RepositoryNode>;
  },
  cancelLocate: () => void,
) {
  const [selectedNodeIds, setSelectedNodeIds] = useState<number[]>([]);
  const [selectionAnchorKey, setSelectionAnchorKey] = useState<string | null>(null);
  const selectedNodeIdsRef = useRef<number[]>([]);
  const selectionAnchorKeyRef = useRef<string | null>(null);

  useEffect(() => {
    selectedNodeIdsRef.current = selectedNodeIds;
  }, [selectedNodeIds]);

  useEffect(() => {
    selectionAnchorKeyRef.current = selectionAnchorKey;
  }, [selectionAnchorKey]);

  const commitSelection = useCallback((nextIds: number[], nextAnchor: string | null) => {
    selectedNodeIdsRef.current = nextIds;
    selectionAnchorKeyRef.current = nextAnchor;
    setSelectedNodeIds(nextIds);
    setSelectionAnchorKey(nextAnchor);
  }, []);

  const onSelectionChangeRef = useRef(onSelectionChange);
  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
  }, [onSelectionChange]);

  useEffect(() => {
    const handler = onSelectionChangeRef.current;
    if (!handler) return;
    handler({ ...selectionEndpoints(treeDataRef.current, selectedNodeIds), selectedNodeIds });
  }, [selectedNodeIds, treeData, treeDataRef]);
  useLibraryTreeDeletionSelection(viewerAccountScope, libraryId, setSelectedNodeIds, setSelectionAnchorKey);

  function removeDeletedSelection(deletedNodeIds: ReadonlySet<number>) {
    setSelectedNodeIds((prev) => {
      const next = prev.filter(id => !deletedNodeIds.has(id));
      selectedNodeIdsRef.current = next;
      return next;
    });
    const anchorKey = selectionAnchorKeyRef.current;
    const anchorNode = anchorKey
      ? findNodeByKey(treeDataRef.current || [], anchorKey)
      : null;
    if (anchorNode && deletedNodeIds.has(Number(anchorNode.id))) {
      selectionAnchorKeyRef.current = null;
      setSelectionAnchorKey(null);
    }
  }

  const selectionPositions = useMemo(
    () => getTreeSelectionPositions(visibleNodesLinear, selectedNodeIds),
    [visibleNodesLinear, selectedNodeIds],
  );

  const selectedDirectoryKeys = useMemo(() => {
    if (!selectedNodeIds.length) return undefined;
    // Row positions already follow display order. Keep repeated entries if a
    // stale tree contains duplicate keys while a refresh is settling.
    if (visibleNodesByKey.size !== visibleNodesLinear.length) {
      const selected = new Set(selectedNodeIds);
      return visibleNodesLinear.filter(node => node.type === 'dir' && selected.has(node.id)).map(node => String(node.key));
    }
    const keys: string[] = [];
    for (const key of selectionPositions.keys()) {
      if (visibleNodesByKey.get(key)?.type === 'dir') keys.push(String(key));
    }
    return keys;
  }, [selectedNodeIds, selectionPositions, visibleNodesByKey, visibleNodesLinear]);

  /**
   * Semi Tree exposes modifier keys only on the native row event. Delegate
   * selection from the tree wrapper so row icons and blank row space behave
   * like the label. Semi's expand switcher stops propagation, so expanding a
   * directory does not unexpectedly change the selection.
   */
  const handleTreeSelectionClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('[data-directory-tree-section]')) {
      event.stopPropagation();
      return;
    }
    if (target.closest('.semi-tree-option-expand-icon, .semi-tree-option-spin-icon, .semi-tree-option-empty-icon')) {
      return;
    }

    const option = target.closest<HTMLElement>('.semi-tree-option');
    const nodeKey = String(option?.dataset.key || '').trim();
    if (!nodeKey) {
      if (selectedNodeIdsRef.current.length > 0) {
        cancelLocate();
        commitSelection([], null);
      }
      return;
    }

    if (treeDataRef.current !== treeData && !findNodeByKey(treeDataRef.current, nodeKey)) return;
    const resolved = resolveTreeSelection({
      visibleNodes: visibleNodesLinear,
      targetKey: nodeKey,
      anchorKey: selectionAnchorKeyRef.current,
      selectedNodeIds: selectedNodeIdsRef.current,
      withRange: event.shiftKey,
      withToggle: event.metaKey || event.ctrlKey,
    });
    if (!resolved) return;
    cancelLocate();
    commitSelection(resolved.selectedNodeIds, resolved.anchorKey);
  };

  return {
    selectedNodeIds, selectedNodeIdsRef, commitSelection, removeDeletedSelection,
    selectionPositions, selectedDirectoryKeys, handleTreeSelectionClick,
  };
}
