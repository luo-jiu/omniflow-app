import { useCallback, useMemo, useRef, useState, type ComponentProps, type MutableRefObject } from 'react';
import { Toast, type Tree } from '@douyinfe/semi-ui';
import type { Node as RepositoryNode } from '../../../hooks/use-repository-tree/types';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { getTranslator, type Translate } from '@/shared/i18n';
import { runtimeLogger } from '@/utils/runtimeLogger';
import DirectoryNodeIcon from '../DirectoryNodeIcon';
import type { DirectoryTreeProps } from '../types';
import { collectTreeBranchKeys, findNodeByKey, resolveConfiguredBranches } from '../utils/tree-node';

type TreeProps = ComponentProps<typeof Tree>;
type FolderMetadata = Partial<Pick<RepositoryNode, 'key' | 'type' | 'builtInType' | 'archiveMode'>>;

export function isBuiltInFolderNode(node?: FolderMetadata | null): boolean {
  if (!node || String(node.type) === 'file') return false;
  const builtInType = String(node.builtInType || 'DEF').toUpperCase();
  return builtInType !== 'DEF' && Number(node.archiveMode ?? 0) !== 1;
}

// Derive visibility and hover lookup together. Changes to expanded keys never
// invalidate the full icon projection or the controlled lazy-load keys.
function collectVisibleRows(tree: RepositoryNode[], expanded: ReadonlySet<string>) {
  const visibleNodesLinear: RepositoryNode[] = [];
  const visibleNodesByKey = new Map<string, RepositoryNode>();
  let maxVisibleDepth = 0;
  function visit(nodes: RepositoryNode[], depth: number) {
    maxVisibleDepth = Math.max(maxVisibleDepth, depth);
    for (const node of nodes) {
      visibleNodesLinear.push(node);
      visibleNodesByKey.set(String(node.key || ''), node);
      if (Array.isArray(node.children) && node.children.length && String(node.type) !== 'file'
        && expanded.has(String(node.key))) visit(node.children, depth + 1);
    }
  }
  visit(tree, 0);
  return { visibleNodesLinear, visibleNodesByKey, maxVisibleDepth };
}

function projectDirectories(tree: RepositoryNode[], rawOpenKeys: ReadonlySet<string>) {
  const loadedKeys: string[] = [];
  const builtInFolders = new Map<string, RepositoryNode>();
  const patchNodes = (nodes: RepositoryNode[]): RepositoryNode[] => nodes.map(node => {
    const isRawFolder = isBuiltInFolderNode(node);
    if (isRawFolder) builtInFolders.set(node.key, node);
    const icon = String(node.type) === 'file'
      ? node.icon
      : <DirectoryNodeIcon nodeKey={String(node.key)} builtInType={node.builtInType} archiveMode={node.archiveMode} />;
    if (isRawFolder && !rawOpenKeys.has(node.key)) {
      return { ...node, icon, isLeaf: true, loaded: false, children: [] };
    }
    if (String(node.type) === 'dir' && node.loaded === true) loadedKeys.push(String(node.key));
    const children = node.children?.length ? patchNodes(node.children) : node.children;
    if (String(node.type) === 'file') return children === node.children ? node : { ...node, children };
    return { ...node, icon, isLeaf: isRawFolder ? false : node.isLeaf, children };
  });
  return { renderTreeData: patchNodes(tree), loadedKeys, builtInFolders };
}

type ExpansionProps = Pick<DirectoryTreeProps, 'expandedKeys' | 'onExpand' | 'onDoubleClick' | 'loadData'>
  & { treeData: RepositoryNode[] };

export function useDirectoryExpansion(
  { treeData, expandedKeys, onExpand, onDoubleClick, loadData }: ExpansionProps,
  treeDataRef: Readonly<MutableRefObject<RepositoryNode[]>>,
  expandedKeysRef: MutableRefObject<string[]>,
  t: Translate,
) {
  // 右键打开原始目录或定位内部节点时，临时显示其子树。
  const rawOpenAllowedKeysRef = useRef<Set<string>>(new Set());
  const [rawOpenVersion, setRawOpenVersion] = useState(0);
  const pendingRawDirectoryOpensRef = useRef(new Map<string, symbol>());
  const isRawOpenAllowed = (key?: string) => key !== undefined && rawOpenAllowedKeysRef.current.has(key);
  const allowRawOpen = useCallback((nodeKey: string) => {
    const allowedKeys = rawOpenAllowedKeysRef.current;
    if (allowedKeys.has(nodeKey)) return;
    allowedKeys.add(nodeKey);
    setRawOpenVersion(v => v + 1);
  }, []);

  const { renderTreeData, loadedKeys, builtInFolders } = useMemo(() => {
    void rawOpenVersion;
    return projectDirectories(treeData, rawOpenAllowedKeysRef.current);
  }, [rawOpenVersion, treeData]);
  const expandedDirectoryKeys = useMemo(() => new Set(expandedKeys.map(String)), [expandedKeys]);
  const rows = useMemo(() => collectVisibleRows(renderTreeData, expandedDirectoryKeys), [renderTreeData, expandedDirectoryKeys]);

  function retainRawDirectories(retain: (key: string) => boolean) {
    const rawKeys = rawOpenAllowedKeysRef.current;
    const rawCount = rawKeys.size;
    for (const key of rawKeys) {
      if (!retain(key)) rawKeys.delete(key);
    }
    if (rawKeys.size !== rawCount) {
      setRawOpenVersion(version => version + 1);
    }
    const pendingOpens = pendingRawDirectoryOpensRef.current;
    for (const key of pendingOpens.keys()) {
      if (!retain(key)) pendingOpens.delete(key);
    }
  }

  const applyTemporaryExpandedKeys = useCallback((keys: string[]) => {
    expandedKeysRef.current = keys;
    onExpand(keys);
  }, [expandedKeysRef, onExpand]);

  const collapseConfiguredDirectories = (targets: RepositoryNode[]) => {
    if (!targets.length || (!expandedKeysRef.current.length && !rawOpenAllowedKeysRef.current.size)) return;
    const tree = treeDataRef.current;
    const branches = resolveConfiguredBranches(tree, targets);
    targets.forEach((target, index) => {
      // 保留逐目录的展开回调。若回调同步替换树，后续目标按最新树读取。
      const current = tree === treeDataRef.current
        ? branches[index]
        : findNodeByKey(treeDataRef.current, target.key) ?? target;
      const collapseKeys = collectTreeBranchKeys([current], new Set([current.key]));
      let changed = false;
      for (const key of collapseKeys) {
        if (rawOpenAllowedKeysRef.current.delete(key)) changed = true;
      }
      if (changed) setRawOpenVersion(version => version + 1);
      const nextKeys = expandedKeysRef.current.filter(key => !collapseKeys.has(key));
      if (nextKeys.length !== expandedKeysRef.current.length) applyTemporaryExpandedKeys(nextKeys);
    });
  };

  function expandKey(key: string) {
    const current = expandedKeysRef.current;
    if (!current.includes(key)) applyTemporaryExpandedKeys(Array.from(new Set([...current, key])));
  }

  async function openRawDirectory(node: RepositoryNode | null, isScopeCurrent: () => boolean) {
    if (!node || String(node.type) === 'file') return;
    const pendingOpens = pendingRawDirectoryOpensRef.current;
    const request = Symbol();
    pendingOpens.set(node.key, request);
    const isCurrent = () => pendingOpens.get(node.key) === request && isScopeCurrent();
    try {
      const currentNode = findNodeByKey(treeDataRef.current, node.key) || node;
      await loadData?.(currentNode);
      if (!isCurrent()) return;
      allowRawOpen(node.key);
      expandKey(node.key);
      Toast.success(t('files.feedback.rawFolderOpened'));
    } catch (error) {
      if (!isCurrent()) return;
      runtimeLogger.error('打开原始目录失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.rawFolderFailed')));
    } finally {
      if (pendingOpens.get(node.key) === request) pendingOpens.delete(node.key);
    }
  }

  const handleLoadData: NonNullable<TreeProps['loadData']> = async node => {
    if (!loadData) return;
    if (isBuiltInFolderNode(node) && !isRawOpenAllowed(node?.key)) {
      return;
    }
    try {
      await loadData(node);
    } catch (error) {
      // Semi 只在加载 Promise 完成时清除转圈。加载状态仍由树数据决定，下次可重试。
      runtimeLogger.warn('展开目录失败:', error);
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(error, t, t('files.feedback.expandFailed')));
    }
  };

  // 懒加载展开修复：先触发 onDoubleClick 再展开
  const ensureLazyLoadThenExpand = (treeNode: RepositoryNode) => {
    if (isBuiltInFolderNode(treeNode) && !isRawOpenAllowed(treeNode.key)) {
      return;
    }
    try {
      const native = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
      onDoubleClick(native as unknown as React.MouseEvent, treeNode);
    } catch (err) {
      runtimeLogger.warn('onDoubleClick 触发懒加载失败（已忽略）：', err);
    }
    expandKey(treeNode.key);
  };

  const handleExpand: NonNullable<TreeProps['onExpand']> = (keys, { expanded, node }) => {
    const currentExpandedKeys = expandedKeysRef.current;
    if (!expanded && rawOpenAllowedKeysRef.current.delete(String(node.key))) {
      setRawOpenVersion(version => version + 1);
    }
    const blockedNewKeys = new Map<string, RepositoryNode>();
    for (const key of keys) {
      const folder = builtInFolders.get(key);
      if (folder && !isRawOpenAllowed(key) && !currentExpandedKeys.includes(key)) {
        blockedNewKeys.set(key, folder);
      }
    }
    if (blockedNewKeys.size) {
      // 只核对可能被拦截的新增键。重复键按投影树首次命中，包括折叠目录下的节点。
      for (const first of resolveConfiguredBranches(renderTreeData, Array.from(blockedNewKeys.values()))) {
        if (!isBuiltInFolderNode(first)) blockedNewKeys.delete(first.key);
      }
    }
    const filteredKeys = blockedNewKeys.size > 0
      ? keys.filter(key => !blockedNewKeys.has(key))
      : keys;

    if (blockedNewKeys.size > 0) {
      Toast.info(t('files.feedback.rawFolderRequired'));
    }

    applyTemporaryExpandedKeys(filteredKeys);
  };

  const handleTreeDoubleClick: NonNullable<TreeProps['onDoubleClick']> = (event, node) => {
    onDoubleClick(event, node);
  };

  return {
    ...rows, expandedDirectoryKeys, renderTreeData, loadedKeys,
    allowRawOpen, isRawOpenAllowed, retainRawDirectories, openRawDirectory, collapseConfiguredDirectories,
    handleLoadData, ensureLazyLoadThenExpand, applyTemporaryExpandedKeys, handleExpand, handleTreeDoubleClick,
  };
}
