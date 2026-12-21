import { getDateTimeFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import type { BrowseLocation, FileLabelTransferSessions } from '../services/file-label-transfer';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import { useGridMarquee } from '@/components/ui/use-grid-marquee';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { getNodeTypeLabel, resolveNodeFileIdentity } from '@/features/file-identity';
import { isDownloadExcluded } from '@/features/file-identity/download-policy';
import OutlineIcon from '@/components/ui/outline-icon';
import { useViewerContextMenu, ViewerContextMenu, type ViewerMenuAction } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { API_CONFIG } from '@/config/api';
import { isMediaDirectoryType } from '@/shared/file-viewer-types';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { useDebouncedTagKeyword } from '@/features/tag-management/hooks/useLibraryTagPage';
import { readNodeFileLabelBadges, type TagItem } from '@/features/tag-management/services/tag.api';
import { isFileListThumbnailSupported, useFileListPreviews } from '../hooks/useFileListPreviews';
import { FileLabelVideoPoster } from './FileLabelVideoPoster';
import { useFileLabelGridSize, useFileLabelGridZoom } from '../hooks/useFileLabelGridSize';
import { useFileLabelOpenMode, type FileLabelOpenMode } from '../hooks/useFileLabelOpenMode';
import { isFileLabelVideoPreviewSupported } from '../hooks/useFileLabelVideoSources';
import { useViewerFileLabelBadges } from '../hooks/useViewerFileLabelBadges';
import type { FileLabelResult } from '../services/file-label-results.api';
import { createLabelPages, labelPageKey, type LabelPage } from '../services/file-label-pages';
import { getFileLabelOrderKey } from '../services/file-label-quick-actions';
import {
  PreviewSlot, ResultCard, ResultColumns, ResultIconSlot, ResultRow,
  ResultsBreadcrumb, ResultsFrame, ResultsList, ResultsPathBar, ResultsScroll, ResultsStatus, StatusButton,
} from './file-label-results.styles';
import { FileGridPaper } from './FileGridPaper';
import { FileGridCaption } from './FileGridCaption';
import { FileLabelDots } from './FileLabelDots';
import { FileLabelDocumentThumbnail } from './FileLabelDocumentThumbnail';
import { getFileLabelFolderArtwork } from './FileLabelFolderArtwork';
import { FileLabelToolbarControls } from './FileLabelToolbarControls';
import { FileLabelVideoCard } from './FileLabelVideoCard';

export type { FileLabelResult } from '../services/file-label-results.api';

interface FileLabelResultsProps {
  transfers?: FileLabelTransferSessions;
  libraryId: number;
  accountScope?: string | null;
  label: TagItem;
  revision?: number;
  renderToolbar: (controls: ReactNode) => ReactNode;
  onOpen: (result: FileLabelResult) => void;
  onReveal: (result: FileLabelResult) => void;
  onRemove: (result: FileLabelResult) => Promise<void> | void;
  onNavigate?: () => void;
}

type ViewMode = 'list' | 'grid';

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
    : getFileNodeIcon(result.ext, result.name, result);
}

function getDisplayDate(formatter: Intl.DateTimeFormat, value?: string) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? formatter.format(date) : '—';
}

function readViewMode(key: string): ViewMode {
  try {
    if (localStorage.getItem(key) === 'grid') return 'grid';
  } catch {
    // The preference is optional in storage-restricted hosts.
  }
  return 'list';
}

type DisplayPreferencesProps = Pick<FileLabelResultsProps, 'libraryId' | 'accountScope'> & { children: ReactNode };
const DisplayContext = createContext<{
  mode: ViewMode;
  openMode: FileLabelOpenMode;
  changeView: (mode: ViewMode) => void;
  gridSize: ReturnType<typeof useFileLabelGridSize>;
} | null>(null);

export function FileLabelDisplayPreferences({ libraryId, accountScope, children }: DisplayPreferencesProps) {
  const scope = JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId]);
  return <ScopedDisplayPreferences key={scope} storageKey={`file-label-results-view:${scope}`}>{children}</ScopedDisplayPreferences>;
}

function ScopedDisplayPreferences({ storageKey, children }: { storageKey: string; children: ReactNode }) {
  const gridSize = useFileLabelGridSize();
  const openMode = useFileLabelOpenMode();
  const [mode, setMode] = useState<ViewMode>(() => readViewMode(storageKey));
  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    const applyViewMode = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setMode(readViewMode(storageKey));
    };
    window.addEventListener('storage', applyViewMode);
    return () => window.removeEventListener('storage', applyViewMode);
  }, [storageKey]);
  const changeView = useCallback((next: ViewMode) => {
    setMode(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Optional display preference. */ }
  }, [storageKey]);
  const display = useMemo(() => ({ mode, openMode, changeView, gridSize }), [mode, openMode, changeView, gridSize]);
  return <DisplayContext.Provider value={display}>{children}</DisplayContext.Provider>;
}

export function FileLabelResults(props: FileLabelResultsProps) {
  const shared = useContext(DisplayContext);
  const content = <ScopedFileLabelResults key={getFileLabelOrderKey(props.label)} {...props} />;
  if (shared) return content;
  return <FileLabelDisplayPreferences libraryId={props.libraryId} accountScope={props.accountScope}>{content}</FileLabelDisplayPreferences>;
}

function newLocation(folder: FileLabelResult | null, labelEntryId?: number): BrowseLocation {
  return { folder, labelEntryId, filter: '', expanded: new Set(), scroll: 0 };
}

function isBuiltInDirectory(node: FileLabelResult) {
  return node.type === 'dir' && isMediaDirectoryType(node.builtInType?.toUpperCase());
}

function canOpen(node: FileLabelResult) {
  return node.type === 'dir' || resolveNodeFileIdentity(node).previewKind !== 'other';
}

type LabelPages = ReturnType<typeof createLabelPages>;
type NodeRow = { key: string; parentKey?: string; depth: number; node: FileLabelResult; labelEntryId?: number };
type PageEnd = { key: string; depth: number; parentId: number | null; keyword: string; page?: LabelPage };

const skipPageUpdates = () => () => {};

function PageFooter({ end, pages, visible, viewport, automatic }: {
  end: PageEnd; pages: LabelPages; visible: boolean; viewport: RefObject<HTMLDivElement>; automatic: boolean;
}) {
  const { t } = useI18n();
  const { page, parentId, keyword, depth } = end;
  const layoutWindow = useViewerLayoutWindow();
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (visible && !page) void pages.load(parentId, keyword);
  }, [visible, page, pages, parentId, keyword]);
  useEffect(() => {
    const button = buttonRef.current;
    if (!automatic || !visible || !page?.cursor || page.loading || page.error || !button || typeof layoutWindow.IntersectionObserver === 'undefined') return;
    let active = true;
    const observer = new layoutWindow.IntersectionObserver(events => {
      if (active && events.some(event => event.isIntersecting)) void pages.load(parentId, keyword, true);
    }, { root: viewport.current, rootMargin: '80px 0px' });
    observer.observe(button);
    return () => { active = false; observer.disconnect(); };
  }, [automatic, visible, page, pages, parentId, keyword, viewport, layoutWindow]);

  if (page && !page.loading && !page.error && !page.cursor && page.entries.length) return null;
  return <ResultsStatus data-inline={depth > 0} style={{ '--result-depth': depth } as CSSProperties}>
    {page?.error ? <><span role="alert">{t('tags.results.failed')}</span><StatusButton type="button" onClick={() => void pages.load(parentId, keyword)}>{t('common.retry')}</StatusButton></>
      : !page || page.loading ? <span role="status">{t('tags.results.loading')}</span>
      : page.cursor ? <StatusButton type="button" ref={buttonRef} onClick={() => void pages.load(parentId, keyword, true)}>{t('tags.results.more')}</StatusButton>
      : <span role="status">{keyword ? t('tags.results.noMatch') : parentId === null ? t('tags.results.empty') : t('tags.results.emptyFolder')}</span>}
  </ResultsStatus>;
}

function ScopedFileLabelResults(props: FileLabelResultsProps) {
  const { libraryId, accountScope = null, label, revision, onNavigate } = props;
  const { mode, changeView, gridSize } = useContext(DisplayContext)!;
  const visible = useContext(WorkspaceVisibilityContext);
  useFileLabelGridZoom(visible && mode === 'grid', gridSize.changeSize);
  const key = getFileLabelOrderKey(label);
  const [restored] = useState(() => props.transfers?.initial(key));
  const [history, setHistory] = useState(() => restored ? {
    locations: restored.locations.map(item => ({ ...item, expanded: new Set(item.expanded) })), index: restored.index,
  } : { locations: [newLocation(null)], index: 0 });
  const currentLocation = useRef<() => BrowseLocation>();
  const savedPageLengths = useMemo(() => new Map(restored?.pageLengths), [restored]);
  const labelEntryId = history.locations[1]?.labelEntryId;
  const pages = useMemo(() => createLabelPages(libraryId, label.id, revision, savedPageLengths), [libraryId, label.id, revision, savedPageLengths]);
  useLayoutEffect(() => props.transfers?.register(key, () => ({
    index: history.index,
    locations: history.locations.map((saved, i) => {
      const location = i === history.index ? currentLocation.current?.() ?? saved : saved;
      const folder = location.folder;
      return { ...location, expanded: [...location.expanded], folder: folder ? {
        id: folder.id, libraryId: folder.libraryId, parentId: folder.parentId, name: folder.name, type: folder.type,
      } : null };
    }),
    pageLengths: [...pages.snapshot()].map(([pageKey, page]) => [pageKey, page.entries.length]),
  })), [props.transfers, key, history, pages]);
  const currentTab = useRef({ pages, onNavigate: visible ? onNavigate : undefined });
  useLayoutEffect(() => {
    currentTab.current = { pages, onNavigate: visible ? onNavigate : undefined };
  }, [pages, visible, onNavigate]);

  useLayoutEffect(() => {
    if (labelEntryId === undefined || label.id <= 0 || !accountScope) return;
    let latestRead = 0;
    const backendScope = API_CONFIG.BASE_URL;
    const unsubscribe = subscribeLibraryNodesMutated(async event => {
      if (!event.fileLabelsChanged || (event.nodeId !== undefined && event.nodeId !== labelEntryId)
        || !matchesLibraryMutationScope(event, accountScope, backendScope, libraryId)) return;
      const read = ++latestRead;
      const entries = await readNodeFileLabelBadges(libraryId, [labelEntryId]);
      if (read !== latestRead || entries.some(entry => entry.tags.some(tag => tag.id === label.id))) return;
      currentTab.current.pages.removeLabel(labelEntryId);
      currentTab.current.onNavigate?.();
      setHistory(previous => previous.locations[1]?.labelEntryId === labelEntryId
        ? { locations: [previous.locations[0]], index: 0 }
        : previous);
    });
    return () => {
      latestRead += 1;
      unsubscribe();
    };
  }, [accountScope, label.id, labelEntryId, libraryId]);

  function enterFolder(folder: FileLabelResult, previous: BrowseLocation, entryId?: number) {
    onNavigate?.();
    setHistory(({ locations, index }) => {
      const next = locations.slice();
      next[index] = previous;
      if (next[index + 1]?.folder?.id === folder.id) return { locations: next, index: index + 1 };
      next.length = index + 1;
      next.push(newLocation(folder, entryId));
      return { locations: next, index: index + 1 };
    });
  }

  function jumpTo(target: number, previous: BrowseLocation) {
    if (target === history.index) return;
    onNavigate?.();
    setHistory(({ locations, index }) => {
      if (target === 0) return { locations: [locations[0]], index: 0 };
      const next = locations.slice();
      next[index] = previous;
      return { locations: next, index: target };
    });
  }

  return history.locations.map((location, index) => {
    const current = index === history.index;
    // Keep the two common Back destinations warm without mounting the entire trail.
    if (!current && index !== 0 && index !== history.index - 1) return null;
    return <LocationResults key={location.folder?.id ?? 'label'} {...props}
      locationCapture={currentLocation} current={current} pages={pages} location={location} mode={mode} onMode={changeView} gridStyle={gridSize.style}
      history={history.locations} currentIndex={history.index} onEnter={enterFolder} onJump={jumpTo} />;
  });
}

interface LocationResultsProps extends FileLabelResultsProps {
  locationCapture: { current: (() => BrowseLocation) | undefined };
  current: boolean;
  location: BrowseLocation; pages: LabelPages; mode: ViewMode; onMode: (mode: ViewMode) => void;
  gridStyle: CSSProperties;
  history: readonly BrowseLocation[];
  currentIndex: number;
  onEnter: (folder: FileLabelResult, previous: BrowseLocation, labelEntryId?: number) => void;
  onJump: (index: number, previous: BrowseLocation) => void;
}

function LocationResults(props: LocationResultsProps) {
  const workspaceVisible = useContext(WorkspaceVisibilityContext);
  const visible = props.current && workspaceVisible;
  const [retainWhileHidden, setRetainWhileHidden] = useState(visible);
  useEffect(() => {
    if (visible) {
      setRetainWhileHidden(true);
      return;
    }
    if (retainWhileHidden) {
      const timeout = setTimeout(() => setRetainWhileHidden(false), 120_000);
      return () => clearTimeout(timeout);
    }
  }, [retainWhileHidden, visible]);
  if (!props.current && !retainWhileHidden) return null;
  return <LocationContent {...props} visible={visible} retainPreviews={visible || retainWhileHidden} />;
}

function LocationContent({
  current, visible, retainPreviews, location, locationCapture, pages, mode, onMode, history, currentIndex, onEnter, onJump, gridStyle,
  libraryId, accountScope = null, label, renderToolbar, onOpen, onReveal, onRemove,
}: LocationResultsProps & { visible: boolean; retainPreviews: boolean }) {
  const { locale, t } = useI18n();
  const dateFormat = getDateTimeFormatter(locale, { dateStyle: 'short', timeStyle: 'short' });
  const { openMode } = useContext(DisplayContext)!;
  const [focusKey, setFocusKey] = useState(location.selected);
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => location.selectedKeys ?? (location.selected ? [location.selected] : []));
  const rangeAnchor = useRef(location.selected);
  function selectOne(key: string) {
    setFocusKey(key);
    setSelectedKeys([key]);
    rangeAnchor.current = key;
  }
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
  const searchField = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  const restored = useRef(false);
  const snapshot = useSyncExternalStore(visible ? pages.subscribe : skipPageUpdates, pages.snapshot);
  const top = snapshot.get(labelPageKey(folderId, keyword));
  const menuScope = JSON.stringify([label.id, folderId, keyword, mode, openMode]);
  const { fallback, closeMenu, openMenu } = useViewerContextMenu(visible, menuScope, libraryId, pages.revision);
  const download = useLibraryDownload(visible, libraryId, menuScope, pages.revision);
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
  const previewNodes = useMemo(() => nodeRows.map(row => row.node), [nodeRows]);
  const { videoSources, documentPreviews, getCover, thumbnailLoadFailed, getArtworkCoverId } = useFileListPreviews({
    viewportRef: viewport, libraryId, accountScope, folderNodeId: folderId ?? label.id,
    reloadToken: pages.revision, active: visible, retainPreviews,
    nodes: previewNodes, artworkNodes: isGrid ? top?.entries : undefined, variant: isGrid ? 'cover' : 'grid',
  });
  const focused = nodeRows.some(row => row.key === focusKey) ? focusKey : nodeRows[0]?.key;
  const marquee = useGridMarquee(visible && isGrid ? JSON.stringify([folderId, keyword]) : null, selectedKeys, keys => {
    setSelectedKeys(keys);
    setFocusKey(keys.at(-1));
    rangeAnchor.current = keys[0];
    const last = keys.at(-1);
    if (last) viewport.current?.querySelector<HTMLElement>(`[data-result-key="${last}"]`)?.focus({ preventScroll: true });
  });
  const highlighted = new Set(marquee.visibleKeys);

  function modifiedSelection(event: MouseEvent<HTMLElement> | undefined, key: string) {
    if (!event || !(event.metaKey || event.ctrlKey || event.shiftKey)) return false;
    if (event.shiftKey) {
      const from = nodeRows.findIndex(row => row.key === rangeAnchor.current);
      const to = nodeRows.findIndex(row => row.key === key);
      const range = from < 0 ? [key] : nodeRows.slice(Math.min(from, to), Math.max(from, to) + 1).map(row => row.key);
      setSelectedKeys(event.metaKey || event.ctrlKey ? [...new Set([...selectedKeys, ...range])] : range);
      rangeAnchor.current ??= key;
    } else {
      setSelectedKeys(keys => keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key]);
      rangeAnchor.current = key;
    }
    setFocusKey(key);
    return true;
  }

  useLayoutEffect(() => {
    if (!current) {
      restored.current = false;
      return;
    }
    if (!visible || restored.current || !viewport.current) return;
    if ((location.scroll || location.selected) && (!top || top.loading)) return;
    restored.current = true;
    viewport.current.scrollTop = location.scroll;
    const returnRow = location.selected && viewport.current.querySelector<HTMLElement>(`[data-result-key="${location.selected}"]`);
    if (returnRow) returnRow.focus({ preventScroll: true });
    else if (location.folder || location.selected) {
      (activeCrumb.current ?? searchField.current)?.focus({ preventScroll: true });
    }
  }, [current, location, top, visible]);

  useLayoutEffect(() => {
    if (visible) activeCrumb.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [visible, currentIndex]);

  function readLocation(returnTo?: string): BrowseLocation {
    return { ...location, filter, selected: returnTo ?? focusKey, selectedKeys: returnTo ? [returnTo] : selectedKeys, expanded, scroll: viewport.current?.scrollTop ?? 0 };
  }

  useLayoutEffect(() => {
    if (!current) return;
    const capture = () => ({ ...location, filter, selected: focusKey, selectedKeys, expanded, scroll: viewport.current?.scrollTop ?? location.scroll });
    locationCapture.current = capture;
    return () => { if (locationCapture.current === capture) locationCapture.current = undefined; };
  }, [current, expanded, filter, location, locationCapture, focusKey, selectedKeys]);

  function enterDirectory(row: NodeRow) {
    onEnter(row.node, readLocation(row.key), row.labelEntryId);
  }

  function activate(row: NodeRow, gridGesture = false) {
    selectOne(row.key);
    const browseFolder = openMode === 'folder' || (openMode === 'view-default' && gridGesture);
    if (row.node.type === 'dir' && (browseFolder || !isBuiltInDirectory(row.node))) enterDirectory(row);
    else if (canOpen(row.node)) onOpen(row.node);
  }

  function toggle(row: NodeRow) {
    selectOne(row.key);
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  }

  function showMenu(event: MouseEvent<HTMLElement>, row: NodeRow) {
    selectOne(row.key);
    const result = row.node;
    const tagged = Array.from(snapshot.values()).some(page => page.parentId === null && page.entries.some(entry => entry.id === result.id));
    const primary: ViewerMenuAction[] = [];
    if (canOpen(result)) primary.push({ key: 'open', label: t('tags.results.open'), actionIcon: 'open', onClick: () => activate(row) });
    if (isBuiltInDirectory(result)) {
      primary.push(openMode === 'folder' ? {
        key: 'open-built-in', label: t('tags.results.openBuiltIn'), actionIcon: 'open', onClick: () => onOpen(result),
      } : {
        key: 'open-raw-folder', label: t('files.menu.openRawFolder'), actionIcon: 'open-raw-folder', onClick: () => enterDirectory(row),
      });
    }
    openMenu(event, buildViewerNodeMenu(t, {
      primary,
      locate: { key: 'locate', onClick: () => onReveal(result) },
      download: isDownloadExcluded(result) ? undefined : () => download({ id: result.id, type: result.type, name: getFullName(result) }),
      labels: tagged ? [{
        key: 'remove-label', label: t('tags.results.remove'), actionIcon: 'file-labels',
        onClick: async () => {
          await onRemove(result);
          pages.removeLabel(result.id);
        },
      }] : [],
    }));
  }

  function moveFocus(key?: string) {
    if (!key) return;
    selectOne(key);
    viewport.current?.querySelector<HTMLElement>(`[data-result-key="${key}"]`)?.focus();
  }

  function handleKey(event: KeyboardEvent<HTMLElement>, row: NodeRow) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      setSelectedKeys(nodeRows.map(item => item.key));
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target !== event.currentTarget && (event.key === 'Enter' || event.key === ' ')) return;
    const index = nodeRows.findIndex(item => item.key === row.key);
    const direction = event.key;
    if (direction === 'Enter') {
      if (!event.repeat) activate(row, isGrid);
    } else if (direction === ' ') selectOne(row.key);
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
    <ResultsFrame hidden={!current} aria-label={folder ? `${label.name} · ${folder.name}` : t('tags.results.label', { name: label.name })}>
      {visible && renderToolbar(
        <FileLabelToolbarControls mode={mode} onMode={onMode} filter={filter} onFilter={setFilter}
          folder={Boolean(folder)} focusRef={searchField} />
      )}
      {current && folder && (
        <ResultsPathBar>
          <ResultsBreadcrumb aria-label={t('tags.results.breadcrumb')}>
            <ol>
              {history.map(({ folder: item }, index) => {
                const isCurrent = index === currentIndex;
                return <li key={item?.id ?? 'label'}>
                  {index > 0 && <span className="file-label-path-separator" aria-hidden="true">/</span>}
                  <button type="button" className={item ? undefined : 'file-label-path-root'}
                    title={item?.name ?? label.name} aria-label={item ? undefined : t('tags.results.tagName', { name: label.name })}
                    aria-current={isCurrent ? 'location' : undefined} data-forward={index > currentIndex || undefined}
                    ref={isCurrent ? activeCrumb : undefined} onClick={() => onJump(index, readLocation())}>
                    {item ? <span>{item.name}</span> : <FileLabelSwatch color={label.color} presetKey={label.presetKey} />}
                  </button>
                </li>;
              })}
            </ol>
          </ResultsBreadcrumb>
        </ResultsPathBar>
      )}
      <ResultsScroll ref={setViewport} data-workspace-scroll data-scroll-under-tabs={current && isGrid && !folder ? '' : undefined}
        aria-busy={top?.loading} onPointerDown={marquee.onPointerDown}
        onDragStart={isGrid ? event => event.preventDefault() : undefined}>
        {!isGrid && nodeRows.length > 0 && <ResultColumns aria-hidden="true">
          <span>{t('tags.results.name')}</span><span /><span>{t('tags.results.location')}</span><span className="file-label-column-kind">{t('tags.results.type')}</span><span className="file-label-column-date">{t('tags.results.updatedAt')}</span>
        </ResultColumns>}
        <ResultsList role={isGrid ? undefined : 'tree'} aria-multiselectable={isGrid ? undefined : true} aria-label={isGrid ? undefined : t('tags.results.tree')}
          className={isGrid ? 'file-label-results-grid' : undefined} style={isGrid ? gridStyle : undefined}>
          {rows.map(row => {
            if (!('node' in row)) return <PageFooter key={row.key} end={row} pages={pages} visible={visible} viewport={viewport} automatic={row.depth === 0} />;
            const result = row.node;
            const isDirectory = result.type === 'dir';
            const name = getFullName(result);
            const path = getDirectoryPath(result.path);
            const tags = badgesByNode.get(result.id) ?? (folderId === null && row.depth === 0 ? [label] : undefined);
            const isExpanded = !isGrid && expanded.has(row.key);
            const props = {
              'aria-label': t('tags.results.entry', { name, path }), 'data-file-label-result': result.id, 'data-result-key': row.key,
              'data-file-label-node-id': result.id, 'data-grid-select-key': row.key,
              tabIndex: focused === row.key ? 0 : -1,
              onFocus: () => setFocusKey(row.key),
              onContextMenu: (event: MouseEvent<HTMLElement>) => showMenu(event, row),
              onKeyDown: (event: KeyboardEvent<HTMLElement>) => handleKey(event, row),
            };
            const thumbnail = getCover(result.id);
            const documentPreview = documentPreviews.get(result.id);
            const preview = thumbnail
              ? <img className="file-label-thumbnail" src={thumbnail.url} alt="" decoding="async" draggable={false} onError={() => thumbnailLoadFailed(result.id, thumbnail.url)} />
              : documentPreview && <FileLabelDocumentThumbnail preview={documentPreview} grid={isGrid} name={name} />;
            if (isGrid) {
              const caption = <FileGridCaption title={name} tags={tags} />;
              if (isFileLabelVideoPreviewSupported(result)) {
                return <FileLabelVideoCard key={JSON.stringify([row.key, result.updatedAt, pages.revision])} retainPreviews={retainPreviews} {...props} nodeId={result.id} name={name}
                  sources={visible ? videoSources : null} selected={highlighted.has(row.key)} caption={caption} fallback={<FileGridPaper name={name} />}
                  onSelect={event => { if (!modifiedSelection(event, row.key)) selectOne(row.key); }} onOpen={() => activate(row, true)} />;
              }
              const openOnDoubleClick = isDirectory || resolveNodeFileIdentity(result).previewKind === 'video';
              const coverId = isDirectory ? getArtworkCoverId(result.id) : undefined;
              const folderArtwork = isDirectory ? getFileLabelFolderArtwork(
                result.builtInType, result.archiveMode, getCover(coverId)?.url, url => thumbnailLoadFailed(coverId, url),
              ) ?? getFileLabelFolderArtwork() : undefined;
              return <ResultCard key={row.key} {...props} type="button" aria-pressed={highlighted.has(row.key)} data-selected={highlighted.has(row.key)}
                onClick={event => {
                  if (event.detail >= 2 || modifiedSelection(event, row.key)) return;
                  if (openOnDoubleClick && event.detail > 0) selectOne(row.key);
                  else activate(row, true);
                }}
                onDoubleClick={openOnDoubleClick ? () => activate(row, true) : undefined}
                data-artwork-node-id={isBuiltInDirectory(result) ? result.id : undefined}
                data-cover-node-id={isFileListThumbnailSupported(result) ? result.id : undefined}>
                <PreviewSlot>
                  {preview ?? folderArtwork ?? <FileGridPaper name={name} />}
                </PreviewSlot>
                {caption}
              </ResultCard>;
            }
            const icon = getResultIcon(result, isExpanded);
            const kind = getNodeTypeLabel(result, t);
            const updatedAt = getDisplayDate(dateFormat, result.updatedAt);
            return <ResultRow key={row.key} {...props} role="treeitem" aria-level={row.depth + 1} aria-selected={highlighted.has(row.key)}
              data-cover-node-id={isFileListThumbnailSupported(result) ? result.id : undefined}
              aria-expanded={isDirectory ? isExpanded : undefined} className={highlighted.has(row.key) ? 'is-selected' : undefined}
              style={{ '--result-depth': row.depth } as CSSProperties} onClick={event => { if (!modifiedSelection(event, row.key)) selectOne(row.key); }}>
              <span className="file-label-row-name">
                {isDirectory ? <button className="file-label-disclosure" type="button" tabIndex={-1} aria-label={t(isExpanded ? 'tags.results.collapse' : 'tags.results.expand', { name })}
                  data-expanded={isExpanded} onClick={event => { event.stopPropagation(); if (event.detail < 2) toggle(row); }}>
                  <IconChevronRightStroked aria-hidden="true" />
                </button> : <span className="file-label-disclosure" aria-hidden="true" />}
                <button type="button" tabIndex={-1} className="file-label-node" title={name}
                  onClick={event => { event.stopPropagation(); if (event.detail < 2 && !modifiedSelection(event, row.key)) activate(row); }}>
                  <ResultIconSlot aria-hidden="true">{isFileLabelVideoPreviewSupported(result)
                    ? <FileLabelVideoPoster nodeId={result.id} updatedAt={result.updatedAt} sources={videoSources} fallback={icon} />
                    : preview ?? icon}</ResultIconSlot><span className="file-label-cell">{name}</span>
                </button>
              </span>
              <span className="file-label-column-dots"><FileLabelDots tags={tags} /></span>
              <span className="file-label-cell file-label-secondary" title={path}>{path}</span>
              <span className="file-label-cell file-label-secondary file-label-column-kind" title={kind}>{kind}</span>
              <span className="file-label-cell file-label-secondary file-label-column-date" title={updatedAt}>{updatedAt}</span>
            </ResultRow>;
          })}
        </ResultsList>
        {marquee.box}
      </ResultsScroll>
      <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t('tags.results.menu')} />
    </ResultsFrame>
  );
}
