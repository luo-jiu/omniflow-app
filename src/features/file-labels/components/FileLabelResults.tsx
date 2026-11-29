import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import OutlineIcon from '@/components/ui/outline-icon';
import { useViewerContextMenu, ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { API_CONFIG } from '@/config/api';
import { useArchiveCoverThumbnails } from '@/features/archive-viewer/hooks/useArchiveCoverThumbnails';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { useDebouncedTagKeyword } from '@/features/tag-management/hooks/useLibraryTagPage';
import { readNodeFileLabelBadges, type TagItem } from '@/features/tag-management/services/tag.api';
import { useFileLabelDocumentPreviews } from '../hooks/useFileLabelDocumentPreviews';
import { useFileLabelGridSize, useFileLabelGridZoom } from '../hooks/useFileLabelGridSize';
import { isFileLabelVideoPreviewSupported, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { useViewerFileLabelBadges } from '../hooks/useViewerFileLabelBadges';
import { isFileLabelDocumentPreviewSupported } from '../services/file-label-document-preview';
import type { FileLabelResult } from '../services/file-label-results.api';
import { createLabelPages, labelPageKey, type LabelPage } from '../services/file-label-pages';
import { observeFileLabelNodes } from '../services/observe-file-label-nodes';
import {
  IconButton, PreviewSlot, ResultCard, ResultColumns, ResultIconSlot, ResultRow,
  ResultsBreadcrumb, ResultsFrame, ResultsList, ResultsScroll, ResultsStatus, ResultsToolbar, ResultSearch, StatusButton, ViewModeGroup,
} from './file-label-results.styles';
import { FileLabelDots } from './FileLabelDots';
import { FileLabelDocumentThumbnail } from './FileLabelDocumentThumbnail';
import { FileLabelVideoCard } from './FileLabelVideoCard';

export type { FileLabelResult } from '../services/file-label-results.api';

interface FileLabelResultsProps {
  libraryId: number;
  accountScope?: string | null;
  label: TagItem;
  revision?: number;
  onOpen: (result: FileLabelResult) => void;
  onReveal: (result: FileLabelResult) => void;
  onRemove: (result: FileLabelResult) => Promise<void> | void;
  onNavigate?: () => void;
}

type ViewMode = 'list' | 'grid';

const SUPPORTED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });

function getFullName(result: FileLabelResult) {
  const suffix = result.ext?.replace(/^\./, '');
  return result.type === 'file' && suffix && !result.name.toLowerCase().endsWith(`.${suffix.toLowerCase()}`)
    ? `${result.name}.${suffix}`
    : result.name;
}

function getDirectoryPath(path: string | undefined) {
  if (!path?.startsWith('/')) return '—';
  return path.slice(0, path.lastIndexOf('/')) || '/';
}

function getResultIcon(result: FileLabelResult, expanded = false) {
  return result.type === 'dir'
    ? getDirectoryBuiltInIcon(result.builtInType, result.archiveMode, expanded) ?? <OutlineIcon name="folder" />
    : getFileNodeIcon(result.ext, result.name, { mimeType: result.mimeType });
}

function isThumbnailSupported(result: FileLabelResult) {
  return result.type === 'file' && (SUPPORTED_IMAGE_EXTENSIONS.has(result.ext?.replace(/^\./, '').toLowerCase() ?? '')
    || SUPPORTED_IMAGE_TYPES.has(result.mimeType?.split(';')[0].toLowerCase() ?? ''));
}

function getDisplayDate(value?: string) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? dateFormat.format(date) : '—';
}

function readViewMode(key: string): ViewMode {
  try {
    if (localStorage.getItem(key) === 'grid') return 'grid';
  } catch {
    // The preference is optional in storage-restricted hosts.
  }
  return 'list';
}

export function FileLabelResults(props: FileLabelResultsProps) {
  const scopeKey = JSON.stringify([API_CONFIG.BASE_URL, props.accountScope, props.libraryId]);
  const gridSize = useFileLabelGridSize();
  return <ScopedFileLabelResults key={`${scopeKey}:${props.label.id}`} {...props} scopeKey={scopeKey} gridSize={gridSize} />;
}

interface BrowseLocation {
  folder: FileLabelResult | null;
  labelEntryId?: number;
  filter: string;
  selected?: string;
  expanded: ReadonlySet<string>;
  scroll: number;
}

function newLocation(folder: FileLabelResult | null, labelEntryId?: number): BrowseLocation {
  return { folder, labelEntryId, filter: '', expanded: new Set(), scroll: 0 };
}

function isBuiltInDirectory(node: FileLabelResult) {
  return node.type === 'dir' && (node.builtInType || 'DEF').toUpperCase() !== 'DEF';
}

function canOpen(node: FileLabelResult) {
  return node.type === 'dir' || resolveNodeFileIdentity(node).previewKind !== 'other';
}

type LabelPages = ReturnType<typeof createLabelPages>;
type NodeRow = { key: string; parentKey?: string; depth: number; node: FileLabelResult; labelEntryId?: number };
type PageEnd = { key: string; depth: number; parentId: number | null; keyword: string; page?: LabelPage };

const EMPTY_NODE_IDS: ReadonlySet<number> = new Set();

function useVisibleDocuments(viewportRef: RefObject<HTMLDivElement>, nodes: readonly FileLabelResult[], active: boolean) {
  const [visibleIds, setVisibleIds] = useState(EMPTY_NODE_IDS);
  const shouldObserve = active && nodes.length > 0;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (shouldObserve && viewport) return observeFileLabelNodes(viewport, ids => setVisibleIds(new Set(ids)));
    setVisibleIds(EMPTY_NODE_IDS);
  }, [shouldObserve, viewportRef]);
  return useMemo(() => nodes.filter(node => visibleIds.has(node.id)), [nodes, visibleIds]);
}

function PageFooter({ end, pages, visible, viewport, automatic }: {
  end: PageEnd; pages: LabelPages; visible: boolean; viewport: RefObject<HTMLDivElement>; automatic: boolean;
}) {
  const { page, parentId, keyword, depth } = end;
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (visible && !page) void pages.load(parentId, keyword);
  }, [visible, page, pages, parentId, keyword]);
  useEffect(() => {
    const button = buttonRef.current;
    if (!automatic || !visible || !page?.cursor || page.loading || page.error || !button || typeof IntersectionObserver === 'undefined') return;
    let active = true;
    const observer = new IntersectionObserver(events => {
      if (active && events.some(event => event.isIntersecting)) void pages.load(parentId, keyword, true);
    }, { root: viewport.current, rootMargin: '80px 0px' });
    observer.observe(button);
    return () => { active = false; observer.disconnect(); };
  }, [automatic, visible, page, pages, parentId, keyword, viewport]);

  if (page && !page.loading && !page.error && !page.cursor && page.entries.length) return null;
  return <ResultsStatus data-inline={depth > 0} style={{ '--result-depth': depth } as CSSProperties}>
    {page?.error ? <><span role="alert">{page.error}</span><StatusButton type="button" onClick={() => void pages.load(parentId, keyword)}>重试</StatusButton></>
      : !page || page.loading ? <span role="status">正在加载…</span>
      : page.cursor ? <StatusButton type="button" ref={buttonRef} onClick={() => void pages.load(parentId, keyword, true)}>加载更多</StatusButton>
      : <span role="status">{keyword ? '没有匹配的文件和目录' : parentId === null ? '暂无使用此标签的文件和目录' : '空文件夹'}</span>}
  </ResultsStatus>;
}

function ScopedFileLabelResults(props: FileLabelResultsProps & { scopeKey: string; gridSize: ReturnType<typeof useFileLabelGridSize> }) {
  const { scopeKey, libraryId, accountScope = null, label, revision, onNavigate, gridSize } = props;
  const visible = useContext(WorkspaceVisibilityContext);
  const storageKey = `file-label-results-view:${scopeKey}`;
  const [mode, setMode] = useState<ViewMode>(() => readViewMode(storageKey));
  useFileLabelGridZoom(visible && mode === 'grid', gridSize.changeSize);
  const [history, setHistory] = useState(() => ({ locations: [newLocation(null)], index: 0 }));
  const current = history.locations[history.index];
  const labelEntryId = history.locations[1]?.labelEntryId;
  const pages = useMemo(() => createLabelPages(libraryId, label.id, revision), [libraryId, label.id, revision]);
  const currentPages = useRef(pages);
  useLayoutEffect(() => { currentPages.current = pages; }, [pages]);

  useLayoutEffect(() => {
    if (labelEntryId === undefined || label.id <= 0 || !accountScope) return;
    let latestRead = 0;
    const backendScope = API_CONFIG.BASE_URL;
    const unsubscribe = subscribeLibraryNodesMutated(async event => {
      if (!event.fileLabelsChanged || event.nodeId !== labelEntryId
        || !matchesLibraryMutationScope(event, accountScope, backendScope, libraryId)) return;
      const read = ++latestRead;
      const entries = await readNodeFileLabelBadges(libraryId, [labelEntryId]);
      if (read !== latestRead || entries.some(entry => entry.tags.some(tag => tag.id === label.id))) return;
      currentPages.current.removeLabel(labelEntryId);
      onNavigate?.();
      setHistory(previous => previous.locations[1]?.labelEntryId === labelEntryId
        ? { locations: [previous.locations[0]], index: 0 }
        : previous);
    });
    return () => {
      latestRead += 1;
      unsubscribe();
    };
  }, [accountScope, label.id, labelEntryId, libraryId, onNavigate]);

  function changeView(next: ViewMode) {
    setMode(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Optional display preference. */ }
  }

  return <LocationResults
    key={current.folder?.id ?? 'label'}
    {...props}
    pages={pages} location={current} mode={mode} onMode={changeView} gridStyle={gridSize.style}
    history={history.locations} currentIndex={history.index}
    onEnter={(folder, previous, entryId) => {
      onNavigate?.();
      setHistory(({ locations, index }) => {
        const next = locations.slice();
        next[index] = previous;
        if (next[index + 1]?.folder?.id === folder.id) return { locations: next, index: index + 1 };
        next.length = index + 1;
        next.push(newLocation(folder, entryId));
        return { locations: next, index: index + 1 };
      });
    }}
    onJump={(target, previous) => {
      if (target === history.index) return;
      onNavigate?.();
      setHistory(({ locations, index }) => {
        if (target === 0) return { locations: [locations[0]], index: 0 };
        const next = locations.slice();
        next[index] = previous;
        return { locations: next, index: target };
      });
    }}
  />;
}

function LocationResults({
  location, pages, mode, onMode, history, currentIndex, onEnter, onJump, gridStyle, libraryId, accountScope = null, label, onOpen, onReveal, onRemove,
}: FileLabelResultsProps & {
  location: BrowseLocation; pages: LabelPages; mode: ViewMode; onMode: (mode: ViewMode) => void;
  gridStyle: CSSProperties;
  history: readonly BrowseLocation[];
  currentIndex: number;
  onEnter: (folder: FileLabelResult, previous: BrowseLocation, labelEntryId?: number) => void;
  onJump: (index: number, previous: BrowseLocation) => void;
}) {
  const visible = useContext(WorkspaceVisibilityContext);
  const [selected, setSelected] = useState(location.selected);
  const [expanded, setExpanded] = useState(location.expanded);
  const [filter, setFilter] = useState(location.filter);
  const keyword = useDebouncedTagKeyword(filter);
  const folder = location.folder;
  const folderId = folder?.id ?? null;
  const isGrid = mode === 'grid';
  const viewport = useRef<HTMLDivElement | null>(null);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, visible);
  const setViewport = useCallback((node: HTMLDivElement | null) => {
    viewport.current = node;
    containerRef(node);
  }, [containerRef]);
  const activeCrumb = useRef<HTMLButtonElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const restored = useRef(false);
  const snapshot = useSyncExternalStore(pages.subscribe, pages.snapshot);
  const top = snapshot.get(labelPageKey(folderId, keyword));
  const { fallback, closeMenu, openMenu } = useViewerContextMenu(visible, JSON.stringify([label.id, folderId, keyword, mode]), libraryId, pages.revision);
  const gridActive = visible && isGrid;
  const videoSources = useFileLabelVideoSources(libraryId, gridActive);
  const documents = useMemo(() => (top?.entries ?? []).filter(isFileLabelDocumentPreviewSupported), [top?.entries]);
  const visibleDocuments = useVisibleDocuments(viewport, documents, gridActive);
  const documentPreviews = useFileLabelDocumentPreviews({
    scopeKey: JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, pages.revision]),
    accountScope, libraryId, nodes: visibleDocuments, active: gridActive,
  });
  const cards = useMemo(() => (top?.entries ?? []).filter(isThumbnailSupported).map(node => ({ coverNodeId: node.id })), [top]);
  const { getCover, thumbnailLoadFailed } = useArchiveCoverThumbnails({
    viewportRef: viewport, libraryId, accountScope, folderNodeId: folderId ?? label.id, active: gridActive, reloadToken: pages.revision, cards,
  });

  const rows = useMemo(() => {
    const flat: Array<NodeRow | PageEnd> = [];
    const ancestors = new Set(folderId === null ? [] : [folderId]);
    function addPage(parentId: number | null, search: string, depth: number, prefix: string, labelEntryId?: number) {
      const page = snapshot.get(labelPageKey(parentId, search));
      for (const node of page?.entries ?? []) {
        if (ancestors.has(node.id)) continue;
        const key = `${prefix}/${node.id}`;
        const entryId = parentId === null ? node.id : labelEntryId;
        flat.push({ key, parentKey: depth > 0 ? prefix : undefined, node, depth, labelEntryId: entryId });
        if (!isGrid && node.type === 'dir' && expanded.has(key)) {
          ancestors.add(node.id);
          addPage(node.id, '', depth + 1, key, entryId);
          ancestors.delete(node.id);
        }
      }
      flat.push({ key: `${prefix}/end`, parentId, page, depth, keyword: search });
    }
    addPage(folderId, keyword, 0, '');
    return flat;
  }, [expanded, folderId, isGrid, keyword, snapshot]);
  const nodeRows = useMemo(() => rows.filter((row): row is NodeRow => 'node' in row), [rows]);
  const focused = nodeRows.some(row => row.key === selected) ? selected : nodeRows[0]?.key;

  useLayoutEffect(() => {
    if (!visible || restored.current || !viewport.current) return;
    if ((location.scroll || location.selected) && (!top || top.loading)) return;
    restored.current = true;
    viewport.current.scrollTop = location.scroll;
    const returnRow = location.selected && viewport.current.querySelector<HTMLElement>(`[data-result-key="${location.selected}"]`);
    if (returnRow) returnRow.focus({ preventScroll: true });
    else if (location.folder || location.selected) {
      (activeCrumb.current ?? searchField.current)?.focus({ preventScroll: true });
    }
  }, [location, top, visible]);

  useLayoutEffect(() => {
    if (visible) activeCrumb.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [visible, currentIndex]);

  function readLocation(selection = selected): BrowseLocation {
    return { ...location, filter, selected: selection, expanded, scroll: viewport.current?.scrollTop ?? 0 };
  }

  function enterDirectory(row: NodeRow) {
    onEnter(row.node, readLocation(row.key), row.labelEntryId);
  }

  function activate(row: NodeRow, fromGrid = false) {
    setSelected(row.key);
    if (row.node.type === 'dir' && (fromGrid || !isBuiltInDirectory(row.node))) enterDirectory(row);
    else if (canOpen(row.node)) onOpen(row.node);
  }

  function toggle(row: NodeRow) {
    setSelected(row.key);
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  }

  function showMenu(event: MouseEvent<HTMLElement>, row: NodeRow) {
    setSelected(row.key);
    const result = row.node;
    const tagged = Array.from(snapshot.values()).some(page => page.parentId === null && page.entries.some(entry => entry.id === result.id));
    openMenu(event, [
      ...(canOpen(result) ? [{ key: 'open', label: '打开', actionIcon: 'open' as const, onClick: () => activate(row) }] : []),
      ...(isBuiltInDirectory(result) ? [{
        key: 'open-raw-folder', label: '打开原始目录', actionIcon: 'open-raw-folder' as const, onClick: () => enterDirectory(row),
      }] : []),
      { key: 'locate', label: '在目录树中定位', actionIcon: 'locate-in-tree', onClick: () => onReveal(result) },
      ...(tagged ? [{ key: 'remove-label', label: '移除此标签', actionIcon: 'file-labels' as const, onClick: async () => {
        await onRemove(result);
        pages.removeLabel(result.id);
      } }] : []),
    ]);
  }

  function moveFocus(key?: string) {
    if (!key) return;
    setSelected(key);
    viewport.current?.querySelector<HTMLElement>(`[data-result-key="${key}"]`)?.focus();
  }

  function handleKey(event: KeyboardEvent<HTMLElement>, row: NodeRow) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target !== event.currentTarget && (event.key === 'Enter' || event.key === ' ')) return;
    const index = nodeRows.findIndex(item => item.key === row.key);
    const direction = event.key;
    if (direction === 'Enter') {
      if (!event.repeat) activate(row, isGrid);
    } else if (direction === ' ') setSelected(row.key);
    else if (direction === 'Home') moveFocus(nodeRows[0]?.key);
    else if (direction === 'End') moveFocus(nodeRows.at(-1)?.key);
    else if (!isGrid && direction === 'ArrowLeft') {
      if (expanded.has(row.key)) toggle(row);
      else moveFocus(row.parentKey);
    } else if (!isGrid && direction === 'ArrowRight') {
      if (row.node.type !== 'dir') return;
      if (!expanded.has(row.key)) toggle(row);
      else if (nodeRows[index + 1]?.parentKey === row.key) moveFocus(nodeRows[index + 1].key);
    } else if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(direction)) {
      const list = event.currentTarget.parentElement;
      const vertical = direction === 'ArrowDown' || direction === 'ArrowUp';
      const step = isGrid && vertical && list ? getComputedStyle(list).gridTemplateColumns.trim().split(/\s+/).length : 1;
      moveFocus(nodeRows[index + (direction === 'ArrowDown' || direction === 'ArrowRight' ? step : -step)]?.key);
    } else return;
    event.preventDefault();
  }

  return (
    <ResultsFrame aria-label={folder ? `${label.name} · ${folder.name}` : `${label.name}标签的文件`}>
      <ResultsToolbar>
        {folder && <ResultsBreadcrumb aria-label="标签浏览路径">
          <ol>
            {history.map(({ folder: item }, index) => {
              const isCurrent = index === currentIndex;
              return <li key={item?.id ?? 'label'}>
                {index > 0 && <span className="file-label-path-separator" aria-hidden="true">/</span>}
                <button type="button" className={item ? undefined : 'file-label-path-root'}
                  title={item?.name ?? label.name} aria-label={item ? undefined : `标签：${label.name}`}
                  aria-current={isCurrent ? 'location' : undefined} data-forward={index > currentIndex || undefined}
                  ref={isCurrent ? activeCrumb : undefined} onClick={() => onJump(index, readLocation())}>
                  {item ? <span>{item.name}</span> : <FileLabelSwatch color={label.color} presetKey={label.presetKey} />}
                </button>
              </li>;
            })}
          </ol>
        </ResultsBreadcrumb>}
        <ResultSearch>
          <OutlineIcon name="search" />
          <input ref={searchField} type="search" aria-label={folder ? '在此目录中搜索' : '在此标签中搜索'} placeholder="筛选名称"
            maxLength={512} value={filter} onChange={event => setFilter(event.target.value)} />
        </ResultSearch>
        <ViewModeGroup role="group" aria-label="标签结果显示方式">
          <IconButton type="button" title="列表" aria-label="列表" aria-pressed={!isGrid} data-selected={!isGrid} onClick={() => onMode('list')}>
            <OutlineIcon name="archive-list" variant="rounded" inheritColor />
          </IconButton>
          <IconButton type="button" title="紧凑网格" aria-label="紧凑网格" aria-pressed={isGrid} data-selected={isGrid} onClick={() => onMode('grid')}>
            <OutlineIcon name="archive-compact" variant="rounded" inheritColor />
          </IconButton>
        </ViewModeGroup>
      </ResultsToolbar>
      <ResultsScroll ref={setViewport} aria-busy={top?.loading}>
        {!isGrid && nodeRows.length > 0 && <ResultColumns aria-hidden="true">
          <span>名称</span><span /><span>所在目录</span><span className="file-label-column-kind">类型</span><span className="file-label-column-date">更新时间</span>
        </ResultColumns>}
        <ResultsList role={isGrid ? undefined : 'tree'} aria-label={isGrid ? undefined : '文件列表'}
          className={isGrid ? 'file-label-results-grid' : undefined} style={isGrid ? gridStyle : undefined}>
          {rows.map(row => {
            if (!('node' in row)) return <PageFooter key={row.key} end={row} pages={pages} visible={visible} viewport={viewport} automatic={row.depth === 0} />;
            const result = row.node;
            const isDirectory = result.type === 'dir';
            const name = getFullName(result);
            const path = getDirectoryPath(result.path);
            const tags = badgesByNode.get(result.id) ?? (folderId === null && row.depth === 0 ? [label] : undefined);
            const isExpanded = !isGrid && expanded.has(row.key);
            const icon = getResultIcon(result, isExpanded);
            const props = {
              'aria-label': `${name}，所在目录 ${path}`, 'data-file-label-result': result.id, 'data-result-key': row.key,
              'data-file-label-node-id': result.id,
              tabIndex: focused === row.key ? 0 : -1,
              onFocus: () => setSelected(row.key),
              onContextMenu: (event: MouseEvent<HTMLElement>) => showMenu(event, row),
              onKeyDown: (event: KeyboardEvent<HTMLElement>) => handleKey(event, row),
            };
            if (isGrid) {
              const caption = <span className="file-label-card-caption">
                <FileLabelDots tags={tags} />
                <span className="file-label-card-title" title={name}>{name}</span>
              </span>;
              if (isFileLabelVideoPreviewSupported(result)) {
                return <FileLabelVideoCard key={row.key} {...props} nodeId={result.id} name={name}
                  sources={videoSources} selected={selected === row.key} caption={caption} fallback={icon} />;
              }
              const thumbnail = getCover(result.id);
              const documentPreview = documentPreviews.get(result.id);
              return <ResultCard key={row.key} {...props} type="button" aria-pressed={selected === row.key} data-selected={selected === row.key}
                onClick={event => {
                  if (event.detail >= 2) return;
                  if (isDirectory && event.detail > 0) setSelected(row.key);
                  else activate(row, true);
                }}
                onDoubleClick={isDirectory ? () => activate(row, true) : undefined}
                data-cover-node-id={isThumbnailSupported(result) ? result.id : undefined}>
                <PreviewSlot>
                  {thumbnail ? <img className="file-label-thumbnail" src={thumbnail.url} alt="" draggable={false} onError={() => thumbnailLoadFailed(result.id, thumbnail.url)} />
                    : documentPreview ? <FileLabelDocumentThumbnail preview={documentPreview} />
                      : <span className="file-label-preview-icon" aria-hidden="true">{icon}</span>}
                </PreviewSlot>
                {caption}
              </ResultCard>;
            }
            const kind = result.type === 'dir' ? '文件夹' : result.ext?.replace(/^\./, '').toUpperCase() || '文件';
            const updatedAt = getDisplayDate(result.updatedAt);
            return <ResultRow key={row.key} {...props} role="treeitem" aria-level={row.depth + 1} aria-selected={selected === row.key}
              aria-expanded={isDirectory ? isExpanded : undefined} className={selected === row.key ? 'is-selected' : undefined}
              style={{ '--result-depth': row.depth } as CSSProperties} onClick={() => setSelected(row.key)}>
              <span className="file-label-row-name">
                {isDirectory ? <button className="file-label-disclosure" type="button" tabIndex={-1} aria-label={`${isExpanded ? '收起' : '展开'} ${name}`}
                  data-expanded={isExpanded} onClick={event => { event.stopPropagation(); if (event.detail < 2) toggle(row); }}>
                  <IconChevronRightStroked aria-hidden="true" />
                </button> : <span className="file-label-disclosure" aria-hidden="true" />}
                <button type="button" tabIndex={-1} className="file-label-node" title={name}
                  onClick={event => { event.stopPropagation(); if (event.detail < 2) activate(row); }}>
                  <ResultIconSlot aria-hidden="true">{icon}</ResultIconSlot><span className="file-label-cell">{name}</span>
                </button>
              </span>
              <span className="file-label-column-dots"><FileLabelDots tags={tags} /></span>
              <span className="file-label-cell file-label-secondary" title={path}>{path}</span>
              <span className="file-label-cell file-label-secondary file-label-column-kind" title={kind}>{kind}</span>
              <span className="file-label-cell file-label-secondary file-label-column-date" title={updatedAt}>{updatedAt}</span>
            </ResultRow>;
          })}
        </ResultsList>
      </ResultsScroll>
      <ViewerContextMenu fallback={fallback} onClose={closeMenu} />
    </ResultsFrame>
  );
}
