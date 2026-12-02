import { useI18n } from '@/shared/i18n/react';
import { getNumberFormatter, getTranslator, type MessageKey } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import PanelShell from './EmbeddedBrowserResourcePanel.styles';
import EmbeddedBrowserCatchToolkitCard from './EmbeddedBrowserCatchToolkitCard';
import EmbeddedBrowserResourceBulkBar from './EmbeddedBrowserResourceBulkBar';
import EmbeddedBrowserResourceCard from './EmbeddedBrowserResourceCard';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import type {
  EmbeddedBrowserHlsDownloadPlan,
  EmbeddedBrowserHlsManifest,
} from '../../../../../electron/service/embedded-browser/contracts/hls';
import type {
  EmbeddedBrowserMpdDownloadPlan,
  EmbeddedBrowserMpdManifest,
} from '../model/embedded-browser-mpd-manifest';
import { useEmbeddedBrowserCatchToolkit } from '../hooks/useEmbeddedBrowserCatchToolkit';
import { useEmbeddedBrowserResources } from '../hooks/useEmbeddedBrowserResources';
import {
  dispatchEmbeddedBrowserExternalTool,
  listEmbeddedBrowserEnabledExternalTools,
  subscribeEmbeddedBrowserExternalToolsUpdated,
} from '@/features/embedded-browser/external-tools/services/embedded-browser-external-tool.api';
import {
  clearEmbeddedBrowserCacheAndReload,
  resetEmbeddedBrowserPageStorageAndReload,
} from '../services/embedded-browser-resource.api';
import {
  createEmbeddedBrowserResourceSections,
  findMergeableResourcePair,
} from '../model/embedded-browser-resource.presentation';
import {
  createManualMergePair,
  downloadSelectedResources,
  formatResourceTitle,
  getResourceExtensionFilterKey,
  isManuallyMergeableResource,
  matchesResourceFilter,
  mergeCapturedResources,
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
  ) => void;
  onOpenMpdDownloadWorkspace?: (
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserMpdManifest,
    plan: EmbeddedBrowserMpdDownloadPlan,
  ) => void;
  onOpenMediaProcessing?: (resources: EmbeddedBrowserCapturedResource[]) => void;
};

type ResourceDisplayMode = 'all' | 'filtered';

const RESOURCE_FILTER_STORAGE_KEY = 'embedded-browser:resource-filter-regex';
const RESOURCE_DEDUPE_SAME_NAME_STORAGE_KEY = 'embedded-browser:resource-dedupe-same-name';
const LEGACY_DEFAULT_MEDIA_RESOURCE_REGEX = String.raw`(blob:|key|base64key|\.((m3u8|m3u|mpd|m4s|mp4|m4v|m4a|mp3|aac|flac|wav|ogg|oga|ogv|webm|mkv|mov|avi|ts|flv|hlv|f4v|wma|mpeg|wmv|asf|movie|divx|mpeg4|vid|weba|opus|acc|3gp|vtt|srt))(?:$|[?#]))`;
const DEFAULT_MEDIA_RESOURCE_REGEX = String.raw`(blob:|key|base64key|\.((m3u8|m3u|mpd|m4s|mp4|m4v|m4a|mp3|aac|flac|wav|ogg|oga|ogv|webm|mkv|mov|avi|ts|flv|hlv|f4v|wma|mpeg|wmv|asf|movie|divx|mpeg4|vid|weba|opus|acc|3gp|vtt|srt|ass|ssa|ttml|lrc|qrc|krc|yrc|trc|ksc|sbv|dfxp|smi|sami|scc|stl|sub|idx|sup|lyric|lyrics|webvtt))(?:$|[?#]))`;

function loadResourceFilterDraft() {
  const value = window.localStorage.getItem(RESOURCE_FILTER_STORAGE_KEY);
  if (value === LEGACY_DEFAULT_MEDIA_RESOURCE_REGEX) {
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
  if (size <= 0) {
    return `${resource.source}::${resource.id}`;
  }
  return [
    resource.source,
    formatResourceTitle(resource).trim().toLowerCase(),
    String(size),
  ].join('::');
}

const EmbeddedBrowserResourcePanel: React.FC<EmbeddedBrowserResourcePanelProps> = ({
  activeTabId,
  className,
  currentPageUrl = '',
  onOpenHlsDownloadWorkspace,
  onOpenMpdDownloadWorkspace,
  onOpenMediaProcessing,
}) => {
  const { locale, t } = useI18n();
  const feedback = useBrowserWindowFeedback();
  const { toast: Toast, writeText } = feedback;
  const {
    captureEnabled,
    clearResources,
    deepCaptureEnabled,
    loading,
    resources,
    startCapture,
    startDeepCapture,
    stopCapture,
  } = useEmbeddedBrowserResources(activeTabId);
  const catchToolkit = useEmbeddedBrowserCatchToolkit(activeTabId, deepCaptureEnabled);
  const [actionLoading, setActionLoading] = React.useState<'start' | 'deep' | 'stop' | 'clear' | 'cache' | 'reset' | null>(null);
  const [filterDraft, setFilterDraft] = React.useState(loadResourceFilterDraft);
  const [dedupeSameName, setDedupeSameName] = React.useState(loadDedupeSameName);
  const [resourceDisplayMode, setResourceDisplayMode] = React.useState<ResourceDisplayMode>('all');
  const [extensionFilterIds, setExtensionFilterIds] = React.useState<string[]>([]);
  const [expandedResourceIds, setExpandedResourceIds] = React.useState<string[]>([]);
  const [manualMergeSelectedIds, setManualMergeSelectedIds] = React.useState<string[]>([]);
  const [externalToolOptions, setExternalToolOptions] = React.useState<EmbeddedBrowserExternalToolOption[]>([])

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
    if (filterError) {
      return [];
    }
    return resources.filter((resource) => matchesResourceFilter(resource, filterPattern));
  }, [filterError, filterPattern, resources]);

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
    return Array.from(optionCounts.entries())
      .sort(([leftKey, leftCount], [rightKey, rightCount]) => {
        const countDelta = rightCount - leftCount;
        if (countDelta !== 0) {
          return countDelta;
        }
        return leftKey.localeCompare(rightKey);
      })
      .map(([key, count]) => ({ count, key }));
  }, [dedupedResources]);

  React.useEffect(() => {
    const availableKeys = new Set(extensionOptions.map((option) => option.key));
    setExtensionFilterIds((previous) => previous.filter((key) => availableKeys.has(key)));
  }, [extensionOptions]);

  const ruleFilteredResources = React.useMemo(() => {
    if (!extensionFilterIds.length) {
      return dedupedResources;
    }
    const enabledExtensions = new Set(extensionFilterIds);
    return dedupedResources.filter((resource) => (
      enabledExtensions.has(getResourceExtensionFilterKey(resource))
    ));
  }, [extensionFilterIds, dedupedResources]);

  const displayResources = resourceDisplayMode === 'all'
    ? resources
    : ruleFilteredResources;

  const resourceSections = React.useMemo(
    () => createEmbeddedBrowserResourceSections(displayResources),
    [displayResources],
  );
  const mergeablePair = React.useMemo(
    () => findMergeableResourcePair(displayResources),
    [displayResources],
  );
  const manualMergeSelectedResources = React.useMemo(() => (
    manualMergeSelectedIds
      .map((resourceId) => displayResources.find((resource) => resource.id === resourceId))
      .filter(Boolean) as EmbeddedBrowserCapturedResource[]
  ), [displayResources, manualMergeSelectedIds]);
  const manualMergePair = React.useMemo(
    () => createManualMergePair(manualMergeSelectedResources),
    [manualMergeSelectedResources],
  );
  const selectedMergeableCount = React.useMemo(
    () => manualMergeSelectedResources.filter(isManuallyMergeableResource).length,
    [manualMergeSelectedResources],
  );

  React.useEffect(() => {
    setManualMergeSelectedIds((previous) => (
      previous.filter((resourceId) => displayResources.some((resource) => resource.id === resourceId))
    ));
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
      Toast.warning(getTranslator(getCurrentAppLanguage())('capture.panel.selectCopy'));
      return;
    }
    await writeText(manualMergeSelectedResources.map((resource) => resource.url).join('\n'));
    Toast.success(getTranslator(getCurrentAppLanguage())('capture.panel.copied'));
  }, [Toast, writeText, manualMergeSelectedResources]);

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
    await dispatchEmbeddedBrowserExternalTool(toolKey, {
      resourceId: resource.id,
      tabId: resource.tabId,
    })
    const option = externalToolOptions.find((item) => item.key === toolKey)
    const translate = getTranslator(getCurrentAppLanguage())
    Toast.success(translate('capture.panel.sent', { name: option?.label || translate('capture.panel.externalTool') }))
  }, [Toast, externalToolOptions])

  const expandAllFilteredResources = React.useCallback(() => {
    setExpandedResourceIds(displayResources.map((resource) => resource.id));
  }, [displayResources]);

  const collapseAllResourceDetails = React.useCallback(() => {
    setExpandedResourceIds([]);
  }, []);

  const runAction = React.useCallback(async (
    nextAction: 'start' | 'deep' | 'stop' | 'clear' | 'cache' | 'reset',
    runner: () => Promise<unknown>,
    successMessage?: MessageKey,
  ) => {
    setActionLoading(nextAction);
    try {
      await runner();
      if (successMessage) {
        Toast.success(getTranslator(getCurrentAppLanguage())(successMessage));
      }
    } catch (error: any) {
      Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.panel.actionFailed'));
    } finally {
      setActionLoading(null);
    }
  }, [Toast]);

  const disabled = !activeTabId;
  const recorderMode = Boolean(activeTabId && deepCaptureEnabled);

  const bulkBar = (
    <EmbeddedBrowserResourceBulkBar
      canMerge={Boolean(manualMergePair)}
      dedupeSameName={dedupeSameName}
      disabled={disabled || actionLoading !== null}
      hasExpandedResources={expandedResourceIds.length > 0}
      hasResources={displayResources.length > 0}
      onClearSelection={() => {
        setManualMergeSelectedIds([]);
      }}
      onCopySelected={() => {
        void copySelectedResourceLinks();
      }}
      onDownloadSelected={() => {
        void downloadSelectedResources(manualMergeSelectedResources, feedback).catch((error: any) => {
          Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.panel.downloadFailed'));
        });
      }}
      onInvertSelection={invertFilteredResourceSelection}
      onMergeSelected={() => {
        if (!manualMergePair) {
          Toast.warning(getTranslator(getCurrentAppLanguage())('capture.panel.mergeNeedsPair'));
          return;
        }
        void mergeCapturedResources(manualMergePair, { toast: Toast }).catch((error: any) => {
          Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.panel.mergeFailed'));
        });
      }}
      onProcessSelected={() => {
        if (!manualMergeSelectedResources.length) {
          Toast.warning(getTranslator(getCurrentAppLanguage())('capture.panel.selectProcess'));
          return;
        }
        if (!onOpenMediaProcessing) {
          Toast.warning(getTranslator(getCurrentAppLanguage())('capture.panel.noWorkspace'));
          return;
        }
        onOpenMediaProcessing(manualMergeSelectedResources);
      }}
      onSelectAll={selectAllFilteredResources}
      onToggleDedupeSameName={() => {
        setDedupeSameName((value) => !value);
        setResourceDisplayMode('filtered');
      }}
      onToggleExpandAll={() => {
        if (expandedResourceIds.length > 0) {
          collapseAllResourceDetails();
          return;
        }
        expandAllFilteredResources();
      }}
      sameNameHiddenCount={resourceDisplayMode === 'filtered' ? sameNameHiddenCount : 0}
      selectedCount={manualMergeSelectedResources.length}
      selectedMergeableCount={selectedMergeableCount}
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
          {resourceDisplayMode === 'filtered' && filterError
            ? t('capture.panel.invalidFilter')
            : captureEnabled
              ? resourceDisplayMode === 'filtered'
                ? t('capture.panel.noMatch')
                : t('capture.panel.empty')
              : t('capture.panel.enableHint')}
        </div>
      ) : (
        resourceSections.map((section) => (
          <div key={section.key} className="resource-section">
            <div className="resource-section-header">
              <div className="resource-section-title-row">
                <div className="resource-section-title">{t(section.title)}</div>
                <div className="resource-section-count">{getNumberFormatter(locale).format(section.items.length)}</div>
              </div>
              <div className="resource-section-description">{t(section.description)}</div>
            </div>
            {section.items.map((resource) => (
              <EmbeddedBrowserResourceCard
                externalToolOptions={externalToolOptions}
                expanded={expandedResourceIds.includes(resource.id)}
                key={resource.id}
                onDispatchExternalTool={handleDispatchExternalTool}
                onOpenHlsDownloadWorkspace={onOpenHlsDownloadWorkspace}
                onOpenMpdDownloadWorkspace={onOpenMpdDownloadWorkspace}
                onToggleDetails={toggleResourceDetails}
                onToggleSelection={toggleResourceSelection}
                resource={resource}
                resources={displayResources}
                selected={manualMergeSelectedIds.includes(resource.id)}
              />
            ))}
          </div>
        ))
      )}
    </>
  );

  return (
    <PanelShell className={className}>
      <div className="resource-panel-header">
        <div className="resource-panel-title-row">
          <h3 className="resource-panel-title">{t('capture.panel.title')}</h3>
        </div>
        <p className="resource-panel-subtitle">
          {currentPageUrl
            ? t('capture.panel.page', { url: currentPageUrl })
            : t('capture.panel.tabHint')}
        </p>
        <div className="resource-panel-badges">
          <span className={`resource-panel-badge ${captureEnabled ? 'is-active' : ''}`}>
            {captureEnabled ? t('capture.panel.on') : t('capture.panel.off')}
          </span>
          <span className={`resource-panel-badge ${deepCaptureEnabled ? 'is-active' : ''}`}>
            {deepCaptureEnabled ? t('capture.panel.deepOn') : t('capture.panel.deepOff')}
          </span>
          <span className="resource-panel-badge">
            {loading ? t('capture.panel.loading') : t('capture.panel.shown', { shown: displayResources.length, total: resources.length })}
          </span>
        </div>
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
                setResourceDisplayMode('filtered');
              }}
              placeholder={t('capture.panel.regexPlaceholder')}
            />
            <button
              type="button"
              className="resource-panel-filter-reset"
              onClick={() => {
                setFilterDraft(DEFAULT_MEDIA_RESOURCE_REGEX);
                setResourceDisplayMode('filtered');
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
          <div className="resource-display-mode">
            <button
              type="button"
              className={`resource-extension-chip ${resourceDisplayMode === 'all' ? 'is-active' : ''}`}
              onClick={() => {
                setResourceDisplayMode('all');
              }}
            >
              {t('capture.panel.allCount', { count: resources.length })}
            </button>
            <button
              type="button"
              className={`resource-extension-chip ${resourceDisplayMode === 'filtered' ? 'is-active' : ''}`}
              onClick={() => {
                setResourceDisplayMode('filtered');
              }}
            >
              {t('capture.panel.filteredCount', { count: ruleFilteredResources.length })}
            </button>
          </div>
          {resourceDisplayMode === 'filtered' && extensionOptions.length > 0 ? (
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
        <div className="resource-panel-actions">
          <button
            type="button"
            className="resource-panel-btn primary"
            disabled={disabled || actionLoading !== null}
            onClick={() => {
              void runAction('start', startCapture, 'capture.panel.done.start');
            }}
          >
            {t('capture.panel.start')}
          </button>
          <button
            type="button"
            className="resource-panel-btn"
            disabled={disabled || actionLoading !== null}
            onClick={() => {
              void runAction('deep', startDeepCapture, 'capture.panel.done.deep');
            }}
          >
            {t('capture.panel.deep')}
          </button>
          <button
            type="button"
            className="resource-panel-btn"
            disabled={disabled || actionLoading !== null}
            onClick={() => {
              void runAction('stop', stopCapture, 'capture.panel.done.stop');
            }}
          >
            {t('capture.panel.stop')}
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
            onClick={() => {
              void runAction('cache', async () => {
                if (!activeTabId) {
                  return false;
                }
                return clearEmbeddedBrowserCacheAndReload(activeTabId);
              }, 'capture.panel.done.cache');
            }}
          >
            {t('capture.panel.reload')}
          </button>
          <button
            type="button"
            className="resource-panel-btn"
            disabled={disabled || actionLoading !== null}
            onClick={() => {
              void runAction('reset', async () => {
                if (!activeTabId) {
                  return false;
                }
                return resetEmbeddedBrowserPageStorageAndReload(activeTabId);
              }, 'capture.panel.done.reset');
            }}
          >
            {t('capture.panel.resetPage')}
          </button>
          {mergeablePair ? (
            <button
              type="button"
              className="resource-panel-btn"
              disabled={disabled || actionLoading !== null}
              onClick={() => {
                void mergeCapturedResources(mergeablePair, { toast: Toast }).catch((error: any) => {
                  Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.panel.mergeFailed'));
                });
              }}
            >
              {t('capture.panel.merge')}
            </button>
          ) : null}
        </div>
        <details className="resource-more-shell">
          <summary>{t('capture.panel.more')}</summary>
          <div className="resource-more-actions">
            <button
              type="button"
              className="resource-card-btn"
              disabled={disabled || actionLoading !== null}
              onClick={() => {
                void runAction('deep', startDeepCapture, 'capture.panel.done.deep');
              }}
            >
              {t('capture.panel.deepSearch')}
            </button>
            <button
              type="button"
              className="resource-card-btn"
              disabled={disabled || actionLoading !== null}
              onClick={() => {
                void runAction('deep', startDeepCapture, 'capture.panel.done.mse');
              }}
            >
              {t('capture.panel.buffered')}
            </button>
            <button
              type="button"
              className="resource-card-btn"
              disabled={!displayResources.length}
              onClick={expandAllFilteredResources}
            >
              {t('capture.panel.expand')}
            </button>
            <button
              type="button"
              className="resource-card-btn"
              disabled={!expandedResourceIds.length}
              onClick={collapseAllResourceDetails}
            >
              {t('capture.panel.collapse')}
            </button>
            <button
              type="button"
              className="resource-card-btn"
              onClick={() => {
                setFilterDraft(DEFAULT_MEDIA_RESOURCE_REGEX);
                setExtensionFilterIds([]);
                setResourceDisplayMode('filtered');
              }}
            >
              {t('capture.panel.resetFilter')}
            </button>
          </div>
        </details>
      </div>
      <div className="resource-panel-bulk-shell">
        {bulkBar}
      </div>
      <div className="resource-panel-body">
        {recorderMode ? (
          <EmbeddedBrowserCatchToolkitCard
            disabled={disabled}
            loading={catchToolkit.loading}
            onClearCache={catchToolkit.clearCache}
            onMergeCapturedMedia={catchToolkit.mergeCapturedMedia}
            onRestartCapture={catchToolkit.restartCapture}
            onSaveCapturedMedia={catchToolkit.saveCapturedMedia}
            onUpdateState={catchToolkit.updateState}
            state={catchToolkit.state}
          />
        ) : null}
        {recorderMode ? (
          <details className="resource-debug-shell">
            <summary>
              <span>{t('capture.panel.details')}</span>
              <span>{t('capture.panel.count', { count: displayResources.length })}</span>
            </summary>
            <div className="resource-debug-content">
              {resourceExplorer}
            </div>
          </details>
        ) : (
          resourceExplorer
        )}
      </div>
    </PanelShell>
  );
};

export default EmbeddedBrowserResourcePanel;
