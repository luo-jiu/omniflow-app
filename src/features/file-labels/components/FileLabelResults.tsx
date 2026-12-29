import { useI18n } from '@/shared/i18n/react';
import type { BrowseLocation, FileLabelTransferSessions } from '../services/file-label-transfer';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ListGridMode as ViewMode } from '@/components/ui/list-grid-switch';
import { useListGridMode } from '@/components/ui/use-list-grid-mode';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import { API_CONFIG } from '@/config/api';
import { isMediaDirectoryType } from '@/shared/file-viewer-types';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { useDebouncedTagKeyword } from '@/features/tag-management/hooks/useLibraryTagPage';
import { readNodeFileLabelBadges, type TagItem } from '@/features/tag-management/services/tag.api';
import { useFileListPreviews } from '../hooks/useFileListPreviews';
import { useFileResultTree, type NodeRow } from '../hooks/useFileResultTree';
import { useFilePreviewRetention } from '../hooks/useFilePreviewRetention';
import { useFileLabelGridSize, useFileLabelGridZoom } from '../hooks/useFileLabelGridSize';
import { useFileLabelOpenMode, type FileLabelOpenMode } from '../hooks/useFileLabelOpenMode';
import { useViewerFileLabelBadges } from '../hooks/useViewerFileLabelBadges';
import type { FileLabelResult } from '../services/file-label-results.api';
import { createLabelPages } from '../services/file-label-pages';
import { getFileLabelOrderKey } from '../services/file-label-quick-actions';
import {
  ResultsBreadcrumb, ResultsFrame, ResultsPathBar, ResultsScroll,
} from './file-label-results.styles';
import { FileResults } from './FileResults';
import { FileLabelToolbarControls } from './FileLabelToolbarControls';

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
  onRemove: (nodeIds: number[]) => Promise<number[]>;
  onNavigate?: () => void;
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
  const { mode, changeView } = useListGridMode(storageKey, 'list');
  const display = useMemo(() => ({ mode, openMode, changeView, gridSize }), [mode, openMode, changeView, gridSize]);
  return <DisplayContext.Provider value={display}>{children}</DisplayContext.Provider>;
}

export function FileLabelResults(props: FileLabelResultsProps) {
  const shared = useContext(DisplayContext);
  const { t } = useI18n();
  const { label, libraryId } = props;
  if (label.usage !== 'file_label' || label.libraryId !== libraryId || label.deleted || label.legacy
    || !Number.isSafeInteger(label.id) || (label.id <= 0 && !label.presetKey)) {
    return <span role="alert">{t('tags.results.invalidFilter')}</span>;
  }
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
  const retainPreviews = useFilePreviewRetention(visible);
  if (!props.current && !retainPreviews) return null;
  return <LocationContent {...props} visible={visible} retainPreviews={retainPreviews} />;
}

function LocationContent({
  current, visible, retainPreviews, location, locationCapture, pages, mode, onMode, history, currentIndex, onEnter, onJump, gridStyle,
  libraryId, accountScope = null, label, renderToolbar, onOpen, onReveal, onRemove,
}: LocationResultsProps & { visible: boolean; retainPreviews: boolean }) {
  const { t } = useI18n();
  const { openMode } = useContext(DisplayContext)!;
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
  const menuScope = JSON.stringify([label.id, folderId, keyword, mode, openMode]);
  const tree = useFileResultTree({
    pages, folderId, keyword, viewport, visible, current, isGrid, scope: menuScope,
    initialExpanded: location.expanded, initialFocus: location.selected, initialSelection: location.selectedKeys,
  });
  const { expanded, previewNodes, selection, top, snapshot } = tree;
  const previews = useFileListPreviews({
    viewportRef: viewport, libraryId, accountScope, folderNodeId: folderId ?? label.id,
    reloadToken: pages.revision, active: visible, retainPreviews,
    nodes: previewNodes, layout: mode,
  });
  const { focusKey, selectedKeys, selectOne } = selection;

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

  function taggedRows(targets: NodeRow[]) {
    const tagged = new Set<number>();
    for (const page of snapshot.values()) {
      if (page.parentId === null) for (const entry of page.entries) tagged.add(entry.id);
    }
    return targets.filter(({ node }) => tagged.has(node.id) || badgesByNode.get(node.id)?.some(tag => tag.id === label.id));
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
        aria-busy={top?.loading} onPointerDown={selection.onPointerDown}
        onDragStart={isGrid ? event => event.preventDefault() : undefined}>
        <FileResults tree={tree} gridStyle={isGrid ? gridStyle : undefined} previews={previews}
          getTime={({ node }) => Date.parse(node.updatedAt ?? '')}
          getTags={({ node, depth }) => badgesByNode.get(node.id) ?? (folderId === null && depth === 0 ? [label] : undefined)}
          active={visible} scope={menuScope} libraryId={libraryId} revision={pages.revision}
          onOpen={activate} onReveal={onReveal} canOpen={canOpen}
          alternateOpen={row => !isBuiltInDirectory(row.node) ? undefined : openMode === 'folder' ? {
            key: 'open-built-in', label: t('tags.results.openBuiltIn'), actionIcon: 'open', onClick: () => onOpen(row.node),
          } : {
            key: 'open-raw-folder', label: t('files.menu.openRawFolder'), actionIcon: 'open-raw-folder', onClick: () => enterDirectory(row),
          }}
          removal={{ kind: 'label', eligible: taggedRows, run: async targets => {
            const removed = await onRemove(targets.map(({ node }) => node.id));
            pages.removeLabel(removed);
            return removed;
          } }} />
      </ResultsScroll>
    </ResultsFrame>
  );
}
