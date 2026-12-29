import type { MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import { Button, Spin } from '@douyinfe/semi-ui';
import { ApiResponseError } from '@/service/request/api-error';
import { useGridMarquee } from '@/components/ui/use-grid-marquee';
import type { ListGridMode } from '@/components/ui/list-grid-switch';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton, ThemeInput } from '@/components/ui/theme-foundation';
import { DestinationFolderReceiptError } from '../../services/destination-folder';
import { mapAudioArchiveChildrenForDisplay } from '../../hooks/use-repository-tree/tree-utils';
import { getDirectoryBuiltInIcon, getFileNodeIconByParentBuiltInType } from '../../utils/file-node-icon';
import {
  buildPickerSelection,
  canSelectNode,
  PickerDirectoryNotFoundError,
  pickerErrorMessage,
  pickerNodeName,
  readPickerBranch,
  readPickerRoot,
  resolvePickerDirectory,
  resolvePickerStartPath,
  type LibraryNodePickerDisplayMode,
  type LibraryNodePickerSelection,
  type PickerBranch,
  type PickerDirectoryAddress,
  type PickerNode,
} from './model';
import { PickerGrid } from './PickerGrid';
import { PickerFolderForm, PickerHeader, PickerLibrarySelect, type PickerLibrary } from './PickerControls';
import { PICKER_ROW_HEIGHT, PickerBody, PickerModal } from './style';

export type {
  LibraryNodePickerDisplayMode,
  LibraryNodePickerNode,
  LibraryNodePickerSelection,
} from './model';

const workspacePickerReads = { readPickerBranch, readPickerRoot, resolvePickerStartPath };
export type LibraryNodePickerReads = typeof workspacePickerReads;

export interface LibraryNodePickerModalProps {
  reads?: LibraryNodePickerReads;
  getPopupContainer?: () => HTMLElement;
  selectionDisabledReason?: (selection: LibraryNodePickerSelection) => MessageKey | undefined;
  unavailableSubtreeId?: number;
  cancelText?: string;
  confirmText?: string;
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  destinationOptions?: React.ReactNode;
  footerStart?: React.ReactNode;
  displayMode: LibraryNodePickerDisplayMode;
  initialNodeId?: number | null;
  libraryId: number;
  pathNavigation?: {
    libraries: readonly PickerLibrary[];
    onLibrarySelect: (libraryId: number) => void;
    parsePath: (input: string) => PickerDirectoryAddress;
    deferTree?: boolean;
    checkingAccess?: boolean;
    onUnlock?: () => void;
    onCreateFolder?: (parentId: number, name: string) => Promise<number>;
    confirmationError?: string;
    confirming?: boolean;
  };
  title?: string;
  visible: boolean;
  onCancel: () => void;
  onConfirm: (selection: LibraryNodePickerSelection) => void;
}

type PickerRow = { node: PickerNode; depth: number; unavailable: boolean; fileIcon?: React.ReactNode };
type PickerSession = { pendingBranches: Map<number, Promise<PickerBranch>> };
type PathEdit = { draft: string; pending: boolean; error?: string };
type PendingLibraryPath = PickerDirectoryAddress & { draft: string; request: number; expectedId?: number };

const DEFAULT_TITLES: Record<LibraryNodePickerDisplayMode, MessageKey> = {
  folders: 'files.picker.pickFolder',
  files: 'files.picker.pickFile',
  all: 'files.picker.pickItem',
};

function LibraryNodePickerDialog({
  reads = workspacePickerReads,
  getPopupContainer,
  selectionDisabledReason,
  unavailableSubtreeId,
  cancelText,
  confirmText,
  confirmDisabled,
  confirmLoading,
  destinationOptions,
  footerStart,
  displayMode,
  initialNodeId = null,
  libraryId,
  onCancel,
  onConfirm,
  pathNavigation,
  title,
  visible,
}: LibraryNodePickerModalProps) {
  const { t } = useI18n();
  const rootLabel = t('files.picker.root');
  const [root, setRoot] = React.useState<PickerNode | null>(null);
  const [branches, setBranches] = React.useState(new Map<number, PickerBranch>());
  const [expandedIds, setExpandedIds] = React.useState(new Set<number>());
  const [selectedIds, setSelectedIds] = React.useState<number[]>([]);
  const selectedSet = React.useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const setSelectedId = React.useCallback((id: number | null) => setSelectedIds(id === null ? [] : [id]), []);
  const [focusedId, setFocusedId] = React.useState<number | null>(null);
  const [initialError, setInitialError] = React.useState('');
  const [retry, setRetry] = React.useState(0);
  const [viewMode, setViewMode] = React.useState<ListGridMode>('list');
  const [gridFolderId, setGridFolderId] = React.useState<number | null>(null);
  const [pathEdit, setPathEdit] = React.useState<PathEdit | null>(null);
  const [deferredAddress, setDeferredAddress] = React.useState<PickerDirectoryAddress | null>(null);
  const [editingFolder, setEditingFolder] = React.useState(false);
  const newFolderButtonRef = React.useRef<HTMLButtonElement>(null);
  const restoreFolderFocusRef = React.useRef(false);
  const focusNewFolderRef = React.useRef(false);
  const sessionRef = React.useRef<PickerSession | null>(null);
  const lastVisibleAddress = React.useRef<PickerDirectoryAddress | null>(null);
  const pathRequestRef = React.useRef(0);
  const pendingLibraryPathRef = React.useRef<PendingLibraryPath | null>(null);
  const pathDisplayRef = React.useRef<HTMLButtonElement | null>(null);
  const restorePathFocusRef = React.useRef(false);
  const treeRef = React.useRef<HTMLDivElement | null>(null);
  const focusGridEntryRef = React.useRef(false);
  const parentButtonRef = React.useRef<HTMLButtonElement>(null);
  const revealIdRef = React.useRef<number | null>(null);
  const previousRowsRef = React.useRef<PickerRow[]>([]);
  const rootInBreadcrumb = Boolean(pathNavigation);
  const deferTree = pathNavigation?.deferTree === true;
  const busy = Boolean(confirmLoading || pathNavigation?.confirming);
  const confirming = busy || editingFolder;
  const pathError = React.useCallback((error: unknown) => error instanceof PickerDirectoryNotFoundError
    ? t('files.picker.folderMissing', { name: error.segment }) : pickerErrorMessage(error), [t]);
  const checkingAccess = pathNavigation?.checkingAccess === true;

  React.useEffect(() => {
    setEditingFolder(false);
    focusNewFolderRef.current = false;
    setRoot(null);
    setGridFolderId(null);
    setBranches(new Map());
    setExpandedIds(new Set());
    setSelectedId(null);
    setFocusedId(null);
    setInitialError('');
    revealIdRef.current = null;
    focusGridEntryRef.current = false;
    if (!visible) {
      pendingLibraryPathRef.current = null;
      setPathEdit(null);
      return undefined;
    }

    const queuedPath = pendingLibraryPathRef.current;
    const requestedPath = queuedPath?.libraryId === libraryId ? queuedPath : null;
    const lastAddress = lastVisibleAddress.current;
    lastVisibleAddress.current = null;
    if (deferTree) {
      const saved = requestedPath ?? (lastAddress?.libraryId === libraryId
        ? { ...lastAddress, draft: '/' + lastAddress.segments.join('/'), request: pathRequestRef.current }
        : null);
      pendingLibraryPathRef.current = saved;
      setDeferredAddress(saved);
      setPathEdit(null);
      return undefined;
    }
    setDeferredAddress(null);
    setPathEdit(requestedPath ? { draft: requestedPath.draft, pending: true } : null);

    const session: PickerSession = { pendingBranches: new Map() };
    sessionRef.current = session;
    const isCurrent = () => sessionRef.current === session;

    void (async () => {
      try {
        const rootNode = await reads.readPickerRoot(libraryId);
        if (!isCurrent()) return;
        const rootId = rootNode.id;
        const path = await reads.resolvePickerStartPath(rootNode, requestedPath ? null : initialNodeId, displayMode, isCurrent);
        if (!isCurrent()) return;

        const nextBranches = new Map<number, PickerBranch>();
        const nextExpanded = new Set<number>();
        let target = rootNode;
        for (const [index, node] of path.entries()) {
          if (node.type !== 'dir') break;
          const branch = await reads.readPickerBranch(node.id, libraryId, displayMode);
          if (!isCurrent()) return;
          nextBranches.set(node.id, branch);
          nextExpanded.add(node.id);
          if (branch.state !== 'ready') break;
          const nextPathNode = path[index + 1];
          const nextChild = nextPathNode && branch.nodes.find(child => child.id === nextPathNode.id && child.type === nextPathNode.type);
          if (!nextChild) break;
          target = nextChild;
        }
        let nextPathError: string | undefined;
        if (requestedPath && nextBranches.get(rootId)?.state === 'ready') {
          const isRequestCurrent = () => isCurrent() && pathRequestRef.current === requestedPath.request;
          try {
            const resolved = await resolvePickerDirectory(rootNode, requestedPath.segments, async id => (
              nextBranches.get(id) ?? await reads.readPickerBranch(id, libraryId, displayMode)
            ), isRequestCurrent);
            if (resolved && isRequestCurrent()) {
              if (requestedPath.expectedId && requestedPath.expectedId !== resolved.target.id) {
                throw new Error(t('files.picker.folderChanged'));
              }
              target = resolved.target;
              for (const [id, branch] of resolved.reads) nextBranches.set(id, branch);
              for (const id of resolved.expanded) nextExpanded.add(id);
            }
          } catch (error) {
            nextPathError = pathError(error);
          }
          if (!isCurrent()) return;
          if (isRequestCurrent()) {
            pendingLibraryPathRef.current = null;
            setPathEdit(nextPathError ? { draft: requestedPath.draft, pending: false, error: nextPathError } : null);
          }
        }
        setBranches(nextBranches);
        setExpandedIds(nextExpanded);
        setSelectedId(!nextPathError && canSelectNode(target, displayMode) && (displayMode === 'folders' || target.id !== rootId)
          ? target.id
          : null);
        setGridFolderId(target.parentId || rootId);
        setFocusedId(target.id);
        revealIdRef.current = target.id;
        setRoot(rootNode);
      } catch (error) {
        if (isCurrent()) setInitialError(pickerErrorMessage(error));
      }
    })();

    return () => {
      sessionRef.current = null;
    };
  }, [deferTree, displayMode, initialNodeId, libraryId, pathError, reads, retry, setSelectedId, t, visible]);

  function readBranch(session: PickerSession, nodeId: number) {
    const pending = session.pendingBranches.get(nodeId);
    if (pending) return pending;
    const request = reads.readPickerBranch(nodeId, libraryId, displayMode)
      .finally(() => session.pendingBranches.delete(nodeId));
    session.pendingBranches.set(nodeId, request);
    return request;
  }

  async function loadBranch(nodeId: number) {
    const session = sessionRef.current;
    if (!session) return;
    setBranches(previous => new Map(previous).set(nodeId, { state: 'loading' }));
    const branch = await readBranch(session, nodeId);
    if (sessionRef.current === session) {
      setBranches(previous => new Map(previous).set(nodeId, branch));
    }
  }

  const { rows, nodesById } = React.useMemo(() => {
    const rows: PickerRow[] = [];
    const nodesById = new Map<number, PickerNode>();
    function visit(node: PickerNode, depth: number, insideUnavailableSubtree: boolean, fileIcon?: React.ReactNode) {
      if (nodesById.has(node.id)) return;
      nodesById.set(node.id, node);
      const unavailable = insideUnavailableSubtree || node.id === unavailableSubtreeId;
      if (!rootInBreadcrumb || node.id !== root?.id) rows.push({ node, depth, fileIcon, unavailable });
      const branch = branches.get(node.id);
      if (expandedIds.has(node.id) && branch?.state === 'ready') {
        const children = mapAudioArchiveChildrenForDisplay(branch.nodes, node, { showAllSubtitles: true });
        for (const { item, options } of children) {
          const childIcon = item.type === 'file'
            ? getFileNodeIconByParentBuiltInType(item.ext, node.builtInType, node.archiveMode, item.name, {
              hasAudioSubtitle: options?.audioArchiveHasSubtitle,
              audioArchiveSubtitle: options?.audioArchiveSubtitle,
              mimeType: item.mimeType,
            })
            : undefined;
          visit(item, depth + 1, unavailable, childIcon);
        }
      }
    }
    if (root?.libraryId === libraryId && !deferTree) visit(root, rootInBreadcrumb ? -1 : 0, false);
    return { rows, nodesById };
  }, [branches, deferTree, expandedIds, libraryId, root, rootInBreadcrumb, unavailableSubtreeId]);

  const gridFolder = gridFolderId === null ? root : nodesById.get(gridFolderId) ?? root;
  const gridBranch = gridFolder && branches.get(gridFolder.id);
  const gridRows = React.useMemo(() => viewMode === 'grid' && gridFolder
    ? rows.filter(row => row.node.parentId === gridFolder.id)
    : [], [rows, gridFolder, viewMode]);
  const marquee = useGridMarquee(visible && viewMode === 'grid' && !deferTree && !confirming
    ? JSON.stringify([libraryId, gridFolder?.id]) : null, selectedIds.map(String), keys => {
    setSelectedIds(keys.map(Number));
    setFocusedId(keys.length ? Number(keys[keys.length - 1]) : null);
  });
  const selectedNode = selectedId === null ? undefined : nodesById.get(selectedId);
  const selection = selectedNode && canSelectNode(selectedNode, displayMode)
    ? buildPickerSelection(selectedNode, nodesById)
    : null;
  const selectedDirectoryPath = selection?.node.type === 'dir' ? selection.pathLabel : undefined;
  React.useLayoutEffect(() => {
    if (rootInBreadcrumb && selectedDirectoryPath) {
      lastVisibleAddress.current = { libraryId, segments: selectedDirectoryPath.split('/').filter(Boolean) };
    }
  }, [libraryId, rootInBreadcrumb, selectedDirectoryPath]);

  const breadcrumbTarget = selection ?? ((viewMode === 'grid' || selectedIds.length > 1) && gridFolder ? buildPickerSelection(gridFolder, nodesById) : null);
  const parentFolder = gridFolder ? nodesById.get(gridFolder.parentId) : undefined;
  const selectionBlocker = selection && (selectionDisabledReason?.(selection) ?? (
    unavailableSubtreeId !== undefined && selection.breadcrumb.some(crumb => crumb.id === unavailableSubtreeId)
      ? 'files.picker.notDestination' : undefined
  ));
  const disabledReason = selectedIds.length > 1
    ? t('files.picker.selectOne', { count: selectedIds.length }) : selectionBlocker && t(selectionBlocker);
  const rootBranch = root?.libraryId === libraryId ? branches.get(root.id) : undefined;
  const pathReady = !checkingAccess && (deferTree || root?.libraryId === libraryId && rootBranch?.state === 'ready');
  const deferredSegments = deferredAddress?.libraryId === libraryId ? deferredAddress.segments : [];
  const selectionPath = deferTree ? `/${deferredSegments.join('/')}` : breadcrumbTarget?.pathLabel ?? '/';
  const selectionReady = visible && !checkingAccess && !confirming && !pathEdit && !deferTree
    && selection && rootBranch?.state === 'ready';
  const confirmable = selectionReady && !confirmDisabled && !selectionBlocker;
  const createFolder = displayMode === 'folders' && pathNavigation?.onCreateFolder;
  const canCreateFolder = selectionReady && selection?.node.type === 'dir'
    && (!selectionBlocker || selectionBlocker === 'files.picker.alreadyAtDestination')
    && branches.get(selection.node.id)?.state !== 'loading';
  const pathInput = pathEdit?.draft ?? selectionPath;

  function beginPathEdit() {
    if (!confirming && pathReady) setPathEdit({ draft: selectionPath, pending: false });
  }

  function closePathEdit() {
    const request = ++pathRequestRef.current;
    pendingLibraryPathRef.current = deferTree && deferredAddress?.libraryId === libraryId
      ? { ...deferredAddress, draft: selectionPath, request } : null;
    restorePathFocusRef.current = true;
    setPathEdit(null);
  }

  React.useLayoutEffect(() => {
    if (!pathEdit && restorePathFocusRef.current) {
      restorePathFocusRef.current = false;
      pathDisplayRef.current?.focus();
    }
  }, [pathEdit]);

  async function locatePath(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const session = sessionRef.current;
    if (!pathNavigation || confirming) return;
    const request = ++pathRequestRef.current;
    const isCurrent = () => sessionRef.current === session && pathRequestRef.current === request;
    setPathEdit({ draft: pathInput, pending: true });

    try {
      const address = pathNavigation.parsePath(pathInput);
      if (address.libraryId !== libraryId) {
        pendingLibraryPathRef.current = { ...address, draft: pathInput, request };
        restorePathFocusRef.current = true;
        pathNavigation.onLibrarySelect(address.libraryId);
        return;
      }
      if (deferTree) {
        pendingLibraryPathRef.current = { ...address, draft: pathInput, request };
        setDeferredAddress(address);
        restorePathFocusRef.current = true;
        setPathEdit(null);
        return;
      }
      if (!root || !session || root.libraryId !== libraryId) throw new Error('正在读取目录');
      const resolved = await resolvePickerDirectory(root, address.segments, id => {
        const cached = branches.get(id);
        return cached?.state === 'ready' ? Promise.resolve(cached) : readBranch(session, id);
      }, isCurrent);
      if (!resolved || !isCurrent()) return;
      const { target, reads, expanded } = resolved;
      revealIdRef.current = target.id;
      setBranches(previous => new Map([...previous, ...reads]));
      setExpandedIds(previous => new Set([...previous, ...expanded]));
      setGridFolderId(target.parentId || root.id);
      setSelectedId(target.id);
      setFocusedId(target.id);
      closePathEdit();
    } catch (error) {
      if (isCurrent()) setPathEdit({ draft: pathInput, pending: false, error: pathError(error) });
    }
  }

  React.useLayoutEffect(() => {
    if (!editingFolder && restoreFolderFocusRef.current) {
      restoreFolderFocusRef.current = false;
      newFolderButtonRef.current?.focus();
    }
  }, [editingFolder]);

  function requireFolderRefresh(message: string) {
    setEditingFolder(false);
    setRoot(null);
    setSelectedId(null);
    setInitialError(message);
  }

  async function createSelectedChild(name: string) {
    const session = sessionRef.current;
    if (!session || !editingFolder || !createFolder || !selection) return;
    const parentId = selection.node.id;
    let id: number;
    try {
      id = await createFolder(parentId, name);
    } catch (error) {
      if (sessionRef.current !== session) return;
      if (error instanceof ApiResponseError && error.status === 404) {
        requireFolderRefresh(t('files.picker.parentUnavailable'));
      } else if (error instanceof DestinationFolderReceiptError) {
        requireFolderRefresh(t('files.picker.creationUnconfirmed'));
      } else {
        throw error;
      }
      return;
    }
    if (sessionRef.current !== session) return;
    // Reload the exact parent. Never resubmit a successful write if the listing is stale.
    const branch = await reads.readPickerBranch(parentId, libraryId, displayMode).catch(() => null);
    if (sessionRef.current !== session) return;
    if (branch?.state !== 'ready' || !branch.nodes.some(node => node.id === id && node.type === 'dir')) {
      const segments = [...selection.breadcrumb.slice(1).map(crumb => crumb.name), name];
      pendingLibraryPathRef.current = {
        libraryId, segments, draft: '/' + segments.join('/'), request: ++pathRequestRef.current, expectedId: id,
      };
      requireFolderRefresh(t('files.picker.folderCreatedRefresh'));
      return;
    }
    setEditingFolder(false);
    focusNewFolderRef.current = true;
    revealIdRef.current = id;
    setBranches(previous => new Map(previous).set(parentId, branch));
    setExpandedIds(previous => new Set(previous).add(parentId));
    setGridFolderId(parentId);
    setSelectedId(id);
    setFocusedId(id);
  }

  function getRowElement(id: number) {
    return treeRef.current?.querySelector<HTMLElement>(`[data-picker-node-id="${id}"]`);
  }

  React.useLayoutEffect(() => {
    const revealId = revealIdRef.current;
    if (!visible || !root || revealId === null) return;
    if (rootInBreadcrumb && revealId === root.id) {
      if (treeRef.current) treeRef.current.scrollTop = 0;
    } else {
      const element = getRowElement(revealId);
      if (focusNewFolderRef.current) element?.focus();
      focusNewFolderRef.current = false;
      element?.scrollIntoView?.({ block: 'nearest' });
    }
    revealIdRef.current = null;
  }, [root, rootInBreadcrumb, rows, viewMode, visible]);

  React.useLayoutEffect(() => {
    const previous = previousRowsRef.current;
    previousRowsRef.current = visible && viewMode === 'list' ? rows : [];
    const tree = treeRef.current;
    if (!visible || viewMode !== 'list' || !tree || previous.length === 0 || rows.length === 0
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    const oldIndices = new Map(previous.map(({ node }, index) => [node.id, index]));
    const first = Math.max(0, Math.floor(tree.scrollTop / PICKER_ROW_HEIGHT) - 1);
    const last = Math.min(rows.length, Math.ceil((tree.scrollTop + tree.clientHeight) / PICKER_ROW_HEIGHT) + 1);
    const maxDistance = PICKER_ROW_HEIGHT * 2;
    const animations: Animation[] = [];
    for (let index = first; index < last; index += 1) {
      const oldIndex = oldIndices.get(rows[index].node.id);
      const element = tree.children.item(index);
      if (!element?.animate || oldIndex === index) continue;
      const offset = oldIndex === undefined ? -4 : (oldIndex - index) * PICKER_ROW_HEIGHT;
      const distance = Math.max(-maxDistance, Math.min(maxDistance, offset));
      animations.push(element.animate(
        [{ transform: `translateY(${distance}px)`, opacity: oldIndex === undefined ? 0.4 : 1 }, { transform: 'translateY(0)', opacity: 1 }],
        { duration: 160, easing: 'ease-out' },
      ));
    }
    return () => animations.forEach(animation => animation.cancel());
  }, [rows, viewMode, visible]);

  function focusRow(node: PickerNode, select: boolean) {
    if (confirming) return;
    setFocusedId(node.id);
    if (select) {
      setGridFolderId(node.parentId || node.id);
      pathRequestRef.current += 1;
      setPathEdit(null);
      setSelectedId(canSelectNode(node, displayMode) ? node.id : null);
    }
    if (rootInBreadcrumb && node.id === root?.id) pathDisplayRef.current?.focus();
    else getRowElement(node.id)?.focus();
  }

  function setBranchExpanded(node: PickerNode, expanded: boolean) {
    if (confirming || node.type !== 'dir') return;
    const branch = branches.get(node.id);
    if (branch?.state === 'ready' && branch.nodes.length === 0) return;
    setExpandedIds(previous => {
      const next = new Set(previous);
      if (expanded) next.add(node.id);
      else next.delete(node.id);
      return next;
    });
    if (expanded && (!branch || branch.state === 'error')) void loadBranch(node.id);
    if (!expanded && gridFolder && buildPickerSelection(gridFolder, nodesById).breadcrumb.some(crumb => crumb.id === node.id)) {
      setGridFolderId(node.parentId || node.id);
    }
    if (!expanded && selection?.breadcrumb.slice(0, -1).some(crumb => crumb.id === node.id)) {
      setSelectedId(canSelectNode(node, displayMode) ? node.id : null);
    }
  }

  function openGridFolder(node: PickerNode) {
    if (confirming || node.type !== 'dir') return;
    focusRow(node, true);
    setGridFolderId(node.id);
    setBranchExpanded(node, true);
    if (treeRef.current) {
      focusGridEntryRef.current = true;
      treeRef.current.scrollTop = 0;
      treeRef.current.focus();
    }
  }

  React.useLayoutEffect(() => {
    if (!focusGridEntryRef.current || gridBranch?.state === 'loading' || !gridBranch) return;
    focusGridEntryRef.current = false;
    const host = treeRef.current;
    if (!host || host.ownerDocument.activeElement !== host) return;
    const entry = host.querySelector<HTMLElement>('[data-picker-node-id][tabindex="0"], button');
    (entry ?? parentButtonRef.current ?? pathDisplayRef.current)?.focus();
  }, [gridFolder, gridBranch]);

  function changeView(mode: ListGridMode) {
    if (mode === viewMode) return;
    if (mode === 'grid' && gridFolder && !expandedIds.has(gridFolder.id)) setBranchExpanded(gridFolder, true);
    revealIdRef.current = selectedId ?? focusedId;
    setViewMode(mode);
  }

  function toggleBranch(node: PickerNode) {
    setBranchExpanded(node, !expandedIds.has(node.id) || branches.get(node.id)?.state === 'error');
  }

  function handleRowKeyDown(event: React.KeyboardEvent<HTMLDivElement>, row: PickerRow, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { node } = row;
    const branch = branches.get(node.id);
    const expanded = expandedIds.has(node.id) && (branch?.state !== 'ready' || branch.nodes.length > 0);
    let target: PickerNode | undefined;
    switch (event.key) {
      case 'ArrowUp': target = rows[index - 1]?.node; break;
      case 'ArrowDown': target = rows[index + 1]?.node; break;
      case 'Home': target = rows[0]?.node; break;
      case 'End': target = rows.at(-1)?.node; break;
      case 'ArrowLeft':
        if (expanded) setBranchExpanded(node, false);
        else target = nodesById.get(node.parentId);
        break;
      case 'ArrowRight':
        if (expanded && rows[index + 1]?.node.parentId === node.id) target = rows[index + 1].node;
        else setBranchExpanded(node, true);
        break;
      case 'Enter':
        if (node.type === 'dir' && (!expandedIds.has(node.id) || branch?.state === 'error')) {
          setBranchExpanded(node, true);
        } else {
          focusRow(node, true);
        }
        break;
      case ' ': focusRow(node, true); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (target) focusRow(target, true);
  }

  function renderContents() {
    if (deferTree) {
      return (
        <div className="picker-status" role="status">
          {checkingAccess ? t('files.picker.waitAccess') : (
            <ThemeButton type="button" aria-label={t('files.picker.unlock')} onClick={pathNavigation?.onUnlock}
              disabled={confirming || !!pathEdit || !pathNavigation?.onUnlock} aria-busy={busy}>
              <OutlineIcon name="lock" variant="rounded" inheritColor />
              {t(busy ? 'files.picker.unlocking' : 'files.picker.unlock')}
            </ThemeButton>
          )}
        </div>
      );
    }
    if (!root || root.libraryId !== libraryId || (rootInBreadcrumb && rootBranch?.state === 'error')) {
      const error = initialError || (rootBranch?.state === 'error' && rootBranch.message);
      return (
        <div className="picker-status" role={error ? 'alert' : 'status'}>
          {error ? <>
            <span>{error}</span>
            <ThemeButton onClick={() => setRetry(value => value + 1)}>{t('common.retry')}</ThemeButton>
          </> : <Spin aria-label={t('files.picker.loading')} />}
        </div>
      );
    }
    if (viewMode === 'grid' && gridFolder) {
      return (
        <div className="picker-tree" {...(editingFolder ? { inert: '' } : {})} ref={treeRef} tabIndex={-1} onPointerDown={marquee.onPointerDown} onDragStart={event => event.preventDefault()}>
          <PickerGrid rows={gridRows} selectedIds={marquee.visibleKeys} focusedId={focusedId}
            displayMode={displayMode} label={title ?? t(DEFAULT_TITLES[displayMode])} branch={gridBranch} onRetry={() => void loadBranch(gridFolder.id)}
            onFocusNode={setFocusedId} onSelect={node => focusRow(node, true)} onOpenFolder={openGridFolder} />
          {marquee.box}
        </div>
      );
    }
    return (
      <div className="picker-tree" {...(editingFolder ? { inert: '' } : {})} role="tree" aria-multiselectable={selectedIds.length > 1 || undefined} aria-label={title} ref={treeRef}>
        {rows.map((row, index) => {
          const { node, depth } = row;
          const name = node.id === root.id ? rootLabel : pickerNodeName(node);
          const branch = branches.get(node.id);
          const expandable = node.type === 'dir' && (branch?.state !== 'ready' || branch.nodes.length > 0);
          const expanded = expandable && expandedIds.has(node.id);
          const selectable = canSelectNode(node, displayMode);
          const selected = selectable && selectedSet.has(node.id);
          const branchError = branch?.state === 'error' ? branch.message : '';
          const loading = branch?.state === 'loading';
          const disclosureLabel = branchError ? t('files.picker.retryBranch', { name }) : t(expanded ? 'files.picker.collapse' : 'files.picker.expand', { name });
          return (
            <div
              key={node.id}
              role="treeitem"
              aria-label={name}
              aria-level={depth + 1}
              aria-expanded={expandable ? expanded : undefined}
              aria-selected={selectable ? selected : undefined}
              aria-disabled={row.unavailable || undefined}
              title={row.unavailable ? t('files.picker.notDestination') : undefined}
              aria-busy={loading || undefined}
              className={`picker-row${selected ? ' is-selected' : ''}`}
              data-picker-node-id={node.id}
              tabIndex={focusedId === node.id || (rootInBreadcrumb && focusedId === root.id && index === 0) ? 0 : -1}
              style={{ '--picker-depth': depth } as React.CSSProperties}
              onClick={() => focusRow(node, true)}
              onDoubleClick={() => toggleBranch(node)}
              onFocus={() => setFocusedId(node.id)}
              onKeyDown={event => handleRowKeyDown(event, row, index)}
            >
              {expandable ? (
                <button
                  type="button"
                  className="picker-disclosure"
                  data-expanded={expanded}
                  tabIndex={-1}
                  aria-label={disclosureLabel}
                  aria-disabled={row.unavailable ? false : undefined}
                  title={branchError || disclosureLabel}
                  onClick={event => {
                    event.stopPropagation();
                    focusRow(node, false);
                    toggleBranch(node);
                  }}
                  onDoubleClick={event => event.stopPropagation()}
                >
                  {loading ? (
                    <span className="picker-branch-state"><Spin size="small" /></span>
                  ) : branchError ? (
                    <span className="picker-branch-state" data-error="true"><OutlineIcon name="alert" inheritColor /></span>
                  ) : <IconChevronRightStroked className="picker-disclosure-glyph" aria-hidden="true" />}
                </button>
              ) : <span className="picker-disclosure" aria-hidden="true" />}
              <span className="picker-icon" aria-hidden="true">
                {node.type === 'dir'
                  ? getDirectoryBuiltInIcon(node.builtInType, node.archiveMode, expanded) ?? getDirectoryBuiltInIcon(undefined, undefined, expanded)
                  : row.fileIcon}
              </span>
              <span className="picker-name" title={name}>{name}</span>
            </div>
          );
        })}
        {rootInBreadcrumb && rows.length === 0 && <div className="picker-status" role="status">{t('files.picker.noFolders')}</div>}
      </div>
    );
  }

  const confirm = () => {
    if (confirmable && selection) onConfirm(selection);
  };

  return (
    <PickerModal
      {...(getPopupContainer && { getPopupContainer })}
      centered
      closeOnEsc={!editingFolder && !pathEdit}
      title={<PickerHeader title={title ?? t(DEFAULT_TITLES[displayMode])} mode={viewMode} onModeChange={changeView} disabled={confirming} />}
      visible={visible}
      width={700}
      style={{ maxWidth: 'calc(100vw - 32px)' }}
      okText={confirmText ?? t('files.picker.confirm')}
      cancelText={cancelText ?? t('common.cancel')}
      okButtonProps={{ disabled: !confirmable, loading: busy && !deferTree }}
      onCancel={onCancel}
      onOk={confirm}
      {...(footerStart && { footer: (
        <div className="picker-footer">
          <div className="picker-footer-start">{footerStart}</div>
          <div className="picker-footer-actions">
            <Button type="tertiary" onClick={onCancel}>{cancelText ?? t('common.cancel')}</Button>
            <Button type="primary" theme="solid" disabled={!confirmable} loading={busy && !deferTree} onClick={confirm}>
              {confirmText ?? t('files.picker.confirm')}
            </Button>
          </div>
        </div>
      ) })}
    >
      <PickerBody $hasPathNavigation={rootInBreadcrumb}>
        <div className="picker-location">
          {viewMode === 'grid' && parentFolder && !deferTree && !pathEdit && (
            <button ref={parentButtonRef} type="button" className="picker-crumb" aria-label={t('files.picker.parent')} title={t('files.picker.parent')}
              disabled={confirming} onClick={() => openGridFolder(parentFolder)}>
              <OutlineIcon name="chevron-left" inheritColor />
            </button>
          )}
          {pathNavigation ? (
            <>
              <PickerLibrarySelect libraries={pathNavigation.libraries} value={libraryId} disabled={confirming}
                onChange={id => {
                  pathRequestRef.current += 1;
                  pendingLibraryPathRef.current = null;
                  setPathEdit(null);
                  pathNavigation.onLibrarySelect(id);
                }}
              />
              {pathEdit ? (
                <form className="picker-path-entry" onSubmit={event => void locatePath(event)}>
                  <ThemeInput
                    aria-label={t('files.picker.targetPath')}
                    aria-invalid={Boolean(pathEdit.error)}
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={t('files.picker.pathPlaceholder')}
                    value={pathInput}
                    disabled={confirming || !pathReady}
                    onChange={event => {
                      pathRequestRef.current += 1;
                      pendingLibraryPathRef.current = null;
                      setPathEdit({ draft: event.currentTarget.value, pending: false });
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === 'Escape') event.stopPropagation();
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        closePathEdit();
                      }
                    }}
                  />
                  <ThemeButton type="submit" disabled={pathEdit.pending || confirming || !pathReady}>
                    {pathEdit.pending ? t('files.picker.locating') : t('files.picker.locate')}
                  </ThemeButton>
                </form>
              ) : (
                <div className="picker-relative-path">
                  {selection && selectionPath !== '/' && root && (
                    <button className="picker-path-root" disabled={confirming} type="button" aria-label={t('files.picker.selectRoot')} title={t('files.picker.selectRoot')} onClick={() => viewMode === 'grid' ? openGridFolder(root) : focusRow(root, true)}>/</button>
                  )}
                  <button
                    ref={pathDisplayRef}
                    className="picker-path-display"
                    type="button"
                    aria-label={t('files.picker.editPath')}
                    title={t('files.picker.editPathTitle', { path: selectionPath })}
                    disabled={confirming || !pathReady}
                    onDoubleClick={beginPathEdit}
                    onKeyDown={event => {
                      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'F2') return;
                      event.preventDefault();
                      event.stopPropagation();
                      beginPathEdit();
                    }}
                  >{selection && selectionPath !== '/' ? selectionPath.slice(1) : selectionPath}</button>
                </div>
              )}
            </>
          ) : (
            <nav className="picker-path" aria-label={t('files.picker.selectedPath')} title={breadcrumbTarget?.pathLabel}>
            {breadcrumbTarget ? breadcrumbTarget.breadcrumb.map((crumb, index) => {
              const ancestor = nodesById.get(crumb.id);
              const current = crumb.id === breadcrumbTarget.node.id;
              const name = crumb.id === root?.id ? rootLabel : ancestor ? pickerNodeName(ancestor) : crumb.name;
              return (
                <React.Fragment key={crumb.id}>
                  {index > 0 && <IconChevronRightStroked className="picker-crumb-separator" aria-hidden="true" />}
                  {current ? (
                    <span className="picker-crumb picker-crumb-current" aria-current="location">{name}</span>
                  ) : ancestor && (viewMode === 'grid' || canSelectNode(ancestor, displayMode)) ? (
                    <button type="button" className="picker-crumb" onClick={() => viewMode === 'grid' ? openGridFolder(ancestor) : focusRow(ancestor, true)}>{name}</button>
                  ) : (
                    <span className="picker-crumb">{name}</span>
                  )}
                </React.Fragment>
              );
            }) : <span className="picker-crumb">{t('files.picker.noSelection')}</span>}
            </nav>
          )}
          {disabledReason && !pathEdit && <span className="picker-reason" role="status" title={disabledReason}>{disabledReason}</span>}
          {createFolder && !deferTree && (
            <ThemeButton type="button" $variant="quiet" className="picker-add-folder" ref={newFolderButtonRef}
              aria-label={t('files.menu.newFolder')} title={t('files.picker.newFolderIn', { path: selectionPath })}
              disabled={!canCreateFolder} onClick={() => { if (canCreateFolder) setEditingFolder(true); }}>
              <OutlineIcon name="folder-plus" variant="rounded" inheritColor />
            </ThemeButton>
          )}
        </div>
        {editingFolder && selection && !deferTree && (
          <PickerFolderForm onCreate={createSelectedChild} onCancel={() => {
            restoreFolderFocusRef.current = true;
            setEditingFolder(false);
          }} />
        )}
        {pathEdit?.error && <div className="picker-path-error" role="alert">{pathEdit.error}</div>}
        {pathNavigation?.confirmationError && <div className="picker-path-error" role="alert">{pathNavigation.confirmationError}</div>}
        {renderContents()}
      </PickerBody>
      {destinationOptions}
    </PickerModal>
  );
}

export default function LibraryNodePickerModal(props: LibraryNodePickerModalProps) {
  return <LibraryNodePickerDialog key={props.pathNavigation ? 'transfer' : props.libraryId} {...props} />;
}
