import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useFileListSelection } from './useFileListSelection';
import type { FileLabelResult } from '../services/file-label-results.api';
import { labelPageKey, type createLabelPages, type LabelPage } from '../services/file-label-pages';

type LabelPages = ReturnType<typeof createLabelPages>;
type BranchMotion = { kind: 'opening' } | { kind: 'closing'; snapshot: ReturnType<LabelPages['snapshot']> };
type TreeRow = { key: string; depth: number };
export type NodeRow = TreeRow & { parentKey?: string; node: FileLabelResult; labelEntryId?: number };
export type PageEnd = TreeRow & { parentId: number | null; keyword: string; page?: LabelPage; closing: boolean };
export type ResultBranch = { key: string; children: ResultRow[]; motion?: BranchMotion; pending: boolean };
export type ResultRow = NodeRow | PageEnd | ResultBranch;

export const DISCLOSURE_MS = 100;
const STILL: ReadonlyMap<string, BranchMotion> = new Map();
const skipPageUpdates = () => () => {};

// Keep the clicked folder under the pointer when collapsing near the bottom.
// As the user scrolls up, release the extra space instead of leaving a blank tail.
function holdScrollPosition(scroll: HTMLDivElement, surface: HTMLDivElement, previous?: () => void) {
  const top = surface.offsetTop - parseFloat(getComputedStyle(scroll).paddingTop);
  let limit = scroll.scrollTop;
  previous?.();
  function update() {
    limit = Math.min(limit, scroll.scrollTop);
    if (limit <= 0) return release();
    surface.style.minHeight = `calc(100% + ${limit}px - ${top}px)`;
  }
  function release() {
    surface.style.minHeight = '';
    scroll.removeEventListener('scroll', update);
  }
  scroll.addEventListener('scroll', update);
  update();
  return release;
}

interface TreeOptions {
  pages: LabelPages;
  rootEntries?: readonly FileLabelResult[];
  folderId?: number | null;
  keyword?: string;
  viewport: RefObject<HTMLDivElement>;
  visible: boolean;
  current?: boolean;
  isGrid: boolean;
  scope: string;
  initialExpanded?: ReadonlySet<string>;
  initialFocus?: string;
  initialSelection?: string[];
}

// Recent visits supply their own roots. Every expanded directory uses the same paged children as label results.
export function useFileResultTree({
  pages, rootEntries, folderId = null, keyword = '', viewport, visible, current, isGrid, scope,
  initialExpanded, initialFocus, initialSelection,
}: TreeOptions) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => initialExpanded ?? new Set());
  const [moving, setMoving] = useState(STILL);
  const surface = useRef<HTMLDivElement>(null);
  const releaseScroll = useRef<() => void>();
  const snapshot = useSyncExternalStore(visible ? pages.subscribe : skipPageUpdates, pages.snapshot);
  useLayoutEffect(() => {
    setMoving(STILL);
    return () => {
      releaseScroll.current?.();
      releaseScroll.current = undefined;
    };
  }, [visible, isGrid, scope]);
  const finishMotion = useCallback((key: string, motion: BranchMotion) => {
    setMoving(previous => {
      if (previous.get(key) !== motion) return previous;
      const next = new Map(previous);
      next.delete(key);
      if (motion.kind === 'closing') {
        for (const child of next.keys()) if (child.startsWith(`${key}/`)) next.delete(child);
      }
      return next;
    });
  }, []);

  const top = snapshot.get(labelPageKey(folderId, keyword));
  const { rows, nodeRows, previewNodes } = useMemo(() => {
    const nodeRows: NodeRow[] = [];
    const nodes = new Map<number, FileLabelResult>();
    const ancestors = new Set(folderId === null ? [] : [folderId]);
    function addPage(
      parentId: number | null, search: string, depth: number, prefix: string,
      labelEntryId?: number, source = snapshot, closing = false,
    ) {
      const rows: ResultRow[] = [];
      const roots = depth === 0 ? rootEntries : undefined;
      const page = source.get(labelPageKey(parentId, search));
      for (const node of roots ?? page?.entries ?? []) {
        if (ancestors.has(node.id)) continue;
        const key = roots ? String(node.id) : `${prefix}/${node.id}`;
        const entryId = !roots && parentId === null ? node.id : labelEntryId;
        const row = { key, parentKey: prefix || undefined, node, depth, labelEntryId: entryId };
        rows.push(row);
        // Keep closing rows painted, but immediately remove them from keyboard and batch selection.
        if (!closing) nodeRows.push(row);
        if (isGrid || node.type === 'file') nodes.set(node.id, node);
        if (isGrid || node.type !== 'dir') continue;
        const motion = moving.get(key);
        if (!expanded.has(key) && !motion) continue;
        // A response arriving mid-collapse must not change the height of the outgoing branch.
        const branchPages = motion?.kind === 'closing' ? motion.snapshot : source;
        ancestors.add(node.id);
        const children = addPage(node.id, '', depth + 1, key, entryId, branchPages, closing || motion?.kind === 'closing');
        ancestors.delete(node.id);
        const childPage = branchPages.get(labelPageKey(node.id, ''));
        rows.push({ key, children, motion, pending: !childPage || (childPage.loading && !childPage.entries.length) });
      }
      if (!roots) rows.push({ key: `${prefix}/end`, parentId, page, depth, keyword: search, closing });
      return rows;
    }
    const rows = addPage(folderId, keyword, 0, '');
    return { rows, nodeRows, previewNodes: [...nodes.values()] };
  }, [expanded, folderId, isGrid, keyword, moving, rootEntries, snapshot]);
  const selection = useFileListSelection({
    viewport, active: visible, current, rows: nodeRows, marqueeScope: isGrid ? scope : null, initialFocus, initialSelection,
  });

  function toggle(row: NodeRow) {
    selection.selectOne(row.key);
    const scroll = viewport.current;
    const host = scroll?.ownerDocument?.defaultView;
    const closing = !isGrid && expanded.has(row.key);
    if (closing && scroll && scroll.scrollTop > 0 && surface.current) {
      releaseScroll.current = holdScrollPosition(scroll, surface.current, releaseScroll.current);
    }
    if (!isGrid && host?.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
      setMoving(previous => new Map(previous).set(row.key, closing ? { kind: 'closing', snapshot } : { kind: 'opening' }));
    } else if (moving.size) setMoving(STILL);
    setExpanded(previous => {
      const next = new Set(previous);
      if (closing) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  }

  return { rows, nodeRows, previewNodes, expanded, toggle, finishMotion, surface, selection, top, snapshot, pages, viewport };
}
