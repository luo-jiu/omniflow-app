import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import {
  fetchNodeDetailById,
  getChildrenByNodeId,
  getFileLink,
  getLibraryRootNodeId,
} from '../services/file.api';
import { fileCache } from '@/utils/fileCache.ts';
import { buildFileFullName, buildTreeNodeLabel } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { getDirectoryBuiltInIcon, getFileNodeIconByParentBuiltInType } from '../utils/file-node-icon';
import type { AppendNodeBatchItem, AudioArchiveSubtitleMenuState, Node, NodeRespDTO } from './use-repository-tree/types';
import {
  collectNextTreeLevel,
  findNodeById,
  findNodeByKey,
  isFileNodeType,
  isHiddenNodeName,
  isImageFileNode,
  mapAudioArchiveChildrenForDisplay,
  mapChildrenToTreeNodes,
  mapToTreeNode,
  mergeNodesPreservingLoadedState,
  normalizeArchiveMode,
  removeTreeNodeByKey,
  replaceNodeChildren,
  resolveFileType,
} from './use-repository-tree/tree-utils';
import {
  clearRepositoryTreeSnapshotDirty,
  getRepositoryTreeSnapshot,
  invalidateRepositoryTreeSnapshot as invalidateRepositoryTreeSnapshotStore,
  isRepositoryTreeSnapshotDirty,
  markRepositoryTreeSnapshotDirty as markRepositoryTreeSnapshotDirtyStore,
  saveRepositoryTreeSnapshot,
  hasRepositoryTreeSnapshot,
} from './use-repository-tree/snapshot-store';
import { isDisposingLibraryWorkspace } from '@/features/workspace-resource-release';
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import { FileViewerContext, type FileViewerOpenOptions } from '@/contexts/file-viewer.context';
import { uniqueOpenComicChapter } from '@/features/archive-viewer/components/comic-archive-viewer/open-comic-tab';
import { loadSameNameVideoSubtitleSources } from '@/features/file-viewer/services/video-subtitle-sources';
import { resolveDirectoryPreview } from '../services/directory-preview';
import { resolvePendingTreeExpandDecision } from '../utils/tree-expand-behavior';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import { API_CONFIG } from '@/config/api';
import { normalizeAgentNodeConfigFields } from '@/shared/agent/agent-node-config';
import { consumeLibraryNodeMutationDirty, matchesLibraryMutationScope, notifyLibraryNodesMutated, subscribeLibraryNodesMutated } from '../services/node-mutation-events';

const PENDING_APPEND_RETRY_INTERVAL_MS = 420;
const PENDING_APPEND_MAX_RETRY = 40;
const PENDING_APPEND_MAX_AGE_MS = 2 * 60 * 1000;
const TREE_LEVEL_READ_CONCURRENCY = 4;
// Selection changes propagate to the workspace whenever the tree reference changes.
const EMPTY_TREE: Node[] = [];

interface PendingTreeExpand {
  repositoryId: string;
  nodeKey: string;
  isCurrent: () => boolean;
  resolve: () => void;
  animationFrameId: number | null;
  cancelled: boolean;
}

interface TreeLevelExpansion {
  candidateKeys: Set<string>;
  cancelFrame?: () => void;
}

interface ParentChildrenRead {
  parentId: number;
  appendedIds: Set<number>;
  isScopeCurrent: () => boolean;
  interests: Array<() => boolean>;
  promise: Promise<void>;
}

interface ParentChildrenReadOptions {
  joinInFlight?: boolean;
  isNeeded?: () => boolean;
  preserveCollapsed?: boolean;
}

function buildPendingTreeExpandKey(repositoryId: string, nodeKey: string): string {
  return `${repositoryId}:${nodeKey}`;
}

function missingChildren<T extends { id: number }>(current: readonly Node[], candidates: readonly T[]): T[] {
  const seen = new Set(current.map(child => child.id));
  return candidates.filter(child => {
    if (seen.has(child.id)) return false;
    seen.add(child.id);
    return true;
  });
}

export type { Node, NodeRespDTO, AppendNodeBatchItem } from './use-repository-tree/types';

export function invalidateRepositoryTreeSnapshot(libraryId: number) {
  invalidateRepositoryTreeSnapshotStore(libraryId);
}

export function markRepositoryTreeSnapshotDirty(libraryId: number) {
  markRepositoryTreeSnapshotDirtyStore(libraryId);
}

export function useRepositoryTree(
  libraryId: number,
  onFileOpen?: (
    fileUrl: string,
    fileName: string,
    fileType: FileViewerFileType,
    nodeId: number,
    options?: FileViewerOpenOptions,
  ) => void,
) {
  const accountScope = useViewerAccountScope();
  const refreshOwner = JSON.stringify([accountScope, API_CONFIG.BASE_URL, libraryId]);
  const refreshOwnerRef = useRef({ key: refreshOwner });
  if (refreshOwnerRef.current.key !== refreshOwner) refreshOwnerRef.current = { key: refreshOwner };
  const parentChildrenReadsRef = useRef(new Map<string, ParentChildrenRead>());
  const parentChildrenCommitSequence = useRef(0);
  const parentChildrenCommitsRef = useRef(new Map<number, () => void>());
  const [parentChildrenCommit, setParentChildrenCommit] = useState(0);
  const bootstrapRead = useRef<Promise<void>>();
  const localTreeWrite = useRef(0);
  const repositorySelectionSequence = useRef(0);
  if (consumeLibraryNodeMutationDirty(accountScope, API_CONFIG.BASE_URL, libraryId)) {
    markRepositoryTreeSnapshotDirtyStore(libraryId);
  }
  const cachedSnapshot = getRepositoryTreeSnapshot(libraryId);
  const defaultRepositoryId = String(libraryId);

  // const [repositories, setRepositories] = useState<{ id: string | number; name: string }[]>([]);
  const [selectedRepository, setSelectedRepository] = useState<string>(
    cachedSnapshot?.selectedRepository || defaultRepositoryId,
  );
  const [rootNodeId, setRootNodeId] = useState<number | null>(cachedSnapshot?.rootNodeId ?? null);
  const [expandedKeys, setExpandedKeys] = useState<string[]>(cachedSnapshot?.expandedKeys || []);
  const [expandingTreeLevel, setExpandingTreeLevel] = useState(false);
  const [treesCache, setTreesCache] = useState<Record<string, Node[]>>(cachedSnapshot?.treesCache || {});
  const [failedRootOwner, setFailedRootOwner] = useState<{ key: string }>();

  // ref 追踪状态
  const loadingNodes = useRef(new Map<string, Promise<void>>());
  const rootNodeIdRef = useRef<number | null>(cachedSnapshot?.rootNodeId ?? null);
  const expandedKeysRef = useRef<string[]>(cachedSnapshot?.expandedKeys || []);
  const treesCacheRef = useRef<Record<string, Node[]>>(cachedSnapshot?.treesCache || {});
  const selectedRepositoryRef = useRef(cachedSnapshot?.selectedRepository || defaultRepositoryId);
  const pendingTreeExpandsRef = useRef<Map<string, PendingTreeExpand>>(new Map());
  const treeExpansionEpoch = useRef(0);
  const treeCollapseRevision = useRef(0);
  const activeLevelExpansionRef = useRef<TreeLevelExpansion | null>(null);
  const disposedRef = useRef(false);
  const pendingAppendByRepositoryRef = useRef<Map<string, AppendNodeBatchItem[]>>(new Map());
  const pendingAppendRetryTimerRef = useRef<number | null>(null);
  const appendNodesByRepositoryRef = useRef<(repositoryId: string | number, items: AppendNodeBatchItem[]) => void>(() => { /* noop */ });
  const audioArchiveShownDirectoryIdsRef = useRef<Set<number>>(new Set());
  const audioArchiveShownAudioNodeIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    rootNodeIdRef.current = rootNodeId;
  }, [rootNodeId]);

  const settlePendingTreeExpand = useCallback((pendingKey: string) => {
    const pending = pendingTreeExpandsRef.current.get(pendingKey);
    if (!pending) {
      return;
    }
    if (pending.animationFrameId !== null) {
      window.cancelAnimationFrame(pending.animationFrameId);
    }
    pendingTreeExpandsRef.current.delete(pendingKey);
    pending.resolve();
  }, []);

  const cancelTreeLevelExpansion = useCallback(() => {
    const expansion = activeLevelExpansionRef.current;
    if (!expansion) return;
    activeLevelExpansionRef.current = null;
    expansion.cancelFrame?.();
    setExpandingTreeLevel(false);
  }, []);

  const cancelTreeExpansions = useCallback(() => {
    treeExpansionEpoch.current += 1;
    pendingTreeExpandsRef.current.forEach((_pending, key) => settlePendingTreeExpand(key));
    cancelTreeLevelExpansion();
  }, [cancelTreeLevelExpansion, settlePendingTreeExpand]);

  useLayoutEffect(() => {
    cancelTreeExpansions();
  }, [cancelTreeExpansions, refreshOwner]);

  useLayoutEffect(() => {
    selectedRepositoryRef.current = selectedRepository;
    treesCacheRef.current = treesCache;

    pendingTreeExpandsRef.current.forEach((pending, pendingKey) => {
      if (!pending.isCurrent()) {
        settlePendingTreeExpand(pendingKey);
        return;
      }
      const repositoryTree = treesCache[pending.repositoryId] || [];
      const node = findNodeByKey(repositoryTree, pending.nodeKey);
      const decision = resolvePendingTreeExpandDecision({
        pendingRepositoryId: pending.repositoryId,
        selectedRepositoryId: selectedRepositoryRef.current,
        nodeExists: node !== null,
        nodeType: node?.type,
        nodeLoaded: node?.loaded,
      });

      if (decision === 'cancel') {
        settlePendingTreeExpand(pendingKey);
        return;
      }
      if (decision === 'wait' || pending.animationFrameId !== null) {
        return;
      }

      pending.animationFrameId = window.requestAnimationFrame(() => {
        const activePending = pendingTreeExpandsRef.current.get(pendingKey);
        if (activePending !== pending) {
          return;
        }
        if (!pending.isCurrent()) {
          settlePendingTreeExpand(pendingKey);
          return;
        }
        pending.animationFrameId = null;

        const currentTree = treesCacheRef.current[pending.repositoryId] || [];
        const currentNode = findNodeByKey(currentTree, pending.nodeKey);
        const currentDecision = resolvePendingTreeExpandDecision({
          pendingRepositoryId: pending.repositoryId,
          selectedRepositoryId: selectedRepositoryRef.current,
          nodeExists: currentNode !== null,
          nodeType: currentNode?.type,
          nodeLoaded: currentNode?.loaded,
        });
        if (currentDecision === 'expand') {
          setExpandedKeys(current => {
            if (!pending.isCurrent()) return current;
            if (current.includes(pending.nodeKey)) {
              expandedKeysRef.current = current;
              return current;
            }
            const next = [...current, pending.nodeKey];
            expandedKeysRef.current = next;
            return next;
          });
        }
        settlePendingTreeExpand(pendingKey);
      });
    });

    parentChildrenCommitsRef.current.forEach((resolve, sequence) => {
      if (sequence <= parentChildrenCommit) {
        parentChildrenCommitsRef.current.delete(sequence);
        resolve();
      }
    });
  }, [parentChildrenCommit, refreshOwner, selectedRepository, settlePendingTreeExpand, treesCache]);

  // 同步 expandedKeys
  useEffect(() => {
    expandedKeysRef.current = expandedKeys;
  }, [expandedKeys]);

  const schedulePendingAppendRetry = useCallback(() => {
    if (pendingAppendRetryTimerRef.current !== null) {
      return;
    }
    pendingAppendRetryTimerRef.current = window.setTimeout(() => {
      pendingAppendRetryTimerRef.current = null;
      const pendingEntries = Array.from(pendingAppendByRepositoryRef.current.entries());
      pendingAppendByRepositoryRef.current.clear();
      pendingEntries.forEach(([repositoryId, items]) => {
        if (!items.length) return;
        appendNodesByRepositoryRef.current(repositoryId, items);
      });
    }, PENDING_APPEND_RETRY_INTERVAL_MS);
  }, []);

  const mergePendingAppendItems = useCallback((repositoryId: string, items: AppendNodeBatchItem[]) => {
    const now = Date.now();
    const existing = pendingAppendByRepositoryRef.current.get(repositoryId) || [];
    const merged = new Map<string, AppendNodeBatchItem>();

    [...existing, ...items].forEach((item) => {
      const retryCount = Number(item.retryCount ?? 0);
      const firstQueuedAt = Number(item.firstQueuedAt ?? now);
      if (retryCount > PENDING_APPEND_MAX_RETRY) {
        return;
      }
      if (now - firstQueuedAt > PENDING_APPEND_MAX_AGE_MS) {
        return;
      }
      const dedupeKey = `${item.parentNodeKey}:${item.newNodeDTO.id}`;
      const previous = merged.get(dedupeKey);
      if (!previous || (retryCount > Number(previous.retryCount ?? 0))) {
        merged.set(dedupeKey, {
          ...item,
          retryCount,
          firstQueuedAt,
        });
      }
    });

    if (merged.size > 0) {
      pendingAppendByRepositoryRef.current.set(repositoryId, Array.from(merged.values()));
      schedulePendingAppendRetry();
      return;
    }
    pendingAppendByRepositoryRef.current.delete(repositoryId);
  }, [schedulePendingAppendRetry]);

  const resolveLibraryRootNodeId = useCallback(async (repoLibraryId: number): Promise<number> => {
    const remoteRootNodeId = Number(await getLibraryRootNodeId(repoLibraryId));
    if (!Number.isFinite(remoteRootNodeId) || remoteRootNodeId <= 0) {
      throw new Error(`Invalid root node id for library ${repoLibraryId}: ${remoteRootNodeId}`);
    }
    return remoteRootNodeId;
  }, []);

  // 深度更新子节点
  const updateNodeChildren = useCallback((
    nodes: Node[],
    key: string,
    children: Node[],
    options?: { markLoaded?: boolean },
  ): Node[] => {
    const markLoaded = options?.markLoaded ?? true;
    return replaceNodeChildren(nodes, key, children, { markLoaded });
  }, []);

  // 点击展开与定位可以共用一次读取。显式刷新仍可替换旧读取。
  const refreshParentChildren = useCallback(async (
    repositoryId: string,
    parentId: number,
    options?: ParentChildrenReadOptions,
  ) => {
    const owner = refreshOwnerRef.current;
    const rootId = rootNodeIdRef.current;
    const selection = repositorySelectionSequence.current;
    const isScopeCurrent = () => !disposedRef.current && refreshOwnerRef.current === owner
      && repositorySelectionSequence.current === selection && selectedRepositoryRef.current === repositoryId
      && rootNodeIdRef.current === rootId;
    if (owner.key !== refreshOwner || !isScopeCurrent()) return;
    const key = JSON.stringify([owner.key, repositoryId, rootId, parentId]);
    const reads = parentChildrenReadsRef.current;
    const isNeeded = options?.isNeeded ?? (() => true);
    const waitForLatestRead = async (initial: ParentChildrenRead) => {
      let pending = initial;
      while (isScopeCurrent() && isNeeded()) {
        await pending.promise;
        const latest = reads.get(key);
        if (!latest || latest === pending || !latest.isScopeCurrent()) return;
        pending = latest;
      }
    };
    const existing = reads.get(key);
    if (options?.joinInFlight && existing?.isScopeCurrent()) {
      existing.interests.push(isNeeded);
      await waitForLatestRead(existing);
      return;
    }

    const read: ParentChildrenRead = {
      parentId, appendedIds: new Set(), interests: [isNeeded], isScopeCurrent, promise: Promise.resolve(),
    };
    reads.set(key, read);
    const isActive = () => isScopeCurrent() && reads.get(key) === read && read.interests.some(interest => interest());
    read.promise = (async () => {
      let children: NodeRespDTO[];
      try {
        children = await getChildrenByNodeId(parentId, Number(repositoryId)) as NodeRespDTO[];
      } catch (error) {
        if (isActive()) throw error;
        return;
      }
      if (!isActive()) return;
      await new Promise<void>(resolve => {
        const sequence = ++parentChildrenCommitSequence.current;
        parentChildrenCommitsRef.current.set(sequence, resolve);
        setTreesCache(previous => {
          if (!isActive()) return previous;
          const current = previous[repositoryId] || [];
          const isRoot = parentId === rootId;
          const parent = isRoot ? undefined : findNodeById(current, parentId) ?? undefined;
          if (!isRoot && parent?.type !== 'dir') return previous;
          const mapped = mapChildrenToTreeNodes(children, parent, {
            showAllSubtitles: audioArchiveShownDirectoryIdsRef.current.has(parentId),
            expandedAudioNodeIds: audioArchiveShownAudioNodeIdsRef.current,
          });
          const merged = isRoot || parent?.loaded
            ? mergeNodesPreservingLoadedState(current, mapped, options?.preserveCollapsed ? undefined : new Set(expandedKeysRef.current))
            : mapped;
          // Keep only additions made since this read started and still present in this parent.
          // A later read is authoritative again, including removals and reordering.
          if (read.appendedIds.size) {
            const direct = isRoot ? current : parent?.children || [];
            merged.push(...missingChildren(merged, direct.filter(child => read.appendedIds.has(child.id))));
          }
          return {
            ...previous,
            [repositoryId]: parent ? updateNodeChildren(current, parent.key, merged) : merged,
          };
        });
        // Both updates share a React batch. The receipt is needed even when the directory disappeared.
        setParentChildrenCommit(sequence);
      });
    })();

    try {
      await waitForLatestRead(read);
    } finally {
      if (reads.get(key) === read) reads.delete(key);
    }
  }, [updateNodeChildren, refreshOwner]);

  // 切换仓库
  const selectRepository = useCallback(async (id: string, options?: { resetExpanded?: boolean }) => {
    const owner = refreshOwnerRef.current;
    const sequence = ++repositorySelectionSequence.current;
    const isCurrent = () => !disposedRef.current && owner === refreshOwnerRef.current
      && sequence === repositorySelectionSequence.current && selectedRepositoryRef.current === id;
    selectedRepositoryRef.current = id;
    cancelTreeExpansions();
    setSelectedRepository(id);
    if (options?.resetExpanded ?? true) {
      setExpandedKeys(current => current.length ? [] : current);
      expandedKeysRef.current = [];
    }

    const repoLibraryId = Number(id);
    // A superseded mount (including StrictMode replay) must not start a second root request.
    await Promise.resolve();
    if (!isCurrent()) return;
    const nextRootNodeId = await resolveLibraryRootNodeId(repoLibraryId);
    if (!isCurrent()) return;
    setRootNodeId(nextRootNodeId);
    rootNodeIdRef.current = nextRootNodeId;
    await refreshParentChildren(id, nextRootNodeId, {
      joinInFlight: true,
      isNeeded: isCurrent,
      preserveCollapsed: true,
    });
  }, [cancelTreeExpansions, refreshParentChildren, resolveLibraryRootNodeId]);

  // 快照保存：切走页面后可恢复
  useEffect(() => {
    if (selectedRepository !== String(libraryId) || !treesCache[selectedRepository] || isDisposingLibraryWorkspace(libraryId)) {
      return;
    }
    saveRepositoryTreeSnapshot(libraryId, {
      selectedRepository,
      rootNodeId,
      expandedKeys,
      treesCache,
    });
  }, [libraryId, selectedRepository, rootNodeId, expandedKeys, treesCache]);

  // 首层尚未返回时没有缓存项。成功读取空目录后缓存的是 []，刷新期间继续展示它。
  const rootRows = treesCache[defaultRepositoryId];
  const currentTreeData = rootRows ?? EMPTY_TREE;
  const rootLoadState: 'ready' | 'loading' | 'failed' = rootRows ? 'ready'
    : failedRootOwner === refreshOwnerRef.current ? 'failed' : 'loading';

  // 脏标记重建：保留展开状态，按可见展开分支重拉数据，避免“恢复后整树折叠”
  const rebuildTreeByExpandedState = useCallback(async (
    repoId: string,
    rootId: number,
    sourceExpandedKeys: string[],
    isCurrent: () => boolean,
  ) => {
    let rebuiltTree = mapChildrenToTreeNodes(
      (await getChildrenByNodeId(rootId, Number(repoId))) as NodeRespDTO[],
    );
    if (!isCurrent()) return null;
    let pendingKeys = Array.from(new Set(sourceExpandedKeys));

    while (pendingKeys.length > 0) {
      const nextPending: string[] = [];
      let progressed = false;

      for (const key of pendingKeys) {
        const target = findNodeByKey(rebuiltTree, key);
        if (!target) {
          // 目标节点可能在上层目录加载后出现，放到下一轮重试
          nextPending.push(key);
          continue;
        }
        if (target.type !== 'dir') {
          continue;
        }
        const children = (await getChildrenByNodeId(target.id, Number(repoId))) as NodeRespDTO[];
        if (!isCurrent()) return null;
        rebuiltTree = updateNodeChildren(
          rebuiltTree,
          key,
          mapChildrenToTreeNodes(children, target, {
            showAllSubtitles: audioArchiveShownDirectoryIdsRef.current.has(target.id),
            expandedAudioNodeIds: audioArchiveShownAudioNodeIdsRef.current,
          }),
        );
        progressed = true;
      }

      if (!progressed) {
        break;
      }
      pendingKeys = nextPending;
    }

    const filteredExpandedKeys = sourceExpandedKeys.filter(key => findNodeByKey(rebuiltTree, key));
    return { rebuiltTree, filteredExpandedKeys };
  }, [updateNodeChildren]);

  // 初次加载目录树（支持缓存恢复）
  const bootstrapTree = useCallback(() => {
    const repoId = String(libraryId);
    const hasSnapshot = hasRepositoryTreeSnapshot(libraryId);
    const shouldRebuildTree = isRepositoryTreeSnapshotDirty(libraryId);
    const owner = refreshOwnerRef.current;
    setFailedRootOwner(undefined);

    const bootstrap = async () => {
      const selectionPromise = selectRepository(repoId, { resetExpanded: !hasSnapshot });
      const selection = repositorySelectionSequence.current;
      const expansionEpoch = treeExpansionEpoch.current;
      const collapseRevision = treeCollapseRevision.current;
      const isCurrent = () => !disposedRef.current && owner === refreshOwnerRef.current
        && selection === repositorySelectionSequence.current && expansionEpoch === treeExpansionEpoch.current
        && collapseRevision === treeCollapseRevision.current;
      await selectionPromise;
      if (!shouldRebuildTree || !isCurrent()) return;

      // The snapshot replaces the whole tree. It cannot supersede a newer local
      // change or a parent refresh that committed while the rebuild was running.
      const write = localTreeWrite.current;
      const read = parentChildrenCommitSequence.current;
      const isRebuildCurrent = () => isCurrent() && write === localTreeWrite.current
        && read === parentChildrenCommitSequence.current;
      clearRepositoryTreeSnapshotDirty(libraryId);
      try {
        const currentRootNodeId = rootNodeIdRef.current ?? await resolveLibraryRootNodeId(Number(repoId));
        if (!isRebuildCurrent()) return;
        const result = await rebuildTreeByExpandedState(repoId, currentRootNodeId, expandedKeysRef.current, isRebuildCurrent);
        if (!result || !isRebuildCurrent()) return;
        setTreesCache(prev => isRebuildCurrent() ? { ...prev, [repoId]: result.rebuiltTree } : prev);
        setExpandedKeys(current => {
          if (!isRebuildCurrent()) return current;
          expandedKeysRef.current = result.filteredExpandedKeys;
          return result.filteredExpandedKeys;
        });
      } catch (error) {
        runtimeLogger.warn('目录树脏重建失败，保留现有快照', error);
      }
    };

    const pending = bootstrap().catch(error => {
      if (bootstrapRead.current !== pending || refreshOwnerRef.current !== owner) return;
      runtimeLogger.warn('目录树初始化失败:', error);
      if (!treesCacheRef.current[repoId]) setFailedRootOwner(owner);
    });
    bootstrapRead.current = pending;
  }, [libraryId, rebuildTreeByExpandedState, resolveLibraryRootNodeId, selectRepository]);

  useEffect(() => {
    bootstrapTree();
    return () => { bootstrapRead.current = undefined; };
  }, [bootstrapTree]);

  // 更新节点名称
  const updateNodeName = useCallback((nodeKey: string, payload: { name: string; ext?: string }) => {
    localTreeWrite.current += 1;
    const newName = payload.name;
    const nextExt = payload.ext ?? '';

    setTreesCache(prev => {
      const current = prev[selectedRepository] || [];
      if (!current.length) return prev;

      const updateNameInTree = (nodes: Node[]): Node[] => {
        // DirectoryTree 依赖根数组变化通知选中项，未命中也保留这次更新。
        let next = nodes === current ? nodes.slice() : undefined;
        nodes.forEach((node, index) => {
          let updated = node;
          if (node.key === nodeKey) {
            updated = {
              ...node,
              name: newName,
              ext: node.type === 'file' ? nextExt : node.ext,
              label: buildTreeNodeLabel({
                name: newName,
                type: node.type,
                ext: node.type === 'file' ? nextExt : node.ext,
              }),
              data: {
                ...node.data,
                rawName: newName,
                rawExt: node.type === 'file' ? nextExt : node.data?.rawExt,
              },
              icon: node.type === 'file'
                ? getFileNodeIconByParentBuiltInType(
                  nextExt,
                  node.data?.parentBuiltInType,
                  node.data?.parentArchiveMode,
                  newName,
                  {
                    hasAudioSubtitle: node.data?.audioArchiveHasSubtitle === true,
                    audioArchiveSubtitle: node.data?.audioArchiveSubtitle === true,
                  },
                )
                : node.icon,
            };
          } else if (node.children?.length) {
            const updatedChildren = updateNameInTree(node.children);
            if (updatedChildren !== node.children) {
              updated = { ...node, children: updatedChildren };
            }
          }
          if (updated !== node) {
            next ??= nodes.slice();
            next[index] = updated;
          }
        });
        return next ?? nodes;
      };

      return {
        ...prev,
        [selectedRepository]: updateNameInTree(current),
      };
    });
  }, [selectedRepository]);

  // 更新节点内置配置（内置类型/归档模式）
  const updateNodeBuiltInConfig = useCallback((nodeKey: string, payload: {
    builtInType?: string;
    archiveMode?: number;
  }) => {
    localTreeWrite.current += 1;
    const nextBuiltInType = payload.builtInType ? payload.builtInType.toUpperCase() : undefined;

    setTreesCache(prev => {
      const current = prev[selectedRepository] || [];
      if (!current.length) return prev;

      const updateConfigInTree = (nodes: Node[]): Node[] => {
        return nodes.map(node => {
          if (node.key === nodeKey) {
            const mergedBuiltInType = nextBuiltInType ?? node.builtInType ?? 'DEF';
            const mergedArchiveMode = mergedBuiltInType === 'DEF'
              ? 0
              : normalizeArchiveMode(payload.archiveMode ?? node.archiveMode);
            const mergedChildren: Node[] | undefined = node.children?.map((child: Node): Node => {
              if (child.type !== 'file') {
                return child;
              }
              return {
                ...child,
                icon: getFileNodeIconByParentBuiltInType(child.ext, mergedBuiltInType, mergedArchiveMode),
                data: {
                  ...(child.data || { rawName: child.name, rawExt: child.ext || '' }),
                  rawName: child.data?.rawName || child.name,
                  rawExt: child.data?.rawExt ?? child.ext ?? '',
                  parentBuiltInType: mergedBuiltInType,
                  parentArchiveMode: mergedArchiveMode,
                  audioArchiveAudio: false,
                  audioArchiveHasSubtitle: false,
                  audioArchiveSubtitle: false,
                  audioArchiveSubtitleOwnerId: undefined,
                },
              };
            });
            return {
              ...node,
              builtInType: mergedBuiltInType,
              archiveMode: mergedArchiveMode,
              icon: node.type === 'dir' ? getDirectoryBuiltInIcon(mergedBuiltInType, mergedArchiveMode) : node.icon,
              children: mergedChildren ?? node.children,
            };
          }
          if (node.children && node.children.length > 0) {
            const updatedChildren = updateConfigInTree(node.children);
            if (updatedChildren !== node.children) {
              return { ...node, children: updatedChildren };
            }
          }
          return node;
        });
      };

      return {
        ...prev,
        [selectedRepository]: updateConfigInTree(current),
      };
    });
  }, [selectedRepository]);

  const commitNodeConfig = useCallback((key: string, payload: { builtInType?: string; archiveMode?: number }) => {
    const node = findNodeByKey(treesCacheRef.current[selectedRepository] ?? [], key);
    if (!accountScope || !node) {
      updateNodeBuiltInConfig(key, payload);
      return;
    }
    const builtInType = payload.builtInType ?? node.builtInType;
    const archiveMode = builtInType === 'DEF' ? 0 : normalizeArchiveMode(payload.archiveMode ?? node.archiveMode);
    // The tree applies this event locally. No subtree fetch is needed per item in a multi-selection.
    notifyLibraryNodesMutated({
      accountScope, backendScope: API_CONFIG.BASE_URL, libraryId, nodeId: node.id, parentId: node.parentId,
      type: node.type === 'dir' ? 'dir' : 'file', affectedParentIds: [], configChanged: true,
      ...normalizeAgentNodeConfigFields({ builtInType, archiveMode }),
    });
  }, [accountScope, libraryId, selectedRepository, updateNodeBuiltInConfig]);

  const appendNodesByRepository = useCallback((
    repositoryId: string | number,
    items: AppendNodeBatchItem[],
  ) => {
    localTreeWrite.current += 1;
    if (!items.length) {
      return;
    }
    const repositoryKey = String(repositoryId);
    const pendingRetryItems: AppendNodeBatchItem[] = [];

    if (repositoryKey === selectedRepositoryRef.current) {
      for (const read of parentChildrenReadsRef.current.values()) {
        if (!read.isScopeCurrent()) continue;
        for (const { newNodeDTO } of items) {
          if (newNodeDTO.parentId === read.parentId) read.appendedIds.add(newNodeDTO.id);
        }
      }
    }

    setTreesCache(prev => {
      const current = prev[repositoryKey] || [];
      const rootItems: NodeRespDTO[] = [];
      const parentGroups = new Map<string, AppendNodeBatchItem[]>();

      items.forEach((item) => {
        if (item.parentNodeKey === 'root') {
          rootItems.push(item.newNodeDTO);
          return;
        }
        const group = parentGroups.get(item.parentNodeKey) || [];
        group.push(item);
        parentGroups.set(item.parentNodeKey, group);
      });

      let nextCurrent = current;
      let changed = false;

      if (rootItems.length > 0) {
        const mappedRoots = mapChildrenToTreeNodes(missingChildren(current, rootItems));
        if (mappedRoots.length) {
          nextCurrent = [...nextCurrent, ...mappedRoots];
          changed = true;
        }
      }

      const unresolvedItems: AppendNodeBatchItem[] = [];

      parentGroups.forEach((groupItems, parentNodeKey) => {
        if (!nextCurrent.length) return;
        const parent = findNodeByKey(nextCurrent, parentNodeKey);
        if (!parent) {
          groupItems.forEach((item) => {
            unresolvedItems.push({
              parentNodeKey,
              newNodeDTO: item.newNodeDTO,
              retryCount: Number(item.retryCount ?? 0),
              firstQueuedAt: Number(item.firstQueuedAt ?? Date.now()),
            });
          });
          return;
        }
        const additions = missingChildren(parent.children || [], groupItems.map(item => item.newNodeDTO));
        if (!additions.length) return;
        const mappedChildren = mapChildrenToTreeNodes(
          additions,
          parent,
          {
            showAllSubtitles: audioArchiveShownDirectoryIdsRef.current.has(parent.id),
            expandedAudioNodeIds: audioArchiveShownAudioNodeIdsRef.current,
          },
        );
        const newChildren = parent.children ? [...parent.children, ...mappedChildren] : mappedChildren;
        nextCurrent = updateNodeChildren(
          nextCurrent,
          parentNodeKey,
          newChildren,
          { markLoaded: parent.loaded === true },
        );
        changed = true;
      });

      if (unresolvedItems.length > 0) {
        pendingRetryItems.push(...unresolvedItems.map((item) => ({
          ...item,
          retryCount: Number(item.retryCount ?? 0) + 1,
          firstQueuedAt: Number(item.firstQueuedAt ?? Date.now()),
        })));
      }

      if (!changed) {
        return prev;
      }

      return {
        ...prev,
        [repositoryKey]: nextCurrent,
      };
    });

    if (pendingRetryItems.length > 0) {
      mergePendingAppendItems(repositoryKey, pendingRetryItems);
    }
  }, [mergePendingAppendItems, updateNodeChildren]);

  appendNodesByRepositoryRef.current = appendNodesByRepository;

  // 在某个父节点下追加一个子节点（上传成功后用）
  const appendNodeUnderParent = useCallback(
    (parentNodeKey: string, newNodeDTO: NodeRespDTO) => {
      appendNodesByRepository(selectedRepository, [{ parentNodeKey, newNodeDTO }]);
    },
    [appendNodesByRepository, selectedRepository],
  );

  const appendNodesUnderParents = useCallback(
    (items: AppendNodeBatchItem[]) => {
      appendNodesByRepository(selectedRepository, items);
    },
    [appendNodesByRepository, selectedRepository],
  );

  const appendNodesUnderParentsByRepository = useCallback(
    (repositoryId: number, items: AppendNodeBatchItem[]) => {
      appendNodesByRepository(repositoryId, items);
    },
    [appendNodesByRepository],
  );

  useEffect(() => {
    const pendingAppends = pendingAppendByRepositoryRef.current;
    const pendingTreeExpands = pendingTreeExpandsRef.current;
    const parentChildrenReads = parentChildrenReadsRef.current;
    const parentChildrenCommits = parentChildrenCommitsRef.current;
    const activeLoads = loadingNodes.current;
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      refreshOwnerRef.current = { key: refreshOwnerRef.current.key };
      activeLevelExpansionRef.current?.cancelFrame?.();
      activeLevelExpansionRef.current = null;
      if (pendingAppendRetryTimerRef.current !== null) {
        window.clearTimeout(pendingAppendRetryTimerRef.current);
        pendingAppendRetryTimerRef.current = null;
      }
      pendingAppends.clear();
      Array.from(pendingTreeExpands.keys()).forEach(settlePendingTreeExpand);
      parentChildrenReads.clear();
      parentChildrenCommits.forEach(resolve => resolve());
      parentChildrenCommits.clear();
      activeLoads.clear();
    };
  }, [settlePendingTreeExpand]);

  // 递归删除节点及其所有子节点
  const removeNodeFromTree = useCallback((nodes: Node[], targetKey: string): Node[] => {
    return removeTreeNodeByKey(nodes, targetKey);
  }, []);

  // 删除节点（删除成功后调用）
  const removeNode = useCallback((nodeKey: string) => {
    localTreeWrite.current += 1;
    setTreesCache(prev => {
      const current = prev[selectedRepository] || [];
      if (!current.length) return prev;
      
      const updated = removeNodeFromTree(current, nodeKey);
      return {
        ...prev,
        [selectedRepository]: updated,
      };
    });
  }, [selectedRepository, removeNodeFromTree]);

  const ensureTreeChildForLocate = useCallback(async (parentId: number, childId: number, isCurrent: () => boolean) => {
    const owner = refreshOwnerRef.current;
    const rootId = rootNodeIdRef.current;
    const selection = repositorySelectionSequence.current;
    const isNeeded = () => owner === refreshOwnerRef.current && owner.key === refreshOwner && !disposedRef.current
      && repositorySelectionSequence.current === selection && rootId === rootNodeIdRef.current
      && selectedRepository === selectedRepositoryRef.current && isCurrent();
    const hasChild = () => {
      const tree = treesCacheRef.current[selectedRepository] || [];
      const children = parentId === rootId ? tree : findNodeById(tree, parentId)?.children;
      return children?.some(child => child.id === childId) ?? false;
    };
    if (!isNeeded() || hasChild()) return;
    await refreshParentChildren(selectedRepository, parentId, { joinInFlight: true, isNeeded });
    if (isNeeded() && !hasChild()) throw new Error('目标节点暂未加载到目录树');
  }, [refreshOwner, refreshParentChildren, selectedRepository]);

  const expandTreePathForLocate = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    const owner = refreshOwnerRef.current;
    const selection = repositorySelectionSequence.current;
    const expansionEpoch = treeExpansionEpoch.current;
    setExpandedKeys(current => {
      if (disposedRef.current || refreshOwnerRef.current !== owner || repositorySelectionSequence.current !== selection
        || treeExpansionEpoch.current !== expansionEpoch) return current;
      const next = Array.from(new Set([...current, ...keys]));
      expandedKeysRef.current = next.length === current.length ? current : next;
      return expandedKeysRef.current;
    });
  }, []);

  const refreshAfterMove = useCallback(async (affectedParentIds: number[]) => {
    const normalizedParentIds = Array.from(
      new Set(
        (affectedParentIds || [])
          .map(item => Number(item))
          .filter(item => Number.isFinite(item) && item > 0),
      ),
    );
    for (const parentId of normalizedParentIds) {
      await refreshParentChildren(selectedRepository, parentId);
    }
  }, [refreshParentChildren, selectedRepository]);

  const collectRefreshSubtreeIds = useCallback((parentId: number): number[] => {
    const current = treesCacheRef.current[selectedRepository] || [];
    const expandedKeySet = new Set(expandedKeysRef.current);
    const currentRootNodeId = rootNodeIdRef.current;

    const collectExpandedDescendantIds = (node: Node): number[] => {
      const result = [node.id];
      if (!node.children || node.children.length === 0) {
        return result;
      }
      node.children.forEach((child) => {
        if (child.type !== 'dir' || child.loaded !== true || !expandedKeySet.has(child.key)) {
          return;
        }
        result.push(...collectExpandedDescendantIds(child));
      });
      return result;
    };

    if (currentRootNodeId !== null && parentId === currentRootNodeId) {
      const result = [currentRootNodeId];
      current.forEach((child) => {
        if (child.type !== 'dir' || child.loaded !== true || !expandedKeySet.has(child.key)) {
          return;
        }
        result.push(...collectExpandedDescendantIds(child));
      });
      return result;
    }

    const targetNode = findNodeById(current, parentId);
    if (!targetNode || targetNode.type !== 'dir') {
      return [];
    }

    return collectExpandedDescendantIds(targetNode);
  }, [selectedRepository]);

  // 刷新当前目录，并继续刷新其下已展开的子目录，避免局部刷新后可见树状态过旧。
  const refreshNodeSubtree = useCallback(async (parentId: number, isNeeded?: () => boolean) => {
    const normalizedParentId = Number(parentId);
    if (!Number.isFinite(normalizedParentId) || normalizedParentId <= 0) {
      return;
    }

    const refreshTargets = collectRefreshSubtreeIds(normalizedParentId);
    const currentRootNodeId = rootNodeIdRef.current;
    const fallbackTargets = refreshTargets.length > 0 ? refreshTargets : [normalizedParentId];

    for (const targetId of fallbackTargets) {
      if (isNeeded && !isNeeded()) return;
      const currentTree = treesCacheRef.current[selectedRepository] || [];
      if (currentRootNodeId !== null && targetId === currentRootNodeId) {
        await refreshParentChildren(selectedRepository, targetId, { isNeeded });
        continue;
      }

      const targetNode = findNodeById(currentTree, targetId);
      if (!targetNode || targetNode.type !== 'dir') {
        continue;
      }
      await refreshParentChildren(selectedRepository, targetId, { isNeeded });
    }
  }, [collectRefreshSubtreeIds, refreshParentChildren, selectedRepository]);

  const refreshVisibleTree = useCallback(async (isNeeded: () => boolean) => {
    await bootstrapRead.current;
    const rootId = rootNodeIdRef.current;
    const write = localTreeWrite.current;
    const isCurrent = () => isNeeded() && write === localTreeWrite.current;
    if (!rootId || !isCurrent()) return false;
    await refreshNodeSubtree(rootId, isCurrent);
    return isCurrent();
  }, [refreshNodeSubtree]);

  useEffect(() => subscribeLibraryNodesMutated(event => {
    if (!matchesLibraryMutationScope(event, accountScope, API_CONFIG.BASE_URL, libraryId)) return;
    if (event.fileLabelsChanged) return;
    markRepositoryTreeSnapshotDirtyStore(libraryId);
    const node = event.nodeId ? findNodeById(treesCacheRef.current[selectedRepository] || [], event.nodeId) : null;
    if (node && event.name !== undefined) updateNodeName(node.key, { name: event.name, ext: event.ext ?? node.ext });
    if (node && event.configChanged && (event.builtInType !== undefined || event.archiveMode !== undefined)) {
      updateNodeBuiltInConfig(node.key, { builtInType: event.builtInType, archiveMode: event.archiveMode });
    }
    return Promise.allSettled([...new Set(event.affectedParentIds)].map(id => refreshNodeSubtree(id))).then(results => {
      for (const result of results) {
        if (result.status === 'rejected') runtimeLogger.warn('节点已变更，但目录刷新失败', result.reason);
      }
    });
  }), [accountScope, libraryId, selectedRepository, refreshNodeSubtree, updateNodeName, updateNodeBuiltInConfig]);

  const collapseTreeLevels = useCallback((branchKeys?: ReadonlySet<string>) => {
    if (branchKeys === undefined) {
      cancelTreeExpansions();
    } else {
      treeCollapseRevision.current += 1;
      pendingTreeExpandsRef.current.forEach((pending, key) => {
        if (pending.repositoryId === selectedRepositoryRef.current && branchKeys.has(pending.nodeKey)) {
          pending.cancelled = true;
          settlePendingTreeExpand(key);
        }
      });
      const expansion = activeLevelExpansionRef.current;
      if (expansion) {
        branchKeys.forEach(key => expansion.candidateKeys.delete(key));
        if (expansion.candidateKeys.size === 0) cancelTreeLevelExpansion();
      }
    }
    const retain = (keys: string[]) => branchKeys === undefined ? [] : keys.filter(key => !branchKeys.has(key));
    expandedKeysRef.current = retain(expandedKeysRef.current);
    setExpandedKeys(current => {
      const next = retain(current);
      expandedKeysRef.current = next.length === current.length ? current : next;
      return expandedKeysRef.current;
    });
  }, [cancelTreeExpansions, cancelTreeLevelExpansion, settlePendingTreeExpand]);

  const expandNextTreeLevel = useCallback(async ({
    directoryKeys,
    isRawDirectoryOpen = () => false,
  }: {
    directoryKeys: readonly string[];
    isRawDirectoryOpen?: (key: string) => boolean;
  }) => {
    if (directoryKeys.length === 0 || disposedRef.current || activeLevelExpansionRef.current) return;
    const repositoryId = selectedRepositoryRef.current;
    const rootId = rootNodeIdRef.current;
    const owner = refreshOwnerRef.current;
    if (rootId === null || owner.key !== refreshOwner) return;

    const selection = repositorySelectionSequence.current;
    const scope = new Set(directoryKeys);
    const collectCandidates = (keys: string[]) => collectNextTreeLevel(
      treesCacheRef.current[repositoryId] || [],
      new Set(keys),
      isRawDirectoryOpen,
      scope,
    );
    const candidates = collectCandidates(expandedKeysRef.current);
    if (candidates.length === 0) return;

    const expansion: TreeLevelExpansion = { candidateKeys: new Set(candidates.map(node => node.key)) };
    const isCurrent = () => !disposedRef.current && activeLevelExpansionRef.current === expansion
      && owner === refreshOwnerRef.current && repositorySelectionSequence.current === selection
      && selectedRepositoryRef.current === repositoryId && rootNodeIdRef.current === rootId;
    activeLevelExpansionRef.current = expansion;
    setExpandingTreeLevel(true);
    try {
      const unread = candidates.filter(node => !node.loaded);
      let nextRead = 0;
      const failedReads = new Map<string, Error>();
      const readNext = async () => {
        while (isCurrent() && nextRead < unread.length) {
          const node = unread[nextRead++];
          const isNeeded = () => isCurrent() && expansion.candidateKeys.has(node.key);
          if (!isNeeded()) continue;
          try {
            await refreshParentChildren(repositoryId, node.id, { joinInFlight: true, isNeeded });
          } catch (error) {
            if (isNeeded()) {
              failedReads.set(node.key, error instanceof Error ? error : new Error('逐级展开目录失败'));
            }
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(TREE_LEVEL_READ_CONCURRENCY, unread.length) }, readNext));
      if (!isCurrent()) return;

      if (unread.length > 0) {
        // refreshParentChildren 已确认数据提交，从下一帧开始目录展开动画。
        await new Promise<void>(resolve => {
          const frame = window.requestAnimationFrame(() => {
            expansion.cancelFrame = undefined;
            resolve();
          });
          expansion.cancelFrame = () => {
            window.cancelAnimationFrame(frame);
            resolve();
          };
        });
      }
      if (!isCurrent()) return;

      const keys = expandedKeysRef.current;
      const readyKeys = collectCandidates(keys)
        .filter(node => expansion.candidateKeys.has(node.key) && node.loaded && node.children?.length)
        .map(node => node.key);
      if (readyKeys.length > 0) {
        const next = [...keys, ...readyKeys];
        expandedKeysRef.current = next;
        setExpandedKeys(next);
      }
      for (const [key, error] of failedReads) {
        if (expansion.candidateKeys.has(key)) throw error;
      }
    } finally {
      if (activeLevelExpansionRef.current === expansion) cancelTreeLevelExpansion();
    }
  }, [cancelTreeLevelExpansion, refreshOwner, refreshParentChildren]);

  // 加载子节点；提交完成后由 useLayoutEffect 在下一帧展开。
  const loadChildren = useCallback(async (node: Node): Promise<void> => {
    if (node.loaded || node.type !== 'dir') return;
    const repositoryId = selectedRepositoryRef.current;
    const rootId = rootNodeIdRef.current;
    const owner = refreshOwnerRef.current;
    const selection = repositorySelectionSequence.current;
    const expansionEpoch = treeExpansionEpoch.current;
    let expansion: PendingTreeExpand | undefined;
    const isCurrent = () => !expansion?.cancelled && !disposedRef.current && owner === refreshOwnerRef.current
      && repositorySelectionSequence.current === selection && repositoryId === selectedRepositoryRef.current
      && rootId === rootNodeIdRef.current && treeExpansionEpoch.current === expansionEpoch;
    if (owner.key !== refreshOwner || !isCurrent()) return;
    const loadingKey = buildPendingTreeExpandKey(repositoryId, node.key);
    const pending = pendingTreeExpandsRef.current.get(loadingKey);
    const loads = loadingNodes.current;
    const existing = loads.get(loadingKey);
    if (existing && pending?.isCurrent()) return existing;
    const getCurrentNode = () => findNodeByKey(treesCacheRef.current[repositoryId] || [], node.key);
    if (getCurrentNode()?.loaded) {
      expandTreePathForLocate([node.key]);
      return;
    }

    settlePendingTreeExpand(loadingKey);
    const expanded = new Promise<void>(resolve => {
      expansion = {
        repositoryId,
        nodeKey: node.key,
        isCurrent,
        resolve,
        animationFrameId: null,
        cancelled: false,
      };
      pendingTreeExpandsRef.current.set(loadingKey, expansion);
    });
    const task = (async () => {
      await refreshParentChildren(repositoryId, node.id, { joinInFlight: true, isNeeded: isCurrent });
      if (isCurrent() && getCurrentNode()?.loaded) await expanded;
    })();
    loads.set(loadingKey, task);
    try {
      await task;
    } finally {
      if (loads.get(loadingKey) === task) loads.delete(loadingKey);
      if (pendingTreeExpandsRef.current.get(loadingKey) === expansion) settlePendingTreeExpand(loadingKey);
    }
  }, [expandTreePathForLocate, refreshOwner, refreshParentChildren, settlePendingTreeExpand]);

  // 处理展开事件（点击三角箭头）
  const handleExpand = useCallback((keys: string[]) => {
    // 找出新展开的 key，如果节点未加载则拦截（由 loadData 处理）
    const prevKeys = new Set(expandedKeysRef.current);
    if (activeLevelExpansionRef.current) {
      const nextKeys = new Set(keys);
      if (expandedKeysRef.current.some(key => !nextKeys.has(key))) cancelTreeLevelExpansion();
    }
    const newlyExpanded = keys.filter(k => !prevKeys.has(k));

    if (newlyExpanded.length > 0) {
      const tree = treesCacheRef.current[selectedRepository] || [];
      const unloadedKeys = new Set<string>();
      for (const key of newlyExpanded) {
        const node = findNodeByKey(tree, key);
        if (node && node.type === 'dir' && !node.loaded) {
          unloadedKeys.add(key);
        }
      }
      // 过滤掉未加载的节点，不要立即展开它们
      if (unloadedKeys.size > 0) {
        const filtered = keys.filter(k => !unloadedKeys.has(k));
        setExpandedKeys(filtered);
        expandedKeysRef.current = filtered;
        return;
      }
    }

    setExpandedKeys(keys);
    expandedKeysRef.current = keys;
  }, [cancelTreeLevelExpansion, selectedRepository]);

  const comicOpenSequence = useRef(0);
  const viewer = React.useContext(FileViewerContext);
  const openTabs = useRef(viewer?.tabs);
  openTabs.current = viewer?.tabs;
  const openTreeNode = useCallback(async (node: Node, isPreviewCurrent?: () => boolean, openInWindow = onFileOpen, source?: 'recent') => {
    const comicRequest = ++comicOpenSequence.current;
    const owner = refreshOwnerRef.current;
    const isCurrent = () => !disposedRef.current && refreshOwnerRef.current === owner && (isPreviewCurrent?.() ?? true);
    const openFile: typeof onFileOpen = (...args) => {
      if (isCurrent()) openInWindow?.(...args);
    };
    const isExpanded = expandedKeysRef.current.includes(node.key);
    const selectedLibraryId = Number(selectedRepository);
    const openFileByNodeInfo = async (payload: Pick<NodeRespDTO, 'id' | 'name' | 'ext' | 'mimeType'> & {
      displayName?: string;
      tabNodeId?: number;
      linkNodeId?: number;
      tabTypeLabel?: string | null;
      parentBuiltInType?: string | null;
      parentArchiveMode?: number | null;
    }) => {
      const linkNodeId = Number(payload.linkNodeId ?? payload.id);
      const tabNodeId = Number(payload.tabNodeId ?? payload.id);
      const fileName = payload.displayName ?? buildFileFullName(payload.name, payload.ext);
      const fileType = resolveFileType(payload.mimeType, payload.ext, payload.name, {
        parentBuiltInType: payload.parentBuiltInType,
        parentArchiveMode: payload.parentArchiveMode,
      });
      if (isPreviewCurrent && source !== 'recent' && fileType === 'other') throw new Error('该文件类型暂不支持预览');

      let fileUrl = fileType === 'text' || source === 'recent'
        ? ''
        : fileCache.getLink(linkNodeId, selectedLibraryId);
      if (!fileUrl) {
        runtimeLogger.debug('🚀 缓存失效，请求后端获取新链接');
        try {
          fileUrl = await getFileLink(linkNodeId, selectedLibraryId, 60);
        } catch (error) {
          if (fileType === 'text' && !isPreviewCurrent && !isCurrent()) return;
          throw error;
        }
        if (fileUrl && source !== 'recent') {
          fileCache.setLink(linkNodeId, selectedLibraryId, fileUrl, 30);
        }
      } else {
        runtimeLogger.debug('✅ 使用本地缓存的链接');
      }

      if (!fileUrl) {
        throw new Error('无法获取文件访问链接');
      }

      if (!isCurrent() || !openInWindow) return;
      const options: FileViewerOpenOptions = { tabTypeLabel: payload.tabTypeLabel ?? null };
      if (fileType === 'video') {
        if (linkNodeId !== tabNodeId) options.videoMediaNodeId = linkNodeId;
        options.videoSubtitleSources = await loadSameNameVideoSubtitleSources(linkNodeId, selectedLibraryId);
      }
      openFile(fileUrl, fileName, fileType, tabNodeId, options);
    };

    if (node.type === 'dir') {
      const builtInType = String(node.builtInType || 'DEF').toUpperCase();
      const archiveMode = normalizeArchiveMode(node.archiveMode);

      const toggleDirectoryNodeExpand = async () => {
        if (isPreviewCurrent) throw new Error('该目录没有可用预览');
        if (!node.loaded) {
          await loadChildren(node);
        } else {
          if (isExpanded) cancelTreeLevelExpansion();
          const newKeys = isExpanded
            ? expandedKeysRef.current.filter(k => k !== node.key)
            : [...expandedKeysRef.current, node.key];
          setExpandedKeys(newKeys);
          expandedKeysRef.current = newKeys;
        }
      };

      const resource = resolveDirectoryPreview(selectedLibraryId, node.id, builtInType, archiveMode, isCurrent, source === 'recent');
      if (resource) {
        try {
          const preview = resource instanceof Promise ? await resource : resource;
          if (!isCurrent()) return;
          if (!preview) {
            if (isPreviewCurrent) throw new Error('该目录中没有可预览的视频');
            runtimeLogger.warn('视频目录中无可打开视频:', node.name);
            return;
          }
          // Only nested comic archives represent collections. Keep the root browser
          // accessible, and keep explicit chapter and file opens on their own nodes.
          if (preview.fileType === 'comic_archive' && node.data?.parentBuiltInType === 'COMIC' && node.data.parentArchiveMode === 1) {
            const current = () => comicOpenSequence.current === comicRequest && isCurrent();
            const chapter = uniqueOpenComicChapter(openTabs.current, selectedLibraryId, node.id);
            if (chapter?.nodeId) {
              openFile(chapter.fileUrl, chapter.fileName ?? node.name, 'comic', chapter.nodeId, {
                tabTypeLabel: chapter.tabTypeLabel ?? 'COMIC', returnTarget: chapter.returnTarget,
              });
              return;
            }
            const destination = await import('@/features/archive-viewer/components/comic-archive-viewer/comic-chapter')
              .then(({ resolveComicChapter }) => resolveComicChapter(selectedLibraryId, node.id, node.name, current))
              .catch(() => undefined);
            if (!current()) return;
            if (destination) {
              openFile(...destination);
              return;
            }
          }
          const { fileUrl, fileType, ...options } = preview;
          openFile(fileUrl, node.name, fileType, node.id, options);
        } catch (error) {
          if (isPreviewCurrent) throw error;
          runtimeLogger.error('打开目录预览失败:', error);
        }
        return;
      }

      if (archiveMode === 1) {
        await toggleDirectoryNodeExpand();
        return;
      }

      if (builtInType !== 'DEF') {
        try {
          const children = (await getChildrenByNodeId(node.id, selectedLibraryId)) as NodeRespDTO[];
          const firstImageNode = children.find(item => (
            isFileNodeType(item.type)
            && !isHiddenNodeName(item.name, item.ext)
            && isImageFileNode(item)
          ));
          if (!firstImageNode) {
            if (isPreviewCurrent) throw new Error('该目录中没有可预览的图片');
            runtimeLogger.warn('内置目录无可打开图片:', node.name);
            return;
          }
          await openFileByNodeInfo({
            ...firstImageNode,
            displayName: node.name,
            tabNodeId: node.id,
            tabTypeLabel: builtInType,
          });
        } catch (error) {
          if (isPreviewCurrent) throw error;
          runtimeLogger.error('打开内置目录内容失败:', error);
        }
        return;
      }

      await toggleDirectoryNodeExpand();
    } else {
      // 双击文件：获取文件临时访问链接
      runtimeLogger.debug('📄 双击文件:', node.name);
      try {
        await openFileByNodeInfo({
          id: node.id,
          name: node.name,
          ext: node.ext,
          mimeType: node.mimeType,
          parentBuiltInType: node.data?.parentBuiltInType,
          parentArchiveMode: node.data?.parentArchiveMode,
        });
      } catch (error) {
        if (isPreviewCurrent) throw error;
        runtimeLogger.error('获取文件链接失败:', error);
      }
    }
  }, [cancelTreeLevelExpansion, loadChildren, onFileOpen, selectedRepository]);

  const handleDoubleClick = useCallback((event: React.MouseEvent, node: Node) => {
    event.preventDefault();
    event.stopPropagation();
    return openTreeNode(node);
  }, [openTreeNode]);

  const openNodePreviewById = useCallback(async (
    nodeId: number, isRequestCurrent: () => boolean, openInWindow?: typeof onFileOpen, source?: 'recent',
  ) => {
    const comicRequest = ++comicOpenSequence.current;
    const owner = refreshOwnerRef.current;
    const isCurrent = () => !disposedRef.current && refreshOwnerRef.current === owner && isRequestCurrent();
    try {
      const detail = await fetchNodeDetailById(nodeId);
      if (!isCurrent() || detail.libraryId !== libraryId || detail.id !== nodeId) return;
      if (detail.type === 'dir' && (detail.builtInType || 'DEF').toUpperCase() === 'DEF') {
        throw new Error('此目录没有内置预览，可在目录树中展开');
      }
      const tree = treesCacheRef.current[selectedRepository] || [];
      const comicArchive = detail.type === 'dir' && detail.builtInType === 'COMIC' && detail.archiveMode === 1
        && detail.parentId !== rootNodeIdRef.current;
      const needsParent = detail.type === 'file' || comicArchive;
      const loadedParent = needsParent ? findNodeById(tree, detail.parentId) : null;
      const parent = loadedParent ?? (needsParent && detail.parentId > 0
        ? await fetchNodeDetailById(detail.parentId).catch(error => {
          if (!comicArchive) throw error;
          return null;
        }) : null);
      if (!isCurrent() || (parent && parent.libraryId !== libraryId)
        || (comicArchive && comicOpenSequence.current !== comicRequest)) return;
      await openTreeNode(mapToTreeNode(detail, parent ?? undefined), isCurrent, openInWindow, source);
    } catch (error) {
      if (isCurrent()) throw error;
    }
  }, [libraryId, openTreeNode, selectedRepository]);

  const toggleAudioArchiveSubtitles = useCallback(async (node: Node, visible: boolean) => {
    const nodeId = Number(node?.id);
    if (!Number.isFinite(nodeId) || nodeId <= 0) {
      return;
    }

    if (node.type === 'dir') {
      if (visible) {
        audioArchiveShownDirectoryIdsRef.current.add(nodeId);
      } else {
        audioArchiveShownDirectoryIdsRef.current.delete(nodeId);
      }
      await refreshParentChildren(selectedRepository, nodeId);
      return;
    }

    const parentId = Number(node.parentId);
    if (!Number.isFinite(parentId) || parentId <= 0) {
      return;
    }
    if (visible) {
      audioArchiveShownAudioNodeIdsRef.current.add(nodeId);
    } else {
      audioArchiveShownAudioNodeIdsRef.current.delete(nodeId);
    }
    await refreshParentChildren(selectedRepository, parentId);
  }, [refreshParentChildren, selectedRepository]);

  const getAudioArchiveSubtitleMenuState = useCallback((node: Node): Promise<AudioArchiveSubtitleMenuState> | undefined => {
    const isTrack = node.type === 'file' && node.data?.audioArchiveAudio === true;
    const isArchive = node.type === 'dir' && node.builtInType?.toUpperCase() === 'AUDIO'
      && normalizeArchiveMode(node.archiveMode) === 1;
    if (!isTrack && !isArchive) return;

    const folderId = isTrack ? node.parentId : node.id;
    const isFolderShowingSubtitles = () => audioArchiveShownDirectoryIdsRef.current.has(folderId);
    const isTrackShowingSubtitles = (id: number) => audioArchiveShownAudioNodeIdsRef.current.has(id);
    // 读取原始直属项以匹配当前文件名，隐藏的字幕可能不在树快照里。
    return getChildrenByNodeId(folderId, Number(selectedRepositoryRef.current)).then(children => {
      const folderShowsSubtitles = isFolderShowingSubtitles();
      const matches = mapAudioArchiveChildrenForDisplay(children as NodeRespDTO[], { builtInType: 'AUDIO', archiveMode: 1 });
      if (isTrack) {
        return {
          visible: folderShowsSubtitles || isTrackShowingSubtitles(node.id),
          enabled: !folderShowsSubtitles && matches.some(
            ({ item, options }) => item.id === node.id && options?.audioArchiveHasSubtitle === true,
          ),
        };
      }
      return {
        visible: folderShowsSubtitles,
        enabled: matches.some(({ item, options }) => options?.audioArchiveHasSubtitle === true
          && (folderShowsSubtitles || !isTrackShowingSubtitles(item.id))),
      };
    }, error => {
      runtimeLogger.warn('读取音频归档字幕状态失败:', error);
      return { visible: isFolderShowingSubtitles() || isTrack && isTrackShowingSubtitles(node.id), enabled: false };
    });
  }, []);

  return {
    selectedRepository,
    rootNodeId,
    expandedKeys,
    expandingTreeLevel,
    currentTreeData,
    rootLoadState,
    retryRootLoad: bootstrapTree,
    selectRepository,
    handleExpand,
    handleDoubleClick,
    openNodePreviewById,
    expandNextTreeLevel,
    collapseTreeLevels,
    loadChildren,
    ensureTreeChildForLocate,
    expandTreePathForLocate,
    appendNodeUnderParent,
    appendNodesUnderParents,
    appendNodesUnderParentsByRepository,
    removeNode,
    updateNodeName,
    commitNodeConfig,
    refreshAfterMove,
    refreshNodeSubtree,
    refreshVisibleTree,
    toggleAudioArchiveSubtitles,
    getAudioArchiveSubtitleMenuState,
  };
}
