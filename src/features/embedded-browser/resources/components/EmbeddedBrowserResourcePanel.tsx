import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection';
import { isServiceWorkerTimingResource } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { dispatchWithFeedback } from '../../external-tools/services/dispatch-with-feedback';
import { useI18n } from '@/shared/i18n/react';
import { getNumberFormatter, type MessageKey } from '@/shared/i18n';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import PanelShell from './EmbeddedBrowserResourcePanel.styles';
import EmbeddedBrowserCatchToolkitCard from './EmbeddedBrowserCatchToolkitCard';
import EmbeddedBrowserResourceBulkBar from './EmbeddedBrowserResourceBulkBar';
import EmbeddedBrowserResourceCard from './EmbeddedBrowserResourceCard';
import EmbeddedBrowserHlsDownloads from './EmbeddedBrowserHlsDownloads';
import { isHlsResource } from '../services/embedded-browser-resource-manifest-actions';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import type {
  EmbeddedBrowserHlsDownloadPlan,
  EmbeddedBrowserHlsManifest,
} from '../../../../../electron/service/embedded-browser/contracts/hls';
import type {
  EmbeddedBrowserMpdDownloadPlan,
  EmbeddedBrowserMpdManifest,
} from '../model/embedded-browser-mpd-manifest';
import { useEmbeddedBrowserResources } from '../hooks/useEmbeddedBrowserResources';
import {
  listEmbeddedBrowserEnabledExternalTools,
  subscribeEmbeddedBrowserExternalToolsUpdated,
} from '@/features/embedded-browser/external-tools/services/embedded-browser-external-tool.api';
import {
  clearEmbeddedBrowserCacheAndReload,
  resetEmbeddedBrowserPageStorageAndReload,
} from '../services/embedded-browser-resource.api';
import {
  createEmbeddedBrowserResourceSections,
  isMseCapturedResource,
  isTransportStreamResource,
  type EmbeddedBrowserResourceSection,
} from '../model/embedded-browser-resource.presentation';
import {
  createManualMergePair,
  downloadSelectedResources,
  formatResourceTitle,
  getResourceExtensionFilterKey,
  matchesResourceFilter,
  mergeCapturedResources,
  formatCaptureProcessingError,
} from '../services/embedded-browser-resource-panel-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';

type EmbeddedBrowserResourcePanelProps = {
  activeTabId: string | null;
  className?: string;
  currentPageUrl?: string;
  onOpenHlsDownloadWorkspace?: (
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserHlsManifest,
    plan: EmbeddedBrowserHlsDownloadPlan,
    selection?: HlsMediaSelection,
  ) => void;
  onOpenMpdDownloadWorkspace?: (
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserMpdManifest,
    plan: EmbeddedBrowserMpdDownloadPlan,
  ) => void;
  onSaveToLibrary?: (trackId: string, audioTrackId?: string) => void;
  librarySaveBusy?: boolean;
  onOpenMediaProcessing?: (resources: EmbeddedBrowserCapturedResource[]) => void;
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

function ResourceSection({ section, children, compact, initiallyCollapsed }: {
  compact: boolean;
  initiallyCollapsed: boolean;
  section: EmbeddedBrowserResourceSection;
  children: (resource: EmbeddedBrowserCapturedResource) => React.ReactNode;
}) {
  const { locale, t } = useI18n();
  const [userCollapsed, setUserCollapsed] = React.useState<boolean | null>(null);
  const collapsed = userCollapsed ?? initiallyCollapsed;
  const [requestedPage, setRequestedPage] = React.useState(0);
  const sectionElement = React.useRef<HTMLDivElement>(null);
  const total = section.items.length;
  const lastPage = Math.ceil(total / SECTION_PAGE_SIZE) - 1;
  const page = Math.min(requestedPage, lastPage);
  const start = page * SECTION_PAGE_SIZE;
  const end = Math.min(total, start + SECTION_PAGE_SIZE);
  const title = section.player ? t('capture.section.playerTracks', { player: section.player }) : t(section.title);

  function changePage(nextPage: number) {
    const element = sectionElement.current;
    const viewport = element?.closest('.resource-panel-body');
    if (element && viewport && element.getBoundingClientRect().top < viewport.getBoundingClientRect().top) {
      element.scrollIntoView({ block: 'start', inline: 'nearest' });
    }
    setRequestedPage(nextPage);
  }

  return (
    <div className="resource-section" ref={sectionElement}>
      {(!compact || lastPage > 0) && <div className={lastPage > 0 ? 'resource-section-header is-paged' : 'resource-section-header'}>
        <div className="resource-section-title-row">
          {compact ? <span className="resource-section-title">{title}</span> : (
            <button type="button" className="resource-section-disclosure" aria-expanded={!collapsed}
              onClick={() => setUserCollapsed(!collapsed)}>
              <OutlineIcon name={collapsed ? 'chevron-right' : 'chevron-down'} inheritColor />
              {title}
            </button>
          )}
          {!collapsed && lastPage > 0 ? (
            <div className="resource-section-paging">
              <span aria-live="polite">{t('capture.section.range', { start: start + 1, end, total })}</span>
              <button type="button" className="resource-card-btn" disabled={page === 0}
                title={t('capture.section.previous', { section: title })} aria-label={t('capture.section.previous', { section: title })}
                onClick={() => changePage(page - 1)}><OutlineIcon name="chevron-left" inheritColor /></button>
              <button type="button" className="resource-card-btn" disabled={page === lastPage}
                title={t('capture.section.next', { section: title })} aria-label={t('capture.section.next', { section: title })}
                onClick={() => changePage(page + 1)}><OutlineIcon name="chevron-right" inheritColor /></button>
            </div>
          ) : <div className="resource-section-count">{getNumberFormatter(locale).format(total)}</div>}
        </div>
      </div>}
      {!collapsed && section.items.slice(start, end).map(children)}
    </div>
  );
}

const EmbeddedBrowserResourcePanel: React.FC<EmbeddedBrowserResourcePanelProps> = ({
  activeTabId,
  className,
  currentPageUrl = '',
  onOpenHlsDownloadWorkspace,
  onOpenMpdDownloadWorkspace,
  onOpenMediaProcessing,
  onSaveToLibrary,
  librarySaveBusy,
}) => {
  const { locale, t } = useI18n();
  const feedback = useBrowserWindowFeedback();
  const { toast: Toast, writeText } = feedback;
  const {
    captureEnabled,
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
  const [showImages, setShowImages] = React.useState(() => window.localStorage.getItem(RESOURCE_SHOW_IMAGES_STORAGE_KEY) === 'true');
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
  const bufferedTracks = React.useMemo(() => capturedResources.filter(isMseCapturedResource), [capturedResources]);
  const [view, setView] = React.useState<'resources' | 'buffered' | 'downloads'>('resources');
  const [downloadCount, setDownloadCount] = React.useState(0);
  const [batchBusy, setBatchBusy] = React.useState(false);
  const [hlsSelections, setHlsSelections] = React.useState(() => new Map<string, HlsMediaSelection>());
  const pendingDownload = React.useRef<{ tabId: string | null }>();
  React.useEffect(() => {
    setView(previous => previous === 'downloads' ? 'resources' : previous);
    pendingDownload.current = undefined;
  }, [activeTabId]);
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
    const ids = new Set(resources.map(resource => resource.id));
    setHlsSelections(previous => Array.from(previous.keys()).some(id => !ids.has(id))
      ? new Map(Array.from(previous).filter(([id]) => ids.has(id))) : previous);
  }, [resources]);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const [showOptions, setShowOptions] = React.useState(false);
  const optionsId = React.useId();
  const [pendingReload, setPendingReload] = React.useState<'cache' | 'reset' | null>(null);
  const [actionLoading, setActionLoading] = React.useState<CaptureAction | null>(null);
  const [filterDraft, setFilterDraft] = React.useState(loadResourceFilterDraft);
  const [dedupeSameName, setDedupeSameName] = React.useState(loadDedupeSameName);
  const [filterEnabled, setFilterEnabled] = React.useState(false);
  const [extensionFilterIds, setExtensionFilterIds] = React.useState<string[]>([]);
  const [expandedResourceIds, setExpandedResourceIds] = React.useState<string[]>([]);
  const [manualMergeSelectedIds, setManualMergeSelectedIds] = React.useState<string[]>([]);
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
    if (!filterEnabled) return;
    const availableKeys = new Set(extensionOptions.map((option) => option.key));
    setExtensionFilterIds(previous => previous.every(key => availableKeys.has(key))
      ? previous : previous.filter(key => availableKeys.has(key)));
  }, [extensionOptions, filterEnabled]);

  const ruleFilteredResources = React.useMemo(() => {
    if (!extensionFilterIds.length) {
      return dedupedResources;
    }
    const enabledExtensions = new Set(extensionFilterIds);
    return dedupedResources.filter((resource) => (
      enabledExtensions.has(getResourceExtensionFilterKey(resource))
    ));
  }, [extensionFilterIds, dedupedResources]);

  const displayResources = filterEnabled ? ruleFilteredResources : resources;
  const resourceSections = React.useMemo(
    () => createEmbeddedBrowserResourceSections(displayResources),
    [displayResources],
  );
  const hasManifest = resourceSections.some(section => section.key === 'manifests');
  const hasPagedSection = resourceSections.some(section => section.items.length > SECTION_PAGE_SIZE);
  const pageScope = filterEnabled ? JSON.stringify([filterDraft, dedupeSameName, extensionFilterIds]) : '';
  const expandedIds = React.useMemo(() => new Set(expandedResourceIds), [expandedResourceIds]);
  const selectedIds = React.useMemo(() => new Set(manualMergeSelectedIds), [manualMergeSelectedIds]);
  const manualMergeSelectedResources = React.useMemo(
    () => displayResources.filter(resource => selectedIds.has(resource.id)),
    [displayResources, selectedIds],
  );
  const manualMergePair = React.useMemo(
    () => createManualMergePair(manualMergeSelectedResources),
    [manualMergeSelectedResources],
  );
  React.useEffect(() => {
    const visibleIds = new Set(displayResources.map(resource => resource.id));
    setManualMergeSelectedIds(previous => previous.every(id => visibleIds.has(id))
      ? previous : previous.filter(id => visibleIds.has(id)));
  }, [displayResources]);

  const toggleResourceSelection = React.useCallback((
    resource: EmbeddedBrowserCapturedResource,
  ) => {
    setManualMergeSelectedIds((previous) => {
      if (previous.includes(resource.id)) {
        return previous.filter((resourceId) => resourceId !== resource.id);
      }
      return [...previous, resource.id];
    });
  }, []);

  const selectAllFilteredResources = React.useCallback(() => {
    setManualMergeSelectedIds(displayResources.map((resource) => resource.id));
  }, [displayResources]);

  const invertFilteredResourceSelection = React.useCallback(() => {
    setManualMergeSelectedIds((previous) => {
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
    if (!manualMergeSelectedResources.length) {
      Toast.warning(t('capture.panel.selectCopy'));
      return;
    }
    try {
      await writeText(manualMergeSelectedResources.map((resource) => resource.url).join('\n'));
      Toast.success(t('capture.panel.copied'));
    } catch {
      Toast.error(t('capture.feedback.copyFailed'));
    }
  }, [Toast, writeText, manualMergeSelectedResources, t]);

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
    if (!expanded) setPreviewId(current => current === resource.id ? null : current);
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

  const bulkBar = (
    <EmbeddedBrowserResourceBulkBar
      canMerge={Boolean(manualMergePair)}
      canDownload={!batchBusy && !manualMergeSelectedResources.some(isServiceWorkerTimingResource)}
      canProcess={Boolean(onOpenMediaProcessing && (manualMergePair || (
        manualMergeSelectedResources.length === 1 && manualMergeSelectedResources[0].kind === 'media'
        && manualMergeSelectedResources[0].source === 'probe' && !isServiceWorkerTimingResource(manualMergeSelectedResources[0])
      )))}
      disabled={disabled || actionLoading !== null}
      onClearSelection={() => {
        setManualMergeSelectedIds([]);
      }}
      onCopySelected={() => {
        void copySelectedResourceLinks();
      }}
      onDownloadSelected={() => {
        if (batchBusy) return;
        setBatchBusy(true);
        const finish = manualMergeSelectedResources.some(isHlsResource) ? beginHlsSave() : undefined;
        void downloadSelectedResources(manualMergeSelectedResources, feedback, hlsSelections).catch((error: any) => {
          Toast.error(error?.message || t('capture.panel.downloadFailed'));
        }).finally(() => { finish?.(); setBatchBusy(false); });
      }}
      onInvertSelection={invertFilteredResourceSelection}
      onMergeSelected={() => {
        if (!manualMergePair) {
          Toast.warning(t('capture.panel.mergeNeedsPair'));
          return;
        }
        void mergeCapturedResources(manualMergePair, { toast: Toast }).catch((error: any) => {
          Toast.error(formatCaptureProcessingError(error?.message, locale, t('capture.panel.mergeFailed')));
        });
      }}
      onProcessSelected={() => {
        if (!manualMergeSelectedResources.length) {
          Toast.warning(t('capture.panel.selectProcess'));
          return;
        }
        if (!onOpenMediaProcessing) {
          Toast.warning(t('capture.panel.noWorkspace'));
          return;
        }
        onOpenMediaProcessing(manualMergeSelectedResources);
      }}
      selectedCount={manualMergeSelectedResources.length}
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
            : filterEnabled && resources.length ? t('capture.panel.noMatch')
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
          <ResourceSection key={JSON.stringify([activeTabId, pageScope, section.key])} section={section}
            compact={section.key === 'manifests' || section.key === 'other-media'}
            initiallyCollapsed={hasManifest && ['keys', 'init-segments', 'media-segments'].includes(section.key)}>
            {resource => (
              <EmbeddedBrowserResourceCard
                hlsControls={isHlsResource(resource) ? {
                  selection: hlsSelections.get(resource.id),
                  onSelect: selection => setHlsSelections(previous => new Map(previous).set(resource.id, selection)),
                  onSaveStart: beginHlsSave,
                } : undefined}
                externalToolOptions={externalToolOptions}
                expanded={expandedIds.has(resource.id)}
                previewActive={previewId === resource.id && view === 'resources'}
                onPreviewActiveChange={active => setPreviewId(current => active ? resource.id : current === resource.id ? null : current)}
                key={resource.id}
                onDispatchExternalTool={handleDispatchExternalTool}
                onOpenHlsDownloadWorkspace={onOpenHlsDownloadWorkspace}
                onOpenMpdDownloadWorkspace={onOpenMpdDownloadWorkspace}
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
          onSaveToLibrary={onSaveToLibrary} librarySaveBusy={librarySaveBusy} />
      </div>}
      <div className="resource-panel-body" hidden={view !== 'resources'}>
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
        {resources.length > 0 && <div className="resource-list-toolbar">
          <span>{filterEnabled
            ? t('capture.panel.shown', { shown: displayResources.length, total: resources.length })
            : t('capture.panel.count', { count: resources.length })}</span>
          {displayResources.length > 0 && <button type="button" className="resource-list-select"
            title={hasPagedSection && selectedIds.size !== displayResources.length ? t('capture.bulk.allPagesHint') : undefined}
            onClick={selectedIds.size === displayResources.length ? () => setManualMergeSelectedIds([]) : selectAllFilteredResources}>
            {selectedIds.size === displayResources.length ? t('capture.bulk.clear')
              : hasPagedSection ? t('capture.bulk.allPages', { count: displayResources.length }) : t('capture.bulk.all')}
          </button>}
        </div>}
        {manualMergeSelectedResources.length > 0 && bulkBar}
        {resourceExplorer}
      </div>
    </PanelShell>
  );
};

export default EmbeddedBrowserResourcePanel;
