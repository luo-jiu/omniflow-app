import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { Node as RepositoryNode } from '../../../hooks/use-repository-tree/types';
import { fetchNodeDetailById } from '../../../services/file.api';
import { TREE_LOCATE_NODE_EVENT, type TreeLocateNodeDetail } from '../../../services/tree-locate';
import { findLoadedTreeLocatePath, resolveTreeLocatePath } from '../utils/tree-locate-path';
import { resolveNodeType } from '../utils/tree-node';
import type { DirectoryTreeProps } from '../types';
import { isBuiltInFolderNode } from './useDirectoryExpansion';

const TREE_LOCATE_ROW_TIMEOUT_MS = 2000;

type CommitSelection = (ids: number[], anchor: string | null) => void;
interface PendingLocate {
  key: string;
  nodeId: number;
  isCurrent: () => boolean;
  finish: (commit?: CommitSelection) => void;
}

type LocateProps = Pick<DirectoryTreeProps,
  'libraryId' | 'rootNodeId' | 'ensureTreeChildForLocate' | 'expandTreePathForLocate' | 'revealSidePanel' | 'loadData'>;

export function useDirectoryLocate(
  { libraryId, rootNodeId, ensureTreeChildForLocate, expandTreePathForLocate, revealSidePanel, loadData }: LocateProps,
  viewerAccountScope: string | null,
  treeDataRef: Readonly<MutableRefObject<RepositoryNode[]>>,
  allowRawOpen: (key: string) => void,
  setSectionOpen: (open: boolean) => void,
) {
  const locateRequestRef = useRef(0);
  const [pendingLocate, setPendingLocate] = useState<PendingLocate | null>(null);
  const cancelLocate = useCallback(() => {
    locateRequestRef.current += 1;
    setPendingLocate(null);
  }, []);
  useLayoutEffect(() => () => {
    locateRequestRef.current += 1;
  }, [libraryId, rootNodeId, viewerAccountScope]);

  const rootId = Number.isFinite(rootNodeId) && Number(rootNodeId) > 0 ? Number(rootNodeId) : null;
  const locateNodeInTreeById = useCallback(async (nodeId: number, expandDirectory = false) => {
    const requestId = ++locateRequestRef.current;
    const isCurrent = () => locateRequestRef.current === requestId;
    setPendingLocate(null);
    revealSidePanel?.();

    try {
      if (rootId === null) throw new Error('资料库根目录尚未就绪');
      const ids = await resolveTreeLocatePath({
        nodeId,
        rootId,
        libraryId,
        isCurrent,
        readNode: fetchNodeDetailById,
      });
      if (!isCurrent() || !ids?.length) return;
      setSectionOpen(true);

      let parentId = rootId;
      for (const id of ids) {
        await ensureTreeChildForLocate(parentId, id, isCurrent);
        if (!isCurrent()) return;
        parentId = id;
      }

      const path = findLoadedTreeLocatePath(treeDataRef.current, ids);
      const targetNode = path?.at(-1);
      if (!path || !targetNode) throw new Error('目标目录路径已变化');

      const ancestors = path.slice(0, -1);
      for (const ancestor of ancestors) {
        if (isBuiltInFolderNode(ancestor)) allowRawOpen(ancestor.key);
      }
      expandTreePathForLocate(ancestors.map(node => node.key));
      if (expandDirectory && resolveNodeType(targetNode) === 'dir') {
        await loadData?.(targetNode);
        if (!isCurrent()) return;
        expandTreePathForLocate([targetNode.key]);
      }
      const key = targetNode.key;
      setPendingLocate({
        nodeId, key, isCurrent,
        finish(commit) {
          locateRequestRef.current += 1;
          commit?.([nodeId], key);
          setPendingLocate(null);
        },
      });
    } catch (error) {
      if (!isCurrent()) return;
      runtimeLogger.warn('目录树定位节点失败:', error);
      Toast.warning(getTranslator(getCurrentAppLanguage())('files.feedback.locateMissing'));
    }
  }, [rootId, allowRawOpen, ensureTreeChildForLocate, expandTreePathForLocate, libraryId, loadData,
    revealSidePanel, setSectionOpen, treeDataRef]);
  return { cancelLocate, locateNodeInTreeById, pendingLocate };
}

interface RowViewport {
  treeContainerRef: RefObject<HTMLDivElement>;
  wrapperRef: RefObject<HTMLDivElement>;
  sidePanelReady: boolean;
  sectionOpen: boolean;
}

export function useRevealLocatedRow(
  pendingLocate: PendingLocate | null,
  visibleNodesByKey: ReadonlyMap<string, RepositoryNode>,
  commitSelection: CommitSelection,
  { treeContainerRef, wrapperRef, sidePanelReady, sectionOpen }: RowViewport,
) {
  const locateTargetVisible = pendingLocate !== null
    && visibleNodesByKey.get(pendingLocate.key)?.id === pendingLocate.nodeId;

  useEffect(() => {
    if (!pendingLocate) return;
    const timer = window.setTimeout(() => {
      if (!pendingLocate.isCurrent()) return;
      pendingLocate.finish();
      Toast.warning(getTranslator(getCurrentAppLanguage())('files.feedback.locateNotShown'));
    }, TREE_LOCATE_ROW_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pendingLocate]);

  useLayoutEffect(() => {
    if (!pendingLocate || !locateTargetVisible || !sidePanelReady || !sectionOpen) return;

    const revealRow = () => {
      if (!pendingLocate.isCurrent()) return;
      const container = treeContainerRef.current;
      const label = wrapperRef.current?.querySelector<HTMLElement>(
        `[data-file-label-node-id="${pendingLocate.nodeId}"]`,
      );
      if (!container || !label || !container.contains(label) || !container.clientWidth || !container.clientHeight
        || wrapperRef.current?.getAnimations().some(animation => animation.playState === 'running')) {
        frame = window.requestAnimationFrame(revealRow);
        return;
      }
      const labelRect = label.getBoundingClientRect();
      const expandingBranch = label.closest<HTMLElement>('.semi-collapsible-wrapper');
      if (labelRect.height === 0 || (expandingBranch && expandingBranch.clientHeight + 1 < expandingBranch.scrollHeight)) {
        frame = window.requestAnimationFrame(revealRow);
        return;
      }

      const viewport = container.getBoundingClientRect();
      const top = container.scrollTop + labelRect.top - viewport.top - (container.clientHeight - labelRect.height) / 2;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      pendingLocate.finish(commitSelection);
      container.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'instant' : 'smooth' });
    };
    let frame = window.requestAnimationFrame(revealRow);
    return () => window.cancelAnimationFrame(frame);
  }, [commitSelection, locateTargetVisible, pendingLocate, sidePanelReady, sectionOpen, treeContainerRef, wrapperRef]);
}

export function useDirectoryLocateEvents(libraryId: number, locateNodeInTreeById: (id: number, expand?: boolean) => Promise<void>) {
  useEffect(() => {
    const handleLocate = (event: Event) => {
      const customEvent = event as CustomEvent<TreeLocateNodeDetail>;
      const detail = customEvent.detail;
      if (!detail) return;
      if (Number(detail.libraryId) !== Number(libraryId)) return;
      const nodeId = Number(detail.nodeId);
      if (!Number.isSafeInteger(nodeId) || nodeId <= 0) return;

      void locateNodeInTreeById(nodeId, detail.expandDirectory);
    };

    window.addEventListener(TREE_LOCATE_NODE_EVENT, handleLocate as EventListener);
    return () => {
      window.removeEventListener(TREE_LOCATE_NODE_EVENT, handleLocate as EventListener);
    };
  }, [libraryId, locateNodeInTreeById]);
}
