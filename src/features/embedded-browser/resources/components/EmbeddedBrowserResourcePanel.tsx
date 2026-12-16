import { isServiceWorkerTimingResource } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { dispatchWithFeedback } from '../../external-tools/services/dispatch-with-feedback';
import { useI18n } from '@/shared/i18n/react';
import { getNumberFormatter, type MessageKey } from '@/shared/i18n';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { CompactSelect } from '@/components/ui/compact-select';
import { playerMediaUrl } from '../../../../../electron/service/embedded-browser/contracts/resource-players';
import { resolveResourcePlayerGroups } from '../model/resource-player-groups';
import PanelShell from './EmbeddedBrowserResourcePanel.styles';
import EmbeddedBrowserCatchToolkitCard from './EmbeddedBrowserCatchToolkitCard';
import EmbeddedBrowserResourceBulkBar from './EmbeddedBrowserResourceBulkBar';
import EmbeddedBrowserResourceCard from './EmbeddedBrowserResourceCard';
import EmbeddedBrowserHlsDownloads from './EmbeddedBrowserHlsDownloads';
import { isHlsResource } from '../services/embedded-browser-resource-manifest-actions';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import { useProcessCaptureSelection, type CaptureProcessingActions } from '../hooks/useProcessCaptureSelection';
import { getCapturePanelSession, type CapturePanelSession } from '../model/capture-panel-session';
import { useEmbeddedBrowserResources } from '../hooks/useEmbeddedBrowserResources';
import { useCapturedResourceSaveDialog } from '../hooks/useCapturedResourceSaveDialog';
import { isHttpResource } from '../services/embedded-browser-resource-request';
import {
  listEmbeddedBrowserEnabledExternalTools,
  subscribeEmbeddedBrowserExternalToolsUpdated,
} from '@/features/embedded-browser/external-tools/services/embedded-browser-external-tool.api';
import {
  clearEmbeddedBrowserCacheAndReload,
  reloadEmbeddedBrowserWithDeepSearch,
  resetEmbeddedBrowserPageStorageAndReload,
} from '../services/embedded-browser-resource.api';
import {
  createEmbeddedBrowserResourceSections,
  isMseCapturedResource,
  isPageContextManagedResource,
  isTransportStreamResource,
  type EmbeddedBrowserResourceSection,
} from '../model/embedded-browser-resource.presentation';
import {
  saveSelectedResources,
  formatResourceTitle,
  getResourceExtensionFilterKey,
  matchesResourceFilter,
} from '../services/embedded-browser-resource-panel-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import type { BufferedSaveNotice } from '../hooks/useBufferedLibraryImport';

type EmbeddedBrowserResourcePanelProps = CaptureProcessingActions & {
  activeTabId: string | null;
  className?: string;
  currentPageUrl?: string;
  libraryId?: number;
  host?: BrowserWorkspaceHost;
  savePreferenceKey?: string | null;
  hlsMode?: import('@/shared/browser-transfer-buffer').HlsSaveMode;
  onSaveToLibrary?: (trackId: string, audioTrackId?: string) => void;
  librarySaveBusy?: boolean;
  librarySaveNotice?: BufferedSaveNotice | null;
};

type CaptureAction = 'network' | 'buffered' | 'search' | 'clear' | 'cache' | 'reset';

const RESOURCE_FILTER_STORAGE_KEY = 'embedded-browser:resource-filter-regex';
const RESOURCE_DEDUPE_SAME_NAME_STORAGE_KEY = 'embedded-browser:resource-dedupe-same-name';
const RESOURCE_SHOW_IMAGES_STORAGE_KEY = 'embedded-browser:resource-show-images';
const RESOURCE_SHOW_TS_STORAGE_KEY = 'embedded-browser:resource-show-ts';
const legacyMediaExtensions = 'm3u8|m3u|mpd|m4s|mp4|m4v|m4a|mp3|aac|flac|wav|ogg|oga|ogv|webm|mkv|mov|avi|ts|flv|hlv|f4v|wma|mpeg|wmv|asf|movie|divx|mpeg4|vid|weba|opus|acc|3gp|vtt|srt';
const mediaExtensions = legacyMediaExtensions + '|ass|ssa|ttml|lrc|qrc|krc|yrc|trc|ksc|sbv|dfxp|smi|sami|scc|stl|sub|idx|sup|lyric|lyrics|webvtt';
const LEGACY_DEFAULT_MEDIA_RESOURCE_REGEX = String.raw`(blob:|key|base64key|\.((${legacyMediaExtensions}))(?:$|[?#]))`;
const PREVIOUS_MEDIA_RESOURCE_REGEX = String.raw`(blob:|key|base64key|\.((${mediaExtensions}))(?:$|[?#]))`;
// The searchable fields are newline-delimited. A playlist may also be identifiable only by its MIME type.
const DEFAULT_MEDIA_RESOURCE_REGEX = String.raw`(blob:|key|base64key|\.(${mediaExtensions})(?=$|[?#\n])|application\/(?:vnd\.apple\.mpegurl|x-mpegurl|mpegurl|octet-stream-m3u8)(?=[;\s]|$))`;

function loadResourceFilterDraft() {
  const value = window.localStorage.getItem(RESOURCE_FILTER_STORAGE_KEY);
  if (value === LEGACY_DEFAULT_MEDIA_RESOURCE_REGEX || value === PREVIOUS_MEDIA_RESOURCE_REGEX) {
    window.localStorage.setItem(RESOURCE_FILTER_STORAGE_KEY, DEFAULT_MEDIA_RESOURCE_REGEX);
    return DEFAULT_MEDIA_RESOURCE_REGEX;
  }
  return String(value || DEFAULT_MEDIA_RESOURCE_REGEX);
}

function loadDedupeSameName() {
  return window.localStorage.getItem(RESOURCE_DEDUPE_SAME_NAME_STORAGE_KEY) !== 'false';
}

function getSameNameDedupeKey(resource: EmbeddedBrowserCapturedResource) {
  const size = resource.contentLength || 0;
  // Playlists for distinct renditions can have the same filename and response length.
  if (resource.kind === 'manifest' || size <= 0) {
    return `${resource.source}::${resource.id}`;
  }
  return [
    resource.source,
    formatResourceTitle(resource).trim().toLowerCase(),
    String(size),
  ].join('::');
}

const SECTION_PAGE_SIZE = 16;

function ResourceSection({ section, children, initiallyCollapsed, session, pageScope }: {
  session: CapturePanelSession;
  pageScope: string;
  initiallyCollapsed: boolean;
  section: EmbeddedBrowserResourceSection;
  children: (resource: EmbeddedBrowserCapturedResource) => React.ReactNode;
}) {
  const { locale, t } = useI18n();
  const headingId = React.useId();
  const countId = headingId + '-count';
  const saved = session.sections.get(section.key);
  const [collapsed, setCollapsed] = React.useState(saved?.scope === pageScope ? saved.collapsed : initiallyCollapsed);
  const [requestedPage, setRequestedPage] = React.useState(saved?.scope === pageScope ? saved.page : 0);
  React.useLayoutEffect(() => {
    session.sections.set(section.key, { scope: pageScope, collapsed, page: requestedPage });
  }, [collapsed, pageScope, requestedPage, section.key, session]);
  const sectionElement = React.useRef<HTMLDivElement>(null);
  const total = section.items.length;
  const lastPage = Math.ceil(total / SECTION_PAGE_SIZE) - 1;
  const page = Math.min(requestedPage, lastPage);
  const start = page * SECTION_PAGE_SIZE;
  const end = Math.min(total, start + SECTION_PAGE_SIZE);
  const title = section.groupLabel ?? (section.player ? t('capture.section.playerTracks', { player: section.player }) : t(section.title));

  function changePage(nextPage: number) {
    const element = sectionElement.current;
    const viewport = element?.closest('.resource-panel-body');
    if (element && viewport && element.getBoundingClientRect().top < viewport.getBoundingClientRect().top) {
      element.scrollIntoView({ block: 'start', inline: 'nearest' });
    }
    setRequestedPage(nextPage);
  }

  return (
    <div className="resource-section" ref={sectionElement} role="group" aria-labelledby={headingId}>
      <div className={lastPage > 0 ? 'resource-section-header is-paged' : 'resource-section-header'}>
        <div className="resource-section-title-row">
          <button type="button" id={headingId} className="resource-section-disclosure" aria-expanded={!collapsed}
            aria-describedby={countId} onClick={() => setCollapsed(!collapsed)}>
            {title}
            <OutlineIcon name={collapsed ? 'chevron-right' : 'chevron-down'} inheritColor />
          </button>
          {!collapsed && lastPage > 0 ? (
            <div className="resource-section-paging">
              <span id={countId} aria-live="polite">{t('capture.section.range', { start: start + 1, end, total })}</span>
              <button type="button" className="resource-card-btn" disabled={page === 0}
                title={t('capture.section.previous', { section: title })} aria-label={t('capture.section.previous', { section: title })}
                onClick={() => changePage(page - 1)}><OutlineIcon name="chevron-left" inheritColor /></button>
              <button type="button" className="resource-card-btn" disabled={page === lastPage}
                title={t('capture.section.next', { section: title })} aria-label={t('capture.section.next', { section: title })}
                onClick={() => changePage(page + 1)}><OutlineIcon name="chevron-right" inheritColor /></button>
            </div>
          ) : <div id={countId} className="resource-section-count">{getNumberFormatter(locale).format(total)}</div>}
          {!collapsed && <span className="resource-section-size">{t('media.capture.selectionList.size')}</span>}
        </div>
      </div>
      {!collapsed && <div role="list" aria-labelledby={headingId} className="resource-section-rows">
        {section.items.slice(start, end).map(children)}
      </div>}
    </div>
  );
}

const EmbeddedBrowserResourcePanel: React.FC<EmbeddedBrowserResourcePanelProps> = ({
  activeTabId,
  className,
  currentPageUrl = '',
  libraryId, host, savePreferenceKey, hlsMode = 'auto',
  onOpenHlsDownloadWorkspace,
  onOpenMpdDownloadWorkspace,
  onOpenMediaProcessing,
  onSaveToLibrary,
  librarySaveBusy,
  librarySaveNotice,
}) => {
  const { locale, t } = useI18n();
  const feedback = useBrowserWindowFeedback();
  const { toast: Toast, writeText } = feedback;
  const session = React.useMemo(() => getCapturePanelSession(activeTabId, libraryId, savePreferenceKey),
    [activeTabId, libraryId, savePreferenceKey]);
  const listViewport = React.useRef<HTMLDivElement>(null);
  const {
    captureEnabled,
    playerInventory,
    hasSnapshot,
    bufferedCaptureEnabled,
    clearResources,
    deepCaptureEnabled,
    loading,
    resources: capturedResources,
    startBufferedCapture,
    stopBufferedCapture,
    stopDeepCapture,
    startCapture,
    startDeepCapture,
    stopCapture,
  } = useEmbeddedBrowserResources(activeTabId);
  const [showTs, setShowTs] = React.useState(() => window.localStorage.getItem(RESOURCE_SHOW_TS_STORAGE_KEY) === 'true');
  const [showImages, setShowImages] = React.useState(() => window.localStorage.getItem(RESOURCE_SHOW_IMAGES_STORAGE_KEY) !== 'false');
  const regularResources = React.useMemo(() => capturedResources.filter(item => !isMseCapturedResource(item)), [capturedResources]);
  const { resources, hiddenImages, hiddenTs } = React.useMemo(() => {
    const visible: EmbeddedBrowserCapturedResource[] = [];
    let hiddenImages = 0;
    let hiddenTs = 0;
    for (const resource of regularResources) {
      if (!showImages && resource.kind === 'image') hiddenImages++;
      else if (!showTs && isTransportStreamResource(resource)) hiddenTs++;
      else visible.push(resource);
    }
    return { resources: visible, hiddenImages, hiddenTs };
  }, [regularResources, showImages, showTs]);
  const [manifestLinks, setManifestLinks] = React.useState<Map<string, string[]>>(() => new Map());
  const rememberLinks = React.useCallback((id: string, urls: string[]) => setManifestLinks(previous => {
    const known = previous.get(id);
    if (known?.length === urls.length && known.every((url, index) => url === urls[index])) return previous;
    return new Map(previous).set(id, urls);
  }), []);
  React.useEffect(() => {
    const ids = new Set(regularResources.map(resource => resource.id));
    setManifestLinks(previous => Array.from(previous.keys()).every(id => ids.has(id))
      ? previous : new Map(Array.from(previous).filter(([id]) => ids.has(id))));
  }, [regularResources]);
  const playerOwners = React.useMemo(() => resolveResourcePlayerGroups(regularResources, playerInventory, manifestLinks),
    [regularResources, playerInventory, manifestLinks]);
  const playerScope = JSON.stringify([activeTabId, playerInventory?.document, playerInventory?.pickRevision, playerInventory?.picked]);
  const [playerChoice, setPlayerChoice] = React.useState(session.playerChoice);
  const requestedPlayer = playerChoice?.scope === playerScope ? playerChoice.id : playerInventory?.picked || -1;
  const selectedPlayer = playerInventory?.players.length && (requestedPlayer <= 0 || playerInventory.players.some(p => p.id === requestedPlayer))
    ? requestedPlayer : -1;
  const bufferedTracks = React.useMemo(() => capturedResources.filter(isMseCapturedResource), [capturedResources]);
  const [view, setView] = React.useState(session.view);
  const [downloadCount, setDownloadCount] = React.useState(0);
  const [hlsSelections, setHlsSelections] = React.useState(() => session.hlsSelections);
  const pendingDownload = React.useRef<{ tabId: string | null }>();

  const beginHlsSave = React.useCallback(() => {
    const operation = { tabId: activeTabId };
    pendingDownload.current = operation;
    return () => { if (pendingDownload.current === operation) pendingDownload.current = undefined; };
  }, [activeTabId]);
  const showStartedDownload = React.useCallback((tabId: string) => {
    if (pendingDownload.current?.tabId === tabId) {
      pendingDownload.current = undefined;
      setView('downloads');
      setPreviewId(null);
    }
  }, []);
  React.useEffect(() => {
    if (!hasSnapshot) return;
    const ids = new Set(resources.map(resource => resource.id));
    setHlsSelections(previous => Array.from(previous.keys()).some(id => !ids.has(id))
      ? new Map(Array.from(previous).filter(([id]) => ids.has(id))) : previous);
  }, [hasSnapshot, resources]);
  const [previewId, setPreviewId] = React.useState(session.previewId);
  const [showOptions, setShowOptions] = React.useState(session.showOptions);
  const optionsId = React.useId();
  const [pendingReload, setPendingReload] = React.useState<'cache' | 'reset' | null>(null);
  const [actionLoading, setActionLoading] = React.useState<CaptureAction | null>(null);
  const [filterDraft, setFilterDraft] = React.useState(loadResourceFilterDraft);
  const [dedupeSameName, setDedupeSameName] = React.useState(loadDedupeSameName);
  const [filterEnabled, setFilterEnabled] = React.useState(session.filterEnabled);
  const [extensionFilterIds, setExtensionFilterIds] = React.useState(session.extensionFilterIds);
  const [expandedResourceIds, setExpandedResourceIds] = React.useState(session.expanded);
  const [selectedResourceIds, setSelectedResourceIds] = React.useState(session.selected);
  React.useLayoutEffect(() => {
    Object.assign(session, { view, selected: selectedResourceIds, expanded: expandedResourceIds,
      previewId, hlsSelections, playerChoice, showOptions, filterEnabled, extensionFilterIds });
  }, [session, view, selectedResourceIds, expandedResourceIds, previewId, hlsSelections, playerChoice, showOptions, filterEnabled, extensionFilterIds]);
  React.useLayoutEffect(() => {
    if (hasSnapshot && view === 'resources' && listViewport.current) listViewport.current.scrollTop = session.scrollTop;
  }, [hasSnapshot, session, view]);
  const [externalToolOptions, setExternalToolOptions] = React.useState<EmbeddedBrowserExternalToolOption[]>([])

  React.useEffect(() => {
    window.localStorage.setItem(RESOURCE_SHOW_TS_STORAGE_KEY, String(showTs));
  }, [showTs]);

  React.useEffect(() => {
    window.localStorage.setItem(RESOURCE_SHOW_IMAGES_STORAGE_KEY, String(showImages));
  }, [showImages]);

  React.useEffect(() => {
    window.localStorage.setItem(RESOURCE_FILTER_STORAGE_KEY, filterDraft);
  }, [filterDraft]);

  React.useEffect(() => {
    window.localStorage.setItem(RESOURCE_DEDUPE_SAME_NAME_STORAGE_KEY, dedupeSameName ? 'true' : 'false');
  }, [dedupeSameName]);

  React.useEffect(() => {
    let cancelled = false
    const loadExternalToolOptions = async () => {
      try {
        const nextOptions = await listEmbeddedBrowserEnabledExternalTools()
        if (!cancelled) {
          setExternalToolOptions(nextOptions)
        }
      } catch {
        if (!cancelled) {
          setExternalToolOptions([])
        }
      }
    }
    void loadExternalToolOptions()
    const unsubscribe = subscribeEmbeddedBrowserExternalToolsUpdated(() => {
      void loadExternalToolOptions()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const filterPattern = React.useMemo(() => {
    try {
      return new RegExp(filterDraft, 'i');
    } catch {
      return null;
    }
  }, [filterDraft]);

  const filterError = React.useMemo(() => {
    try {
      new RegExp(filterDraft, 'i');
      return '';
    } catch (error: any) {
      return error?.message || 'INVALID_REGEXP';
    }
  }, [filterDraft]);

  const regexFilteredResources = React.useMemo(() => {
    if (!filterEnabled || filterError) {
      return [];
    }
    return resources.filter((resource) => matchesResourceFilter(resource, filterPattern));
  }, [filterEnabled, filterError, filterPattern, resources]);

  const dedupedResources = React.useMemo(() => {
    if (!dedupeSameName) {
      return regexFilteredResources;
    }
    const seenKeys = new Set<string>();
    return regexFilteredResources.filter((resource) => {
      const key = getSameNameDedupeKey(resource);
      if (seenKeys.has(key)) {
        return false;
      }
      seenKeys.add(key);
      return true;
    });
  }, [dedupeSameName, regexFilteredResources]);

  const sameNameHiddenCount = regexFilteredResources.length - dedupedResources.length;

  const extensionOptions = React.useMemo(() => {
    const optionCounts = new Map<string, number>();
    dedupedResources.forEach((resource) => {
      const key = getResourceExtensionFilterKey(resource);
      optionCounts.set(key, (optionCounts.get(key) || 0) + 1);
    });
    return Array.from(optionCounts, ([key, count]) => ({ count, key }));
  }, [dedupedResources]);

  React.useEffect(() => {
    if (!filterEnabled || !hasSnapshot) return;
    const availableKeys = new Set(extensionOptions.map((option) => option.key));
    setExtensionFilterIds(previous => previous.every(key => availableKeys.has(key))
      ? previous : previous.filter(key => availableKeys.has(key)));
  }, [extensionOptions, filterEnabled, hasSnapshot]);

  const ruleFilteredResources = React.useMemo(() => {
    if (!extensionFilterIds.length) {
      return dedupedResources;
    }
    const enabledExtensions = new Set(extensionFilterIds);
    return dedupedResources.filter((resource) => (
      enabledExtensions.has(getResourceExtensionFilterKey(resource))
    ));
  }, [extensionFilterIds, dedupedResources]);

  const filteredResources = filterEnabled ? ruleFilteredResources : resources;
  const displayResources = React.useMemo(() => selectedPlayer === -1 ? filteredResources : filteredResources.filter(item =>
    (item.playerDocument === playerInventory?.document ? playerOwners.get(playerMediaUrl(item.url)) || 0 : 0) === selectedPlayer),
  [filteredResources, selectedPlayer, playerInventory?.document, playerOwners]);
  const resourceSections = React.useMemo(() => {
    if (selectedPlayer !== -1 || !playerInventory?.players.length) return createEmbeddedBrowserResourceSections(displayResources);
    const byPlayer = new Map<number, EmbeddedBrowserCapturedResource[]>();
    for (const item of displayResources) {
      const id = (item.playerDocument === playerInventory.document && playerOwners.get(playerMediaUrl(item.url))) || 0;
      const bucket = byPlayer.get(id);
      if (bucket) bucket.push(item);
      else byPlayer.set(id, [item]);
    }
    // Keep the ordinary type sections when the page offers no attributable resources.
    if (![...byPlayer.keys()].some(Boolean)) return createEmbeddedBrowserResourceSections(displayResources);
    const sections: EmbeddedBrowserResourceSection[] = [];
    for (const player of playerInventory.players) {
      const items = byPlayer.get(player.id);
      if (items) sections.push({ key: `ordinary-${playerInventory.document}-${player.id}`, items,
        title: 'capture.players.label', groupLabel: player.label || t('capture.players.numbered', { number: player.id }) });
    }
    const shared = byPlayer.get(0);
    if (shared) sections.push({ key: 'ordinary-public', items: shared, title: 'capture.players.public' });
    return sections;
  }, [displayResources, playerInventory, playerOwners, selectedPlayer, t]);
  const hasPagedSection = resourceSections.some(section => section.items.length > SECTION_PAGE_SIZE);
  const pageScope = JSON.stringify([filterEnabled && [filterDraft, dedupeSameName, extensionFilterIds], selectedPlayer]);
  const expandedIds = React.useMemo(() => new Set(expandedResourceIds), [expandedResourceIds]);
  const selectedIds = React.useMemo(() => new Set(selectedResourceIds), [selectedResourceIds]);
  const selectedResources = React.useMemo(
    () => resourceSections.flatMap(section => section.items.filter(resource => selectedIds.has(resource.id))),
    [resourceSections, selectedIds],
  );
  const captureScope = JSON.stringify([activeTabId, currentPageUrl, libraryId, savePreferenceKey]);
  const processing = useProcessCaptureSelection(
    selectedResources, hlsSelections, captureScope + view + selectedPlayer,
    { onOpenHlsDownloadWorkspace, onOpenMpdDownloadWorkspace, onOpenMediaProcessing },
  );
  React.useEffect(() => {
    if (!hasSnapshot) return;
    const visibleIds = new Set(displayResources.map(resource => resource.id));
    setSelectedResourceIds(previous => previous.every(id => visibleIds.has(id))
      ? previous : previous.filter(id => visibleIds.has(id)));
  }, [displayResources, hasSnapshot]);

  const toggleResourceSelection = React.useCallback((
    resource: EmbeddedBrowserCapturedResource,
  ) => {
    setSelectedResourceIds((previous) => {
      if (previous.includes(resource.id)) {
        return previous.filter((resourceId) => resourceId !== resource.id);
      }
      return [...previous, resource.id];
    });
  }, []);

  const selectAllFilteredResources = React.useCallback(() => {
    setSelectedResourceIds(displayResources.map((resource) => resource.id));
  }, [displayResources]);

  const invertFilteredResourceSelection = React.useCallback(() => {
    setSelectedResourceIds((previous) => {
      const selectedIds = new Set(previous);
      const visibleIds = new Set(displayResources.map((resource) => resource.id));
      const keptHiddenIds = previous.filter((resourceId) => !visibleIds.has(resourceId));
      const invertedVisibleIds = displayResources
        .filter((resource) => !selectedIds.has(resource.id))
        .map((resource) => resource.id);
      return [...keptHiddenIds, ...invertedVisibleIds];
    });
  }, [displayResources]);

  const copySelectedResourceLinks = React.useCallback(async () => {
    if (!selectedResources.length) {
      Toast.warning(t('capture.panel.selectCopy'));
      return;
    }
    try {
      await writeText(selectedResources.map((resource) => resource.url).join('\n'));
      Toast.success(t('capture.panel.copied'));
    } catch {
      Toast.error(t('capture.feedback.copyFailed'));
    }
  }, [Toast, writeText, selectedResources, t]);

  const toggleExtensionFilter = React.useCallback((key: string) => {
    setExtensionFilterIds((previous) => {
      if (previous.includes(key)) {
        return previous.filter((value) => value !== key);
      }
      return [...previous, key];
    });
  }, []);

  const toggleResourceDetails = React.useCallback((
    resource: EmbeddedBrowserCapturedResource,
    expanded: boolean,
  ) => {
    setPreviewId(current => expanded ? resource.id : current === resource.id ? null : current);
    setExpandedResourceIds((previous) => {
      if (expanded) {
        return previous.includes(resource.id) ? previous : [...previous, resource.id];
      }
      return previous.filter((resourceId) => resourceId !== resource.id);
    });
  }, []);

  const handleDispatchExternalTool = React.useCallback(async (
    toolKey: EmbeddedBrowserExternalToolOption['key'],
    resource: EmbeddedBrowserCapturedResource,
  ) => {
    const tool = externalToolOptions.find((item) => item.key === toolKey)
    if (tool) await dispatchWithFeedback(tool, [resource], Toast)
  }, [Toast, externalToolOptions])

  const expandAllFilteredResources = React.useCallback(() => {
    setExpandedResourceIds(displayResources.map((resource) => resource.id));
  }, [displayResources]);

  const collapseAllResourceDetails = React.useCallback(() => {
    setPreviewId(null);
    setExpandedResourceIds([]);
  }, []);

  const runAction = React.useCallback(async (
    nextAction: CaptureAction,
    runner: () => Promise<unknown>,
    successMessage?: MessageKey,
  ) => {
    setActionLoading(nextAction);
    try {
      const result = await runner();
      if (result === false || result == null) {
        Toast.error(t('capture.panel.actionFailed'));
        return;
      }
      if (successMessage) {
        Toast.success(t(successMessage));
      }
    } catch (error: any) {
      Toast.error((locale === 'zh-CN' && error?.message) || t('capture.panel.actionFailed'));
    } finally {
      setActionLoading(null);
    }
  }, [Toast, t, locale]);

  const disabled = !activeTabId;
  const busy = disabled || loading || actionLoading !== null;

  function reloadFor(action: 'cache' | 'reset', confirmed = false) {
    if (bufferedTracks.length && !confirmed) {
      setPendingReload(action);
      return;
    }
    setPendingReload(null);
    switch (action) {
      case 'cache':
        if (activeTabId) void runAction(action, () => clearEmbeddedBrowserCacheAndReload(activeTabId), 'capture.panel.done.cache');
        break;
      case 'reset':
        if (activeTabId) void runAction(action, () => resetEmbeddedBrowserPageStorageAndReload(activeTabId), 'capture.panel.done.reset');
        break;
    }
  }

  const saveDialog = useCapturedResourceSaveDialog(captureScope, libraryId, savePreferenceKey, host);
  function chooseSaveDestination(items: EmbeddedBrowserCapturedResource[]) {
    saveDialog.open(async target => {
      const finish = items.some(isHlsResource) ? beginHlsSave() : undefined;
      try { await saveSelectedResources(items, target, feedback, hlsSelections, hlsMode); }
      finally { finish?.(); }
    });
  }

  const bulkBar = (
    <EmbeddedBrowserResourceBulkBar
      matchingCount={displayResources.length}
      resourceCountLabel={filterEnabled || selectedPlayer !== -1
        ? t('capture.panel.shown', { shown: displayResources.length, total: resources.length })
        : t('capture.panel.count', { count: resources.length })}
      hasPagedSection={hasPagedSection}
      onSelectAll={selectAllFilteredResources}
      canSave={!!libraryId && !saveDialog.busy && !selectedResources.some(isServiceWorkerTimingResource)}
      {...processing}
      disabled={disabled || actionLoading !== null}
      onClearSelection={() => {
        setSelectedResourceIds([]);
      }}
      onCopySelected={() => {
        void copySelectedResourceLinks();
      }}
      onSave={() => chooseSaveDestination(selectedResources)}
      onInvertSelection={invertFilteredResourceSelection}
      selectedCount={selectedResources.length}
    />
  );

  const resourceExplorer = (
    <>
      {!activeTabId ? (
        <div className="resource-panel-empty">
          {t('capture.panel.noTab')}
        </div>
      ) : displayResources.length === 0 ? (
        <div className="resource-panel-empty">
          {filterEnabled && filterError ? t('capture.panel.invalidFilter')
            : (filterEnabled && resources.length) || selectedPlayer !== -1 ? t('capture.panel.noMatch')
            : hiddenImages + hiddenTs > 0 ? <div className="resource-card-actions">
              {hiddenImages > 0 && <button type="button" className="resource-card-btn" onClick={() => setShowImages(true)}>
                {t('capture.panel.showHiddenImages', { count: hiddenImages })}
              </button>}
              {hiddenTs > 0 && <button type="button" className="resource-card-btn" onClick={() => setShowTs(true)}>
                {t('capture.panel.showHiddenTs', { count: hiddenTs })}
              </button>}
            </div>
            : captureEnabled || deepCaptureEnabled ? t('capture.panel.empty') : t('capture.panel.enableHint')}
        </div>
      ) : (
        resourceSections.map((section) => (
          <ResourceSection key={JSON.stringify([activeTabId, pageScope, section.key])} section={section} session={session} pageScope={pageScope}
            initiallyCollapsed={section.key === 'images' || section.key === 'other-media' || section.key === 'ordinary-public'}>
            {resource => (
              <EmbeddedBrowserResourceCard
                onManifestLinks={playerInventory?.players.length ? rememberLinks : undefined}
                hlsControls={isHlsResource(resource) ? {
                  selection: hlsSelections.get(resource.id),
                  onSelect: selection => setHlsSelections(previous => new Map(previous).set(resource.id, selection)),
                } : undefined}
                externalToolOptions={externalToolOptions}
                expanded={expandedIds.has(resource.id)}
                listActive={view === 'resources'}
                previewActive={previewId === resource.id && view === 'resources'}
                key={resource.id}
                onDispatchExternalTool={handleDispatchExternalTool}
                onProcess={processing.canProcessResource(resource) ? () => processing.onProcessResource(resource) : undefined}
                processDisabled={busy || processing.busy}
                processPending={processing.pendingRowId === resource.id}
                onSave={!busy && !saveDialog.busy && libraryId && !isServiceWorkerTimingResource(resource)
                  && (isHttpResource(resource) || isPageContextManagedResource(resource))
                  ? () => chooseSaveDestination([resource]) : undefined}
                onToggleDetails={toggleResourceDetails}
                onToggleSelection={toggleResourceSelection}
                resource={resource}
                resources={regularResources}
                selected={selectedIds.has(resource.id)}
              />
            )}
          </ResourceSection>
        ))
      )}
    </>
  );

  return (
    <PanelShell className={className}>
      {saveDialog.dialog}
      <div className="resource-panel-header">
        <div className="resource-panel-title-row">
          {view !== 'resources' && <button type="button" className="resource-panel-options-button"
            aria-label={t('capture.panel.backToList')} title={t('capture.panel.backToList')} onClick={() => { setPendingReload(null); setView('resources'); }}>
            <OutlineIcon name="chevron-left" inheritColor />
          </button>}
          <h3 className="resource-panel-title">{t(view === 'downloads' ? 'capture.downloads.title' : view === 'buffered' ? 'capture.panel.buffered' : 'capture.panel.title')}</h3>
          {view === 'buffered' && activeTabId && <button type="button" className="resource-session-toggle" disabled={busy}
            aria-label={t(bufferedCaptureEnabled ? 'capture.panel.stopBuffer' : bufferedTracks.length ? 'capture.panel.resumeBuffer' : 'capture.panel.startBuffer')}
            title={t(bufferedCaptureEnabled ? 'capture.panel.stopBufferHint' : bufferedTracks.length ? 'capture.panel.resumeBuffer' : 'capture.panel.bufferedHint')}
            onClick={() => bufferedCaptureEnabled ? void runAction('buffered', stopBufferedCapture) : void runAction('buffered', startBufferedCapture, 'capture.panel.done.mse')}>
            <OutlineIcon name={bufferedCaptureEnabled ? 'pause' : 'play'} inheritColor />
            {t(bufferedCaptureEnabled ? 'capture.buffer.stop' : bufferedTracks.length ? 'capture.buffer.resume' : 'capture.buffer.start')}
          </button>}
          {view === 'resources' && activeTabId && <button type="button" className="resource-list-select"
            onClick={() => { setPreviewId(null); setView('buffered'); }}>
            {t('capture.panel.viewCache', { count: bufferedTracks.length })}
          </button>}
          {view === 'resources' && activeTabId && downloadCount > 0 && <button type="button" className="resource-list-select"
            onClick={() => { setPreviewId(null); setView('downloads'); }}>{t('capture.downloads.open', { count: downloadCount })}</button>}
          {view === 'resources' && <button className="resource-panel-options-button" type="button" aria-label={t('capture.panel.options')}
            title={t('capture.panel.options')} aria-expanded={showOptions} aria-controls={optionsId}
            onClick={() => setShowOptions(open => !open)}>
            <OutlineIcon name="tools" inheritColor />
          </button>}
        </div>
        {view === 'resources' && <div className="resource-panel-actions">
          <button type="button" className="resource-panel-btn primary" disabled={busy}
            onClick={() => void runAction('network', captureEnabled ? stopCapture : startCapture)}>
            <OutlineIcon name={captureEnabled ? 'pause' : 'activity'} inheritColor />
            {t(captureEnabled ? 'capture.panel.stop' : 'capture.panel.start')}
          </button>
          <button type="button" className="resource-panel-btn" disabled={busy}
            title={t(bufferedCaptureEnabled || bufferedTracks.length ? 'capture.panel.showBuffer' : 'capture.panel.bufferedHint')}
            onClick={() => {
              setPreviewId(null);
              setView('buffered');
              if (!bufferedCaptureEnabled && !bufferedTracks.length) void runAction('buffered', startBufferedCapture, 'capture.panel.done.mse');
            }}>
            <OutlineIcon name="database" inheritColor />
            {t(bufferedCaptureEnabled ? 'capture.panel.bufferedOn' : 'capture.panel.buffered')}
          </button>
        </div>}
        {view === 'resources' && !!playerInventory?.players.length && <div className="resource-player-select">
          <span>{t('capture.players.label')}</span>
          <CompactSelect size="small" aria-label={t('capture.players.label')} value={selectedPlayer}
            onChange={value => setPlayerChoice({ scope: playerScope, id: Number(value) })}
            optionList={[
              { value: -1, label: t('capture.players.all') },
              ...playerInventory.players.map(player => ({ value: player.id,
                label: player.label || t('capture.players.numbered', { number: player.id }) })),
              { value: 0, label: t('capture.players.public') },
            ]} />
        </div>}
        <div hidden={view !== 'resources'}>{bulkBar}</div>
      </div>
      {pendingReload && <div className="resource-reload-notice" role="alert">
        <span>{t('capture.panel.discardOnReload')}</span>
        <div className="resource-more-actions">
          <button type="button" className="resource-card-btn" onClick={() => setPendingReload(null)}>{t('capture.panel.keepPage')}</button>
          <button type="button" className="resource-card-btn" disabled={busy} onClick={() => reloadFor(pendingReload, true)}>{t('capture.panel.reloadAnyway')}</button>
        </div>
      </div>}
      {activeTabId && <div className="resource-panel-body" hidden={view !== 'downloads'}>
        <EmbeddedBrowserHlsDownloads key={activeTabId} tabId={activeTabId} visible={view === 'downloads'}
          onActivity={showStartedDownload} onCountChange={setDownloadCount} />
      </div>}
      {view === 'buffered' && activeTabId && <div className="resource-panel-body">
        <EmbeddedBrowserCatchToolkitCard key={activeTabId} tabId={activeTabId} active={bufferedCaptureEnabled} disabled={busy} resources={bufferedTracks}
          onSaveToLibrary={onSaveToLibrary} librarySaveBusy={librarySaveBusy} librarySaveNotice={librarySaveNotice} />
      </div>}
      <div className="resource-panel-body" hidden={view !== 'resources'} ref={listViewport}
        onScroll={event => { if (hasSnapshot && view === 'resources') session.scrollTop = event.currentTarget.scrollTop; }}>
        {showOptions && (
          <section id={optionsId} className="resource-options">
            {currentPageUrl && <div className="resource-panel-subtitle" title={currentPageUrl}>{currentPageUrl}</div>}
            <div className="resource-panel-filter">
              <div className="resource-panel-filter-label">
                {t('capture.panel.regexHelp')}
              </div>
              <div className="resource-panel-filter-row">
                <input
                  className="resource-panel-filter-input"
                  value={filterDraft}
                  onChange={(event) => {
                    setFilterDraft(event.target.value);
                    setFilterEnabled(true);
                  }}
                  placeholder={t('capture.panel.regexPlaceholder')}
                />
                <button
                  type="button"
                  className="resource-panel-filter-reset"
                  onClick={() => {
                    setFilterDraft(DEFAULT_MEDIA_RESOURCE_REGEX);
                    setFilterEnabled(true);
                  }}
                >
                  {t('capture.panel.reset')}
                </button>
              </div>
              {filterError ? (
                <div className="resource-panel-filter-error">
                  {filterError === 'INVALID_REGEXP' ? t('capture.panel.invalidRegex') : t('capture.panel.regexError', { reason: filterError })}
                </div>
              ) : null}
              <label className="resource-filter-toggle">
                <input type="checkbox" checked={filterEnabled} onChange={event => setFilterEnabled(event.target.checked)} />
                {t('capture.panel.useFilter')}
              </label>
              <label className="resource-filter-toggle">
                <input type="checkbox" checked={showTs} onChange={event => setShowTs(event.target.checked)} />
                {t('capture.panel.showTs')}
              </label>
              <label className="resource-filter-toggle">
                <input type="checkbox" checked={showImages} onChange={event => setShowImages(event.target.checked)} />
                {t('capture.panel.showImages')}
              </label>
              {filterEnabled && extensionOptions.length > 0 ? (
                <div className="resource-extension-filter">
                  <button
                    type="button"
                    className={`resource-extension-chip ${extensionFilterIds.length === 0 ? 'is-active' : ''}`}
                    onClick={() => {
                      setExtensionFilterIds([]);
                    }}
                  >
                    {t('capture.panel.extCount', { count: dedupedResources.length })}
                  </button>
                  {extensionOptions.map((option) => {
                    const active = extensionFilterIds.includes(option.key);
                    return (
                      <button
                        key={option.key}
                        type="button"
                        className={`resource-extension-chip ${active ? 'is-active' : ''}`}
                        onClick={() => {
                          toggleExtensionFilter(option.key);
                        }}
                      >
                        {option.key} {option.count}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
            <div className="resource-more-actions">
              <button type="button" className="resource-card-btn" disabled={busy}
                aria-pressed={deepCaptureEnabled}
                onClick={() => deepCaptureEnabled ? void runAction('search', stopDeepCapture) : void runAction('search', startDeepCapture)}>
                {t(deepCaptureEnabled ? 'capture.panel.stopDeepSearch' : 'capture.panel.deepSearch')}
              </button>
              <button type="button" className="resource-card-btn" disabled={busy || !/^https?:\/\//i.test(currentPageUrl)}
                onClick={() => activeTabId && void runAction('search', async () => {
                  const result = await reloadEmbeddedBrowserWithDeepSearch(activeTabId, currentPageUrl);
                  if (result === 'protected') Toast.info(t('capture.panel.deepReloadProtected'));
                  if (result === 'unavailable') Toast.info(t('capture.panel.deepReloadUnavailable'));
                  return result;
                })}>
                {t('capture.panel.reloadDeepSearch')}
              </button>
              <button type="button" className="resource-card-btn" onClick={() => {
                setDedupeSameName(value => !value);
                setFilterEnabled(true);
              }} aria-pressed={dedupeSameName}>
                {dedupeSameName && sameNameHiddenCount ? t('capture.bulk.deduped', { count: sameNameHiddenCount }) : t('capture.bulk.dedupe')}
              </button>
              <button type="button" className="resource-card-btn" disabled={!displayResources.length}
                onClick={expandedResourceIds.length ? collapseAllResourceDetails : expandAllFilteredResources}>
                {t(expandedResourceIds.length ? 'capture.bulk.collapse' : 'capture.bulk.expand')}
              </button>
              <button
                type="button"
                className="resource-panel-btn"
                disabled={disabled || actionLoading !== null}
                onClick={() => {
                  void runAction('clear', clearResources, 'capture.panel.done.clear');
                }}
              >
                {t('capture.panel.clear')}
              </button>
              <button
                type="button"
                className="resource-panel-btn"
                disabled={disabled || actionLoading !== null}
                onClick={() => reloadFor('cache')}
              >
                {t('capture.panel.reload')}
              </button>
              <button
                type="button"
                className="resource-panel-btn"
                disabled={disabled || actionLoading !== null}
                onClick={() => reloadFor('reset')}
              >
                {t('capture.panel.resetPage')}
              </button>
            </div>
          </section>
        )}
        {resourceExplorer}
      </div>
    </PanelShell>
  );
};

export default EmbeddedBrowserResourcePanel;
