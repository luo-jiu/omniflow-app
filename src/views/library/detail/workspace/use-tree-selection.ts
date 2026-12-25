import React from 'react';
import { API_CONFIG } from '@/config/api';
import type { SelectedTreeNode } from '@/features/file-explorer';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { subscribeLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import type { AgentOwnerScope } from '@/shared/agent/agent.types';

interface TreeSelection {
  firstNode: SelectedTreeNode | null;
  primaryNode: SelectedTreeNode | null;
  selectedNodeIds: number[];
}

function emptySelection(): TreeSelection {
  return { firstNode: null, primaryNode: null, selectedNodeIds: [] };
}

function updateSelection(previous: TreeSelection, apply: (node: SelectedTreeNode) => SelectedTreeNode | null) {
  const firstNode = previous.firstNode && apply(previous.firstNode);
  const primaryNode = previous.primaryNode && apply(previous.primaryNode);
  return firstNode === previous.firstNode && primaryNode === previous.primaryNode
    ? previous : { ...previous, firstNode, primaryNode };
}

export function useTreeSelection(libraryId: number, owner: AgentOwnerScope | null) {
  const [treeSelection, setTreeSelection] = React.useState(emptySelection);
  const [treeRootNodeId, setTreeRootNodeId] = React.useState<number | null>(null);
  const clearTreeSelection = React.useCallback(() => setTreeSelection(emptySelection()), []);

  React.useEffect(() => subscribeLibraryFilesDeleted(event => {
    if (!matchesLibraryMutationScope(event, owner?.accountScope ?? null, API_CONFIG.BASE_URL, libraryId)) return;
    setTreeSelection(previous => updateSelection(previous, node => event.nodeIds.includes(node.id) ? null : node));
  }), [owner, libraryId]);

  React.useEffect(() => subscribeLibraryNodesMutated(event => {
    if (event.fileLabelsChanged || !matchesLibraryMutationScope(event, owner?.accountScope ?? null, API_CONFIG.BASE_URL, libraryId)) return;
    setTreeSelection(previous => updateSelection(previous, node => node.id === event.nodeId ? {
      ...node,
      name: event.name ?? node.name,
      ext: event.ext ?? node.ext,
      parentId: event.parentId ?? node.parentId,
    } : node));
  }), [owner, libraryId]);

  return { treeSelection, setTreeSelection, clearTreeSelection, treeRootNodeId, setTreeRootNodeId };
}
