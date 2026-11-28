import React from 'react';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import { Spin } from '@douyinfe/semi-ui';
import { CompactModal } from '@/components/ui/compact-modal';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { getLibraryRootNodeId } from '../../services/file.api';
import { mapAudioArchiveChildrenForDisplay } from '../../hooks/use-repository-tree/tree-utils';
import { getDirectoryBuiltInIcon, getFileNodeIconByParentBuiltInType } from '../../utils/file-node-icon';
import {
  buildPickerSelection,
  canSelectNode,
  pickerErrorMessage,
  pickerNodeName,
  readPickerBranch,
  resolvePickerStartPath,
  type LibraryNodePickerDisplayMode,
  type LibraryNodePickerSelection,
  type PickerBranch,
  type PickerNode,
} from './model';
import { PICKER_ROW_HEIGHT, PickerBody } from './style';

export type {
  LibraryNodePickerDisplayMode,
  LibraryNodePickerNode,
  LibraryNodePickerSelection,
} from './model';

export interface LibraryNodePickerModalProps {
  cancelText?: string;
  confirmText?: string;
  displayMode: LibraryNodePickerDisplayMode;
  initialNodeId?: number | null;
  libraryId: number;
  title?: string;
  visible: boolean;
  onCancel: () => void;
  onConfirm: (selection: LibraryNodePickerSelection) => void;
}

type PickerRow = { node: PickerNode; depth: number; fileIcon?: React.ReactNode };
type PickerSession = { pendingBranches: Set<number> };

const ROOT_LABEL = '资料库根目录';
const DEFAULT_TITLES: Record<LibraryNodePickerDisplayMode, string> = {
  folders: '选择目录',
  files: '选择文件',
  all: '选择节点',
};

function LibraryNodePickerDialog({
  cancelText = '取消',
  confirmText = '确认',
  displayMode,
  initialNodeId = null,
  libraryId,
  onCancel,
  onConfirm,
  title = DEFAULT_TITLES[displayMode],
  visible,
}: LibraryNodePickerModalProps) {
  const [root, setRoot] = React.useState<PickerNode | null>(null);
  const [branches, setBranches] = React.useState(new Map<number, PickerBranch>());
  const [expandedIds, setExpandedIds] = React.useState(new Set<number>());
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [focusedId, setFocusedId] = React.useState<number | null>(null);
  const [initialError, setInitialError] = React.useState('');
  const [retry, setRetry] = React.useState(0);
  const sessionRef = React.useRef<PickerSession | null>(null);
  const treeRef = React.useRef<HTMLDivElement | null>(null);
  const revealIdRef = React.useRef<number | null>(null);
  const previousRowsRef = React.useRef<PickerRow[]>([]);

  React.useEffect(() => {
    setRoot(null);
    setBranches(new Map());
    setExpandedIds(new Set());
    setSelectedId(null);
    setFocusedId(null);
    setInitialError('');
    revealIdRef.current = null;
    if (!visible) return undefined;

    const session: PickerSession = { pendingBranches: new Set() };
    sessionRef.current = session;
    const isCurrent = () => sessionRef.current === session;

    void (async () => {
      try {
        const rootId = await getLibraryRootNodeId(libraryId);
        if (!isCurrent()) return;
        if (!Number.isSafeInteger(rootId) || rootId <= 0) throw new Error('未找到资料库根目录');
        const rootNode: PickerNode = { id: rootId, libraryId, name: 'root', parentId: 0, type: 'dir' };
        const path = await resolvePickerStartPath(rootNode, initialNodeId, displayMode, isCurrent);
        if (!isCurrent()) return;

        const nextBranches = new Map<number, PickerBranch>();
        const nextExpanded = new Set<number>();
        let target = rootNode;
        for (const [index, node] of path.entries()) {
          if (node.type !== 'dir') break;
          const branch = await readPickerBranch(node.id, libraryId, displayMode);
          if (!isCurrent()) return;
          nextBranches.set(node.id, branch);
          nextExpanded.add(node.id);
          if (branch.state !== 'ready') break;
          const nextPathNode = path[index + 1];
          const nextChild = nextPathNode && branch.nodes.find(child => child.id === nextPathNode.id && child.type === nextPathNode.type);
          if (!nextChild) break;
          target = nextChild;
        }
        setBranches(nextBranches);
        setExpandedIds(nextExpanded);
        setSelectedId(canSelectNode(target, displayMode) && (displayMode === 'folders' || target.id !== rootId)
          ? target.id
          : null);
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
  }, [displayMode, initialNodeId, libraryId, retry, visible]);

  async function loadBranch(nodeId: number) {
    const session = sessionRef.current;
    if (!session || session.pendingBranches.has(nodeId)) return;
    session.pendingBranches.add(nodeId);
    setBranches(previous => new Map(previous).set(nodeId, { state: 'loading' }));
    const branch = await readPickerBranch(nodeId, libraryId, displayMode);
    session.pendingBranches.delete(nodeId);
    if (sessionRef.current === session) {
      setBranches(previous => new Map(previous).set(nodeId, branch));
    }
  }

  const { rows, nodesById } = React.useMemo(() => {
    const rows: PickerRow[] = [];
    const nodesById = new Map<number, PickerNode>();
    function visit(node: PickerNode, depth: number, fileIcon?: React.ReactNode) {
      if (nodesById.has(node.id)) return;
      nodesById.set(node.id, node);
      rows.push({ node, depth, fileIcon });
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
          visit(item, depth + 1, childIcon);
        }
      }
    }
    if (root) visit(root, 0);
    return { rows, nodesById };
  }, [branches, expandedIds, root]);

  const selectedNode = selectedId === null ? undefined : nodesById.get(selectedId);
  const selection = selectedNode && canSelectNode(selectedNode, displayMode)
    ? buildPickerSelection(selectedNode, nodesById)
    : null;
  const confirmable = visible && selection && root && branches.get(root.id)?.state === 'ready';

  function getRowElement(id: number) {
    return treeRef.current?.querySelector<HTMLElement>(`[data-picker-node-id="${id}"]`);
  }

  React.useLayoutEffect(() => {
    const revealId = revealIdRef.current;
    if (!visible || !root || revealId === null) return;
    getRowElement(revealId)?.scrollIntoView?.({ block: 'nearest' });
    revealIdRef.current = null;
  }, [root, visible]);

  React.useLayoutEffect(() => {
    const previous = previousRowsRef.current;
    previousRowsRef.current = visible ? rows : [];
    const tree = treeRef.current;
    if (!visible || !tree || previous.length === 0 || rows.length === 0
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
  }, [rows, visible]);

  function focusRow(node: PickerNode, select: boolean) {
    setFocusedId(node.id);
    if (select) setSelectedId(canSelectNode(node, displayMode) ? node.id : null);
    getRowElement(node.id)?.focus();
  }

  function setBranchExpanded(node: PickerNode, expanded: boolean) {
    if (node.type !== 'dir') return;
    const branch = branches.get(node.id);
    if (branch?.state === 'ready' && branch.nodes.length === 0) return;
    setExpandedIds(previous => {
      const next = new Set(previous);
      if (expanded) next.add(node.id);
      else next.delete(node.id);
      return next;
    });
    if (expanded && (!branch || branch.state === 'error')) void loadBranch(node.id);
    if (!expanded && selection?.breadcrumb.slice(0, -1).some(crumb => crumb.id === node.id)) {
      setSelectedId(canSelectNode(node, displayMode) ? node.id : null);
    }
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

  return (
    <CompactModal
      centered
      title={title}
      visible={visible}
      width={700}
      style={{ maxWidth: 'calc(100vw - 32px)' }}
      okText={confirmText}
      cancelText={cancelText}
      okButtonProps={{ disabled: !confirmable }}
      onCancel={onCancel}
      onOk={() => {
        if (confirmable && selection) onConfirm(selection);
      }}
    >
      <PickerBody>
        <nav className="picker-path" aria-label="所选路径" title={selection?.pathLabel}>
          {selection ? selection.breadcrumb.map((crumb, index) => {
            const ancestor = nodesById.get(crumb.id);
            const current = crumb.id === selection.node.id;
            const name = crumb.id === root?.id ? ROOT_LABEL : ancestor ? pickerNodeName(ancestor) : crumb.name;
            return (
              <React.Fragment key={crumb.id}>
                {index > 0 && <IconChevronRightStroked className="picker-crumb-separator" aria-hidden="true" />}
                {current ? (
                  <span className="picker-crumb picker-crumb-current" aria-current="location">{name}</span>
                ) : ancestor && canSelectNode(ancestor, displayMode) ? (
                  <button type="button" className="picker-crumb" onClick={() => focusRow(ancestor, true)}>{name}</button>
                ) : (
                  <span className="picker-crumb">{name}</span>
                )}
              </React.Fragment>
            );
          }) : <span className="picker-crumb">未选择</span>}
        </nav>
        {root ? (
          <div className="picker-tree" role="tree" aria-label={title} ref={treeRef}>
            {rows.map((row, index) => {
              const { node, depth } = row;
              const name = node.id === root.id ? ROOT_LABEL : pickerNodeName(node);
              const branch = branches.get(node.id);
              const expandable = node.type === 'dir' && (branch?.state !== 'ready' || branch.nodes.length > 0);
              const expanded = expandable && expandedIds.has(node.id);
              const selectable = canSelectNode(node, displayMode);
              const selected = selectable && node.id === selectedId;
              const branchError = branch?.state === 'error' ? branch.message : '';
              const loading = branch?.state === 'loading';
              const disclosureLabel = branchError ? `重试加载 ${name}` : `${expanded ? '折叠' : '展开'} ${name}`;
              return (
                <div
                  key={node.id}
                  role="treeitem"
                  aria-label={name}
                  aria-level={depth + 1}
                  aria-expanded={expandable ? expanded : undefined}
                  aria-selected={selectable ? selected : undefined}
                  aria-busy={loading || undefined}
                  className={`picker-row${selected ? ' is-selected' : ''}`}
                  data-picker-node-id={node.id}
                  tabIndex={focusedId === node.id ? 0 : -1}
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
          </div>
        ) : (
          <div className="picker-status" role={initialError ? 'alert' : 'status'}>
            {initialError ? (
              <>
                <span>{initialError}</span>
                <ThemeButton onClick={() => setRetry(value => value + 1)}>重试</ThemeButton>
              </>
            ) : <Spin aria-label="正在加载目录" />}
          </div>
        )}
      </PickerBody>
    </CompactModal>
  );
}

export default function LibraryNodePickerModal(props: LibraryNodePickerModalProps) {
  return <LibraryNodePickerDialog key={props.libraryId} {...props} />;
}
