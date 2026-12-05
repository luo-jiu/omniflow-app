import type { Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';

import { hlsFragmentSourceId, pickDefaultHlsVariant, projectHlsFragmentListTrack, selectHlsAudioRendition } from '../../../../electron/service/embedded-browser/processing/hls-media-selection';
import type { HlsFragmentListTrack, HlsSelectionInspection } from '../../../../electron/service/embedded-browser/contracts/hls';
import { applyCatCatchHlsSegmentQueryToPlan as applyEmbeddedBrowserHlsSegmentQuery } from '../../../../electron/service/embedded-browser/cat-catch-port/hls/segment-query';

import {
  verifyHlsResourceKey,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource-panel-actions';
import {
  discardEmbeddedBrowserHlsRecording,
  downloadEmbeddedBrowserDirectFile,
  downloadEmbeddedBrowserHlsManifest,
  startEmbeddedBrowserHlsRecording,
  stopEmbeddedBrowserHlsRecording,
  inspectEmbeddedBrowserHlsSelection,
  downloadEmbeddedBrowserHlsPlan,
  listEmbeddedBrowserHlsTaskSnapshots,
  listEmbeddedBrowserCapturedResources,
  retryEmbeddedBrowserHlsPlanFailed, reserveEmbeddedBrowserTaskStart, releaseEmbeddedBrowserTaskStart,
  subscribeEmbeddedBrowserHlsTask,
  type EmbeddedBrowserHlsTaskProjection,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource.api';
import { withResourceRefererHeader } from '@/features/embedded-browser/resources/services/embedded-browser-resource-request';
import {
  describeEmbeddedBrowserHlsKeyVerificationResult,
  isAes128Segment,
  normalizeHlsKeyCandidateValue,
  type EmbeddedBrowserHlsKeyVerificationResult,
} from '@/features/embedded-browser/resources/model/embedded-browser-hls-key-verifier';
import { findHlsLiveOutput, getHlsOutput, rememberHlsOutput, setHlsLiveOutputPhase, subscribeHlsLiveOutputs, subscribeHlsLiveResults, takeHlsOutput } from './hls-retry-output';
import { projectHlsFragmentStates, selectNewestMatchingHlsTaskProjection } from './hls-task-projection';

import { filterHlsRenditionsForVariant } from '../hls-rendition-groups';
import { hlsWorkspaceKey, type HlsWorkspaceDestination, type ToolWorkspaceMediaHlsRequest } from '../types';

export type HlsTaskStage = 'preparing' | 'downloading-fragments' | 'rewriting-playlist' | 'ffmpeg' | 'completed' | 'error';

export type HlsTaskLogEntry = {
  createdAt: number;
  id: string;
  level: 'error' | 'info' | 'success';
  mode?: 'direct-manifest' | 'local-plan';
  stage?: HlsTaskStage;
  text: string;
};

export type HlsTaskStatus = {
  canRetry?: boolean;
  canRetryLiveExport?: boolean;
  bytesReceived?: number;
  bytesTotal?: number;
  completedFragments: number;
  durationSeconds?: number;
  error?: string;
  etaSeconds?: number;
  ffmpegSpeedText?: string;
  failedFragments?: number[];
  fragmentStates?: string;
  fragmentLayout?: EmbeddedBrowserHlsTaskProjection['fragmentLayout'];
  lastOutputPath?: string;
  logs: HlsTaskLogEntry[];
  mode?: 'direct-manifest' | 'local-plan';
  processedSeconds?: number;
  requestId?: string;
  finishedLiveRequestId?: string;
  speedBps?: number;
  stage?: HlsTaskStage;
  state: 'idle' | 'running' | 'success' | 'error';
  totalFragments: number;
};

export type HlsLiveRecordingState = 'idle' | 'starting' | 'recording' | 'stopping';

export type HlsFragmentList = {
  state: 'idle' | 'ready' | 'loading' | 'error' | 'unavailable';
  tracks: HlsFragmentListTrack[];
};

export type HlsVariantOption = {
  label: string;
  value: string;
};

export type HlsRenditionOption = {
  groupId?: string;
  label: string;
  value: string;
};

type UseHlsDownloadTaskInput = {
  destination?: HlsWorkspaceDestination;
  destinationHistory?: Map<string, {requestId: string; destination: HlsWorkspaceDestination}>;
  createOutputTargetSnapshot?: () => Promise<{
    cleanupOutputDirectory: () => Promise<void>;
    outputDirectoryPath?: string;
    persistOutput: (outputPath: string) => Promise<void>;
  }>;
  hlsRequest: ToolWorkspaceMediaHlsRequest | null;
  ambiguousSources?: ReadonlySet<string>;
  showFragmentDetails?: boolean;
  onCleanupOutputDirectory?: (outputDirectoryPath: string) => Promise<void>;
  outputDirectoryPath?: string;
  resolveOutputDirectoryPath?: () => Promise<string | undefined>;
  onPersistOutput: (outputPath: string) => Promise<void>;
};

function deriveHlsOutputFileName(url: string) {
  try {
    const fileName = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '')
      .replace(/\.(m3u8|m3u)$/i, '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim();
    if (fileName) {
      return `${fileName}.mp4`;
    }
  } catch {
    // Fall through to a stable fallback.
  }
  return 'hls-media.mp4';
}

function formatHlsVariantLabel(variant: {
  averageBandwidth?: number;
  bandwidth?: number;
  codecs?: string;
  frameRate?: number;
  resolution?: string;
  url: string;
}, index: number, t: Translate) {
  const parts: string[] = [];
  if (variant.resolution) {
    parts.push(variant.resolution);
  }
  const preferredBandwidth = variant.averageBandwidth || variant.bandwidth;
  if (preferredBandwidth && Number.isFinite(preferredBandwidth)) {
    const mbps = preferredBandwidth / 1000 / 1000;
    parts.push(`${mbps >= 1 ? mbps.toFixed(1) : (preferredBandwidth / 1000).toFixed(0)} ${mbps >= 1 ? 'Mbps' : 'Kbps'}`);
  }
  if (variant.codecs) {
    parts.push(variant.codecs);
  }
  if (variant.frameRate && Number.isFinite(variant.frameRate)) {
    parts.push(`${variant.frameRate.toFixed(2)} fps`);
  }
  return parts.join(' · ') || t('media.hls.variant', { index: index + 1 });
}

function formatHlsRenditionOptionLabel(rendition: {
  autoselect?: boolean;
  default?: boolean;
  forced?: boolean;
  groupId?: string;
  language?: string;
  name?: string;
  url?: string;
}, index: number, t: Translate) {
  const parts: string[] = [];
  if (rendition.name) {
    parts.push(rendition.name);
  }
  if (rendition.language) {
    parts.push(rendition.language);
  }
  return parts.join(' · ') || rendition.groupId || t('media.hls.track', { index: index + 1 });
}

function createHlsTaskLogEntry(input: {
  level?: HlsTaskLogEntry['level'];
  mode?: HlsTaskLogEntry['mode'];
  stage?: HlsTaskStage;
  text: string;
}) {
  return {
    createdAt: Date.now(),
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    level: input.level || 'info',
    mode: input.mode,
    stage: input.stage,
    text: input.text,
  } satisfies HlsTaskLogEntry;
}

function appendHlsTaskLogs(logs: HlsTaskLogEntry[], ...entries: HlsTaskLogEntry[]) {
  return [...logs, ...entries].slice(-14);
}

function clampHlsFragmentRangeValue(value: number, total: number) {
  if (!Number.isFinite(value) || total <= 0) {
    return 1;
  }
  return Math.min(total, Math.max(1, Math.round(value)));
}

function createHlsPlanSlice(
  plan: ToolWorkspaceMediaHlsRequest['plan'],
  input: {
    endFragment: number;
    startFragment: number;
    threadCount: number;
  },
) {
  const totalFragments = plan.fragments.length;
  const startFragment = clampHlsFragmentRangeValue(input.startFragment, totalFragments);
  const endFragment = clampHlsFragmentRangeValue(input.endFragment, totalFragments);
  if (endFragment < startFragment) {
    return {
      error: 'media.hls.invalidRange' as const,
      ok: false as const,
    };
  }

  const startIndex = startFragment - 1;
  const endIndex = endFragment - 1;
  const selectedFragments = plan.fragments.filter((fragment, index) => {
    const sourceIndex = typeof fragment.index === 'number' ? fragment.index : index;
    return sourceIndex >= startIndex && sourceIndex <= endIndex;
  });
  if (!selectedFragments.length) {
    return {
      error: 'media.hls.emptyRange' as const,
      ok: false as const,
    };
  }

  const selectedSourceIndexes = new Set(
    selectedFragments.map((fragment, index) => (
      typeof fragment.index === 'number' ? fragment.index : index
    )),
  );
  const selectedSegments = plan.segments.filter((_, index) => selectedSourceIndexes.has(index));
  const durationSeconds = selectedFragments.reduce((total, fragment) => total + Number(fragment.duration || 0), 0);

  return {
    ok: true as const,
    plan: {
      ...plan,
      durationSeconds,
      encryptedSegmentCount: selectedFragments.filter((fragment) => Boolean(fragment.key?.url || fragment.key?.method)).length,
      fragmentCount: selectedFragments.length,
      fragments: selectedFragments,
      partCount: selectedFragments.filter((fragment) => fragment.part).length,
      segmentCount: selectedSegments.length,
      segments: selectedSegments,
      suggestedThreadCount: Math.max(1, Math.round(input.threadCount)),
    },
  };
}

export function hlsManifestUrls(request: ToolWorkspaceMediaHlsRequest | null) {
  if (!request) return [];
  return Array.from(new Set([
    request.plan.manifestUrl,
    ...(request.plan.variants ?? []).map(variant => variant.url),
    ...(request.plan.renditions ?? []).map(rendition => rendition.url),
  ].map(url => url?.trim()).filter((url): url is string => Boolean(url))));
}

function workspaceTaskPrefix(resourceId: string) {
  return 'hls-tool-' + encodeURIComponent(resourceId) + '=';
}

export function useHlsDownloadTask(input: UseHlsDownloadTaskInput) {
  const { t, locale } = useI18n();
  const { toast: Toast } = useBrowserWindowFeedback();
  const {
    createOutputTargetSnapshot,
    destination,
    destinationHistory,
    hlsRequest,
    onCleanupOutputDirectory,
    onPersistOutput,
    outputDirectoryPath,
    resolveOutputDirectoryPath,
  } = input;
  const playlistKey = hlsRequest && hlsWorkspaceKey(hlsRequest.resource);
  const rememberDestination = React.useCallback((requestId: string) => {
    if (playlistKey && destination) destinationHistory?.set(playlistKey, { requestId, destination });
  }, [playlistKey, destination, destinationHistory]);
  const tabId = hlsRequest?.resource.tabId;
  const resourceId = hlsRequest?.resource.id;
  const live = React.useSyncExternalStore(subscribeHlsLiveOutputs, () => findHlsLiveOutput(tabId, resourceId));
  const [savingHls, setSavingHls] = React.useState(false);
  const [verifyingHlsKey, setVerifyingHlsKey] = React.useState(false);
  const [hlsManualKeyDraft, setHlsManualKeyDraft] = React.useState('');
  const [hlsSegmentQueryDraft, setHlsSegmentQueryDraft] = React.useState('');
  const [selectedHlsVariantUrl, setSelectedHlsVariantUrl] = React.useState(live?.selectedVariantUrl || hlsRequest?.selection?.variantUrl || '');
  const [selectedHlsAudioRenditionUrl, setSelectedHlsAudioRenditionUrl] = React.useState(live?.selectedAudioUrl || hlsRequest?.selection?.audioRenditionUrl || '');
  const [selectedHlsSubtitleRenditionUrl, setSelectedHlsSubtitleRenditionUrl] = React.useState('');
  const [hlsThreadCountDraft, setHlsThreadCountDraft] = React.useState(6);
  const [hlsRangeStartDraft, setHlsRangeStartDraft] = React.useState(1);
  const [hlsRangeEndDraft, setHlsRangeEndDraft] = React.useState(1);
  const [hlsKeyVerificationResult, setHlsKeyVerificationResult] = React.useState<EmbeddedBrowserHlsKeyVerificationResult | null>(null);
  const hlsLiveRecordingState: HlsLiveRecordingState = live?.phase === 'delivering' ? 'stopping'
    : live && live.phase !== 'export-error' ? live.phase : 'idle';
  const [hlsTaskStatus, setHlsTaskStatus] = React.useState<HlsTaskStatus>({
    bytesReceived: undefined,
    bytesTotal: undefined,
    completedFragments: 0,
    durationSeconds: undefined,
    etaSeconds: undefined,
    ffmpegSpeedText: undefined,
    logs: [],
    processedSeconds: undefined,
    state: 'idle',
    speedBps: undefined,
    totalFragments: 0,
  });
  const activeHlsTaskRequestIdRef = React.useRef('');
  const activeHlsTaskManifestUrlRef = React.useRef('');
  const activeHlsTaskRevisionRef = React.useRef(0);
  const activeHlsKeyVerificationTokenRef = React.useRef('');
  const normalizedHlsManualKey = React.useMemo(() => (
    normalizeHlsKeyCandidateValue(hlsManualKeyDraft) || ''
  ), [hlsManualKeyDraft]);
  const hlsManualKeyInputMode = React.useMemo(() => {
    const normalizedDraft = String(hlsManualKeyDraft || '').trim();
    if (!normalizedDraft) {
      return '';
    }
    return /^(?:0x)?[0-9a-f]{32}$/i.test(normalizedDraft) ? 'hex' : 'base64';
  }, [hlsManualKeyDraft]);
  const hlsManualKeyInvalid = Boolean(String(hlsManualKeyDraft || '').trim()) && !normalizedHlsManualKey;
  const hlsSegmentQuery = hlsSegmentQueryDraft.trim() || undefined;
  const canVerifyHlsKey = React.useMemo(() => Boolean(hlsRequest?.manifest.segments.some(isAes128Segment)), [hlsRequest]);
  const hlsVariantOptions = React.useMemo<HlsVariantOption[]>(() => {
    if (!hlsRequest?.plan.variants.length) {
      return [];
    }
    return hlsRequest.plan.variants.map((variant, index) => ({
      label: formatHlsVariantLabel(variant, index, t),
      value: variant.url,
    }));
  }, [hlsRequest, t]);
  const hlsSelectedVariantLabel = React.useMemo(() => {
    if (!selectedHlsVariantUrl) {
      return '';
    }
    return hlsVariantOptions.find((option) => option.value === selectedHlsVariantUrl)?.label || '';
  }, [hlsVariantOptions, selectedHlsVariantUrl]);
  const hlsAudioRenditions = React.useMemo(() => (
    (hlsRequest?.plan.renditions || []).filter((rendition) => String(rendition.type || '').toUpperCase() === 'AUDIO')
  ), [hlsRequest]);
  const hlsSubtitleRenditions = React.useMemo(() => (
    (hlsRequest?.plan.renditions || []).filter((rendition) => String(rendition.type || '').toUpperCase() === 'SUBTITLES')
  ), [hlsRequest]);
  const hlsDefaultVariant = React.useMemo(() => (
    pickDefaultHlsVariant(hlsRequest?.plan.variants || [])
  ), [hlsRequest]);
  const hlsSelectedVariant = React.useMemo(() => {
    if (!selectedHlsVariantUrl) {
      return null;
    }
    return hlsRequest?.plan.variants.find((variant) => variant.url === selectedHlsVariantUrl) || null;
  }, [hlsRequest, selectedHlsVariantUrl]);
  const hlsEffectiveVariant = hlsSelectedVariant || hlsDefaultVariant;
  const [inspectionAttempt, setInspectionAttempt] = React.useState(0);
  const [checkedSelection, setCheckedSelection] = React.useState<{
    request: ToolWorkspaceMediaHlsRequest; variantUrl: string; audioUrl: string; attempt: number; result: HlsSelectionInspection;
  } | null>(null);
  const variantUrl = hlsEffectiveVariant?.url;
  const isMaster = Boolean(hlsRequest?.plan.isMaster);
  const canInspectSelection = Boolean(isMaster && hlsRequest && /^https?:\/\//i.test(hlsRequest.resource.url) && variantUrl);
  const inspection = checkedSelection?.request === hlsRequest && checkedSelection?.variantUrl === variantUrl
    && checkedSelection?.audioUrl === selectedHlsAudioRenditionUrl && checkedSelection.attempt === inspectionAttempt
    ? checkedSelection.result : undefined;
  const isLive = live ? true : isMaster ? (inspection ? inspection.isLive ?? null : undefined) : hlsRequest?.plan.isLive;
  // Failed rows also need their track mapping to retry without opening the details.
  const needFragmentRows = input.showFragmentDetails !== false || hlsTaskStatus.state === 'error';
  const fragmentList = React.useMemo<HlsFragmentList>(() => {
    if (!hlsRequest || !needFragmentRows) return { state: 'idle', tracks: [] };
    if (!isMaster) return { state: 'ready', tracks: [projectHlsFragmentListTrack('primary', hlsRequest.plan)] };
    if (!canInspectSelection) return { state: 'unavailable', tracks: [] };
    if (!inspection) return { state: 'loading', tracks: [] };
    if (!inspection.tracks || inspection.error) return { state: 'error', tracks: [] };
    return { state: 'ready', tracks: inspection.tracks };
  }, [hlsRequest, isMaster, canInspectSelection, inspection, needFragmentRows]);
  React.useEffect(() => {
    if (!hlsRequest || !canInspectSelection || !variantUrl) return;
    let disposed = false;
    const selection = { request: hlsRequest, variantUrl, audioUrl: selectedHlsAudioRenditionUrl, attempt: inspectionAttempt };
    void inspectEmbeddedBrowserHlsSelection(hlsRequest.resource.tabId, {
      resourceId: hlsRequest.resource.id, variantUrl, audioRenditionUrl: selectedHlsAudioRenditionUrl || undefined,
    }).then(result => {
      if (!disposed) setCheckedSelection({ ...selection, result });
    }).catch(() => {
      if (!disposed) setCheckedSelection({ ...selection, result: {} });
    });
    return () => { disposed = true; };
  }, [hlsRequest, canInspectSelection, selectedHlsAudioRenditionUrl, variantUrl, inspectionAttempt]);
  const hlsAudioRenditionOptions = React.useMemo<HlsRenditionOption[]>(() => (
    filterHlsRenditionsForVariant(hlsAudioRenditions, hlsEffectiveVariant, 'AUDIO')
      .filter((rendition) => Boolean(rendition.url))
      .map((rendition, index) => ({
        groupId: rendition.groupId,
        label: formatHlsRenditionOptionLabel(rendition, index, t),
        value: String(rendition.url || ''),
      }))
  ), [hlsAudioRenditions, hlsEffectiveVariant, t]);
  const hlsSubtitleRenditionOptions = React.useMemo<HlsRenditionOption[]>(() => (
    filterHlsRenditionsForVariant(hlsSubtitleRenditions, hlsEffectiveVariant, 'SUBTITLES')
      .filter((rendition) => Boolean(rendition.url))
      .map((rendition, index) => ({
        groupId: rendition.groupId,
        label: formatHlsRenditionOptionLabel(rendition, index, t),
        value: String(rendition.url || ''),
      }))
  ), [hlsEffectiveVariant, hlsSubtitleRenditions, t]);
  const hlsSelectedAudioRendition = React.useMemo(() => hlsEffectiveVariant
    ? selectHlsAudioRendition(hlsEffectiveVariant, hlsAudioRenditions, selectedHlsAudioRenditionUrl) || null
    : null, [hlsAudioRenditions, hlsEffectiveVariant, selectedHlsAudioRenditionUrl]);
  const hlsSelectedSubtitleRendition = React.useMemo(() => (
    hlsSubtitleRenditions.find((rendition) => rendition.url === selectedHlsSubtitleRenditionUrl) || null
  ), [hlsSubtitleRenditions, selectedHlsSubtitleRenditionUrl]);
  const hlsTaskManifestUrls = React.useMemo(() => hlsManifestUrls(hlsRequest), [hlsRequest]);
  const hlsManifestSourceIds = React.useMemo(() => new Set(hlsTaskManifestUrls.map(hlsFragmentSourceId)), [hlsTaskManifestUrls]);
  const hlsCanSelectVariant = Boolean(
    hlsRequest?.plan.isMaster
    && /^https?:\/\//i.test(hlsRequest?.plan.manifestUrl || '')
    && hlsVariantOptions.length > 0,
  );
  const hlsCanTuneLocalDownloader = Boolean(hlsRequest && !hlsRequest.plan.isMaster && hlsRequest.plan.fragmentCount > 0);
  const normalizedHlsThreadCount = Math.max(1, Math.round(Number(hlsThreadCountDraft || 0) || 0));
  const normalizedHlsRangeStart = hlsRequest?.plan.fragmentCount
    ? clampHlsFragmentRangeValue(hlsRangeStartDraft, hlsRequest.plan.fragmentCount)
    : 1;
  const normalizedHlsRangeEnd = hlsRequest?.plan.fragmentCount
    ? clampHlsFragmentRangeValue(hlsRangeEndDraft, hlsRequest.plan.fragmentCount)
    : 1;
  const hlsUsingCustomThreadCount = Boolean(
    hlsCanTuneLocalDownloader
    && normalizedHlsThreadCount !== Math.max(1, hlsRequest?.plan.suggestedThreadCount || 6),
  );
  const hlsUsingFragmentRange = Boolean(
    hlsCanTuneLocalDownloader
    && (
      normalizedHlsRangeStart !== 1
      || normalizedHlsRangeEnd !== Math.max(1, hlsRequest?.plan.fragmentCount || 1)
    ),
  );
  React.useEffect(() => {
    setHlsManualKeyDraft('');
    setHlsSegmentQueryDraft('');
    const recording = findHlsLiveOutput(tabId, resourceId);
    setSelectedHlsVariantUrl(recording?.selectedVariantUrl || hlsRequest?.selection?.variantUrl || '');
    setSelectedHlsAudioRenditionUrl(recording?.selectedAudioUrl || hlsRequest?.selection?.audioRenditionUrl || '');
    setSelectedHlsSubtitleRenditionUrl('');
    setHlsThreadCountDraft(Math.max(1, hlsRequest?.plan.suggestedThreadCount || 6));
    setHlsRangeStartDraft(1);
    setHlsRangeEndDraft(Math.max(1, hlsRequest?.plan.fragmentCount || 1));
    setHlsKeyVerificationResult(null);
    setVerifyingHlsKey(false);
    activeHlsTaskRequestIdRef.current = recording?.requestId || '';
    activeHlsTaskManifestUrlRef.current = '';
    activeHlsTaskRevisionRef.current = 0;
    activeHlsKeyVerificationTokenRef.current = '';
    setHlsTaskStatus({
      bytesReceived: undefined,
      bytesTotal: undefined,
      completedFragments: 0,
      durationSeconds: hlsRequest?.plan.durationSeconds || undefined,
      etaSeconds: undefined,
      ffmpegSpeedText: undefined,
      logs: [],
      processedSeconds: undefined,
      state: 'idle',
      speedBps: undefined,
      totalFragments: hlsRequest?.plan.fragmentCount || 0,
    });
    return () => { activeHlsTaskRequestIdRef.current = ''; };
  }, [tabId, resourceId, hlsRequest?.id, hlsRequest?.selection?.variantUrl, hlsRequest?.selection?.audioRenditionUrl, hlsRequest?.plan.durationSeconds, hlsRequest?.plan.fragmentCount, hlsRequest?.plan.manifestUrl, hlsRequest?.plan.suggestedThreadCount]);

  React.useEffect(() => subscribeHlsLiveResults(result => {
    if (result.tabId !== tabId || result.resourceId !== resourceId) return;
    activeHlsTaskRequestIdRef.current = '';
    setHlsTaskStatus(previous => ({
      ...previous, state: result.state, requestId: undefined, finishedLiveRequestId: result.requestId, error: result.error,
      lastOutputPath: result.outputPath, stage: result.state === 'success' ? 'completed' : result.state === 'error' ? 'error' : undefined,
    }));
  }), [tabId, resourceId]);

  React.useEffect(() => {
    if (selectedHlsAudioRenditionUrl && !hlsAudioRenditionOptions.some((option) => option.value === selectedHlsAudioRenditionUrl)) {
      setSelectedHlsAudioRenditionUrl('');
    }
    if (selectedHlsSubtitleRenditionUrl && !hlsSubtitleRenditionOptions.some((option) => option.value === selectedHlsSubtitleRenditionUrl)) {
      setSelectedHlsSubtitleRenditionUrl('');
    }
  }, [
    hlsAudioRenditionOptions,
    hlsSubtitleRenditionOptions,
    selectedHlsAudioRenditionUrl,
    selectedHlsSubtitleRenditionUrl,
  ]);

  React.useEffect(() => {
    if (!hlsRequest) {
      return;
    }
    setHlsKeyVerificationResult(null);
    activeHlsKeyVerificationTokenRef.current = '';
    setVerifyingHlsKey(false);
  }, [hlsManualKeyDraft, selectedHlsVariantUrl, hlsRequest]);

  React.useEffect(() => {
    if (!hlsRequest) {
      return;
    }
    let disposed = false;
    const selectProjection = (items: EmbeddedBrowserHlsTaskProjection[]) => {
      const recording = findHlsLiveOutput(hlsRequest.resource.tabId, hlsRequest.resource.id);
      const requestId = recording?.requestId || activeHlsTaskRequestIdRef.current;
      if (isLive && !requestId) return null;
      const eligible = items.filter(item => {
        if (item.requestId?.startsWith('hls-live-')) return item.requestId === recording?.requestId;
        if (item.requestId?.startsWith('hls-tool-')) return item.requestId.startsWith(workspaceTaskPrefix(hlsRequest.resource.id));
        if (item.requestId?.startsWith('hls-save-')) return false;
        // Older tasks do not carry a capture ID. Do not adopt a sibling's shared source.
        if (!requestId && input.ambiguousSources?.size) {
          if (input.ambiguousSources.has(hlsFragmentSourceId(item.manifestUrl))) return false;
          if (item.fragmentLayout?.some(track => track.kind === 'primary' && input.ambiguousSources?.has(track.sourceId))) return false;
        }
        return true;
      });
      if (!eligible.length) return null;
      return selectNewestMatchingHlsTaskProjection(eligible, {
        afterRevision: activeHlsTaskRevisionRef.current,
        manifestUrls: hlsTaskManifestUrls,
        manifestSourceIds: hlsManifestSourceIds,
        requestId: requestId || undefined,
        tabId: hlsRequest.resource.tabId,
      });
    };
    const applyProjection = (payload: EmbeddedBrowserHlsTaskProjection | null) => {
      if (!payload || disposed) return;
      activeHlsTaskRevisionRef.current = payload.revision;
      if (!activeHlsTaskRequestIdRef.current && payload.requestId) {
        activeHlsTaskRequestIdRef.current = payload.requestId;
        activeHlsTaskManifestUrlRef.current = payload.manifestUrl;
      }
      // The stop response and the original destination own live completion and re-export.
      if (payload.requestId?.startsWith('hls-live-') && payload.status !== 'running') return;
      setHlsTaskStatus((previous) => {
        const nextLog = payload.message
          ? appendHlsTaskLogs(
            previous.logs,
            createHlsTaskLogEntry({
              level: payload.status === 'error' ? 'error' : payload.status === 'success' ? 'success' : 'info',
              mode: payload.mode,
              stage: payload.stage,
              text: payload.message,
            }),
          )
          : previous.logs;
        return {
          canRetry: payload.canRetry,
          bytesReceived: payload.bytesReceived ?? (payload.status === 'running' ? previous.bytesReceived : undefined),
          bytesTotal: payload.bytesTotal ?? (payload.status === 'running' ? previous.bytesTotal : undefined),
          completedFragments: payload.completedFragments ?? previous.completedFragments,
          durationSeconds: payload.durationSeconds ?? previous.durationSeconds,
          error: payload.status === 'error' ? payload.error : undefined,
          etaSeconds: payload.etaSeconds ?? (payload.status === 'running' ? previous.etaSeconds : undefined),
          fragmentStates: payload.fragmentStates,
          fragmentLayout: payload.fragmentLayout,
          ffmpegSpeedText: payload.ffmpegSpeedText ?? (payload.stage === 'ffmpeg' && payload.status === 'running' ? previous.ffmpegSpeedText : undefined),
          failedFragments: payload.status === 'error'
            ? (payload.failedFragments ?? previous.failedFragments)
            : (payload.failedFragments ?? undefined),
          lastOutputPath: payload.outputPath || previous.lastOutputPath,
          logs: nextLog,
          mode: payload.mode,
          processedSeconds: payload.processedSeconds ?? (payload.stage === 'ffmpeg' && payload.status === 'running' ? previous.processedSeconds : undefined),
          requestId: payload.requestId || previous.requestId,
          speedBps: payload.speedBps ?? (payload.status === 'running' ? previous.speedBps : undefined),
          stage: payload.stage,
          state: payload.status === 'running'
            ? 'running'
            : payload.status === 'success'
              ? 'success'
              : 'error',
          totalFragments: payload.totalFragments ?? previous.totalFragments,
        };
      });
    };
    const unsubscribe = subscribeEmbeddedBrowserHlsTask(event => applyProjection(selectProjection([event])));
    void listEmbeddedBrowserHlsTaskSnapshots(hlsRequest.resource.tabId)
      .then(snapshots => { if (!disposed) applyProjection(selectProjection(snapshots)); })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [hlsRequest, hlsTaskManifestUrls, hlsManifestSourceIds, input.ambiguousSources, isLive]);

  const handleSaveHls = React.useCallback(async () => {
    if (!hlsRequest) {
      Toast.warning(t('media.hls.empty'));
      return;
    }
    if (isLive) {
      Toast.warning(t('capture.hls.needsRecording'));
      return;
    }
    if (hlsManualKeyInvalid) {
      Toast.warning(t('capture.hls.invalidRecordingKey'));
      return;
    }
    if (selectedHlsAudioRenditionUrl && (normalizedHlsManualKey || hlsUsingCustomThreadCount || hlsUsingFragmentRange)) {
      Toast.warning(t('capture.hls.dualAdvanced'));
      return;
    }
    let effectivePlan = applyEmbeddedBrowserHlsSegmentQuery(hlsRequest.plan, hlsSegmentQuery ?? null);
    if (hlsCanTuneLocalDownloader && (hlsUsingCustomThreadCount || hlsUsingFragmentRange)) {
      const slicedPlanResult = createHlsPlanSlice(effectivePlan, {
        endFragment: normalizedHlsRangeEnd,
        startFragment: normalizedHlsRangeStart,
        threadCount: normalizedHlsThreadCount,
      });
      if (!slicedPlanResult.ok) {
        Toast.warning(t(slicedPlanResult.error));
        return;
      }
      effectivePlan = slicedPlanResult.plan;
    }
    setSavingHls(true);
    let outputProduced = false;
    let failedFragments: number[] | undefined;
    let outputTarget: {
      cleanupOutputDirectory: () => Promise<void>;
      outputDirectoryPath?: string;
      persistOutput: (outputPath: string) => Promise<void>;
    } | null = null;
    let taskOutputDirectoryPath: string | undefined;
    const requestId = workspaceTaskPrefix(hlsRequest.resource.id) + crypto.randomUUID();
    rememberDestination(requestId);
    try {
      const effectiveManifestUrl = hlsEffectiveVariant?.url || hlsRequest.plan.manifestUrl;
      const useMasterSelection = hlsRequest.plan.isMaster && /^https?:\/\//i.test(hlsRequest.resource.url);
      const taskMode = 'local-plan';
      activeHlsTaskRequestIdRef.current = requestId;
      activeHlsTaskManifestUrlRef.current = effectiveManifestUrl;
      setHlsTaskStatus({
        bytesReceived: undefined,
        bytesTotal: undefined,
        completedFragments: 0,
        durationSeconds: effectivePlan.durationSeconds,
        error: undefined,
        etaSeconds: undefined,
        ffmpegSpeedText: undefined,
        failedFragments: undefined,
        lastOutputPath: undefined,
        logs: [
          createHlsTaskLogEntry({
            mode: taskMode,
            stage: 'preparing',
            text: t('media.hls.created'),
          }),
          createHlsTaskLogEntry({
            mode: taskMode,
            stage: 'preparing',
            text: selectedHlsVariantUrl ? t('media.hls.selectedVideo', { label: hlsSelectedVariantLabel || selectedHlsVariantUrl }) : t('capture.hls.autoQuality'),
          }),
          ...(selectedHlsAudioRenditionUrl ? [createHlsTaskLogEntry({
            mode: taskMode,
            stage: 'preparing',
            text: t('media.hls.selectedAudio', { label: hlsSelectedAudioRendition?.name || hlsSelectedAudioRendition?.language || selectedHlsAudioRenditionUrl }),
          })] : []),
          ...(hlsSegmentQuery || hlsUsingCustomThreadCount || hlsUsingFragmentRange ? [createHlsTaskLogEntry({
            mode: 'local-plan',
            stage: 'preparing',
            text: hlsSegmentQuery
              ? t('media.hls.replaceQuery')
              : t('media.hls.controls', { threads: normalizedHlsThreadCount, first: normalizedHlsRangeStart, last: normalizedHlsRangeEnd }),
          })] : []),
        ],
        mode: taskMode,
        processedSeconds: undefined,
        requestId,
        speedBps: undefined,
        stage: 'preparing',
        state: 'running',
        totalFragments: effectivePlan.fragmentCount,
      });
      await reserveEmbeddedBrowserTaskStart(hlsRequest.resource.tabId, requestId);
      outputTarget = createOutputTargetSnapshot
        ? await createOutputTargetSnapshot()
        : {
          cleanupOutputDirectory: async () => {
            if (taskOutputDirectoryPath) {
              await onCleanupOutputDirectory?.(taskOutputDirectoryPath);
            }
          },
          outputDirectoryPath: await (resolveOutputDirectoryPath?.() ?? Promise.resolve(outputDirectoryPath)),
          persistOutput: onPersistOutput,
        };
      taskOutputDirectoryPath = outputTarget.outputDirectoryPath;
      rememberHlsOutput(hlsRequest.resource.tabId, requestId, outputTarget);
      const outputOptions = {
        outputDirectoryPath: taskOutputDirectoryPath,
        resourceId: hlsRequest.resource.id,
        requestId,
        suggestedFileName: deriveHlsOutputFileName(effectiveManifestUrl),
        useSystemSaveDialog: false,
      };
      const result = useMasterSelection
        ? await downloadEmbeddedBrowserHlsManifest(hlsRequest.resource.tabId, {
            ...outputOptions,
            audioRenditionUrl: selectedHlsAudioRenditionUrl || undefined,
            manualKeyBase64: normalizedHlsManualKey || undefined,
            segmentQuery: hlsSegmentQuery,
            variantUrl: selectedHlsVariantUrl || undefined,
          })
        : await downloadEmbeddedBrowserHlsPlan(hlsRequest.resource.tabId, {
            ...outputOptions,
            manualKeyBase64: normalizedHlsManualKey || undefined,
            plan: effectivePlan,
          });
      failedFragments = result?.failedFragments;
      if (result?.cancelled) {
        takeHlsOutput(hlsRequest.resource.tabId, requestId);
        await outputTarget.cleanupOutputDirectory();
        setHlsTaskStatus((previous) => ({
          ...previous,
          logs: appendHlsTaskLogs(previous.logs, createHlsTaskLogEntry({
            level: 'info',
            mode: previous.mode,
            stage: previous.stage,
            text: t('media.hls.canceled'),
          })),
          state: 'idle',
        }));
        return;
      }
      if (!result?.outputPath) {
        throw new Error(result?.error || t('media.tool.noOutput'));
      }
      outputProduced = true;
      takeHlsOutput(hlsRequest.resource.tabId, requestId);
      await outputTarget.persistOutput(result.outputPath);
    } catch (error: any) {
      if (outputTarget && !outputProduced && !failedFragments?.length) {
        takeHlsOutput(hlsRequest.resource.tabId, requestId);
        await outputTarget.cleanupOutputDirectory();
      }
      setHlsTaskStatus((previous) => ({
        ...previous,
        bytesReceived: undefined,
        bytesTotal: undefined,
        error: error?.message || t('capture.manifest.saveHlsFailed'),
        failedFragments,
        etaSeconds: undefined,
        ffmpegSpeedText: undefined,
        logs: appendHlsTaskLogs(previous.logs, createHlsTaskLogEntry({
          level: 'error',
          mode: previous.mode,
          stage: 'error',
          text: error?.message || t('capture.manifest.saveHlsFailed'),
        })),
        processedSeconds: undefined,
        stage: 'error',
        state: 'error',
        speedBps: undefined,
      }));
      Toast.error(error?.message || t('capture.manifest.saveHlsFailed'));
    } finally {
      void releaseEmbeddedBrowserTaskStart(hlsRequest.resource.tabId, requestId).catch(() => undefined);
      setSavingHls(false);
    }
  }, [
    Toast,
    t,
    hlsCanTuneLocalDownloader,
    hlsEffectiveVariant,
    isLive,
    hlsManualKeyInvalid,
    hlsRequest,
    hlsSegmentQuery,
    hlsSelectedAudioRendition,
    hlsSelectedVariantLabel,
    hlsUsingCustomThreadCount,
    hlsUsingFragmentRange,
    normalizedHlsManualKey,
    normalizedHlsRangeEnd,
    normalizedHlsRangeStart,
    normalizedHlsThreadCount,
    rememberDestination,
    createOutputTargetSnapshot,
    onCleanupOutputDirectory,
    onPersistOutput,
    outputDirectoryPath,
    resolveOutputDirectoryPath,
    selectedHlsAudioRenditionUrl,
    selectedHlsVariantUrl,
  ]);

  const handleDownloadSelectedSubtitle = React.useCallback(async () => {
    if (!hlsRequest || !selectedHlsSubtitleRenditionUrl) {
      Toast.warning(t('media.hls.selectSubtitle'));
      return;
    }
    try {
      const result = await downloadEmbeddedBrowserDirectFile(hlsRequest.resource.tabId, {
        headers: withResourceRefererHeader(hlsRequest.resource),
        outputDirectoryPath,
        suggestedFileName: deriveHlsOutputFileName(selectedHlsSubtitleRenditionUrl).replace(/\.mp4$/i, '.vtt'),
        url: selectedHlsSubtitleRenditionUrl,
        useSystemSaveDialog: false,
      });
      if (result?.cancelled) {
        return;
      }
      if (!result?.outputPath) {
        throw new Error(t('media.tool.noOutput'));
      }
      Toast.success(t('media.hls.subtitleSaved'));
    } catch (error: any) {
      Toast.error(error?.message || t('media.hls.subtitleFailed'));
    }
  }, [Toast, hlsRequest, outputDirectoryPath, selectedHlsSubtitleRenditionUrl, t]);

  const handleRetryFailedHls = React.useCallback(async (fragmentNumber?: number) => {
    if (!hlsRequest) {
      Toast.warning(t('media.hls.empty'));
      return;
    }
    if (hlsTaskStatus.mode !== 'local-plan' || hlsTaskStatus.state !== 'error' || !hlsTaskStatus.requestId) {
      if (fragmentNumber === undefined) void handleSaveHls();
      return;
    }
    if (!hlsTaskStatus.failedFragments?.length) {
      if (fragmentNumber === undefined) void handleSaveHls();
      return;
    }

    if (fragmentNumber !== undefined && !hlsTaskStatus.failedFragments.includes(fragmentNumber)) return;
    const { tabId } = hlsRequest.resource;
    const { requestId } = hlsTaskStatus;
    const outputTarget = getHlsOutput(tabId, requestId);
    if (!outputTarget) {
      Toast.warning(t('capture.hls.retryOriginalTarget'));
      return;
    }
    if (outputTarget.retrying) return;
    outputTarget.retrying = true;
    setSavingHls(true);
    try {
      activeHlsTaskRequestIdRef.current = hlsTaskStatus.requestId;
      setHlsTaskStatus((previous) => ({
        ...previous,
        error: undefined,
        ffmpegSpeedText: undefined,
        logs: appendHlsTaskLogs(previous.logs, createHlsTaskLogEntry({
          level: 'info',
          mode: 'local-plan',
          stage: 'downloading-fragments',
          text: t('media.hls.retrying', { count: fragmentNumber !== undefined ? 1 : previous.failedFragments?.length || 0 }),
        })),
        processedSeconds: undefined,
        stage: 'downloading-fragments',
        state: 'running',
      }));

      const result = await retryEmbeddedBrowserHlsPlanFailed(hlsRequest.resource.tabId, {
        requestId,
        onlyFailedFragments: true,
        ...(fragmentNumber !== undefined ? { fragmentNumber } : {}),
      });
      if (result?.cancelled || (!result?.outputPath && !result?.failedFragments?.length)) {
        await takeHlsOutput(tabId, requestId)?.cleanupOutputDirectory();
      }
      if (result?.cancelled) {
        setHlsTaskStatus(previous => previous.requestId !== requestId ? previous : { ...previous, state: 'idle', failedFragments: undefined });
        return;
      }
      if (result?.failedFragments?.length) {
        setHlsTaskStatus(previous => previous.requestId !== requestId ? previous : ({
          ...previous, canRetry: true, failedFragments: result.failedFragments,
          error: result.error ?? previous.error, state: 'error', stage: 'error',
        }));
        if (result.remainingOnly) return;
      }
      if (!result?.outputPath) {
        throw new Error(result?.error || t('media.tool.noOutput'));
      }
      takeHlsOutput(tabId, requestId);
      await outputTarget.persistOutput(result.outputPath);
    } catch (error: any) {
      setHlsTaskStatus((previous) => previous.requestId !== requestId ? previous : ({
        ...previous,
        bytesReceived: undefined,
        bytesTotal: undefined,
        error: error?.message || t('media.hls.retryFailed'),
        etaSeconds: undefined,
        ffmpegSpeedText: undefined,
        logs: appendHlsTaskLogs(previous.logs, createHlsTaskLogEntry({
          level: 'error',
          mode: previous.mode,
          stage: 'error',
          text: error?.message || t('media.hls.retryFailed'),
        })),
        processedSeconds: undefined,
        stage: 'error',
        state: 'error',
        speedBps: undefined,
      }));
      Toast.error(error?.message || t('media.hls.retryFailed'));
    } finally {
      outputTarget.retrying = false;
      setSavingHls(false);
    }
  }, [Toast, handleSaveHls, hlsRequest, hlsTaskStatus, t]);

  const handleStartLiveRecording = React.useCallback(async (track?: 'video' | 'audio') => {
    if (!hlsRequest || !isLive) return;
    if (hlsManualKeyInvalid) {
      Toast.warning(t('capture.hls.invalidRecordingKey'));
      return;
    }
    const { tabId, id: resourceId } = hlsRequest.resource;
    if (findHlsLiveOutput(tabId, resourceId)) return;
    const audioUrl = hlsSelectedAudioRendition?.url;
    const manifestUrl = track === 'audio' ? audioUrl : variantUrl || hlsRequest.plan.manifestUrl;
    if (!manifestUrl || !/^https?:\/\//i.test(manifestUrl)) {
      Toast.warning(t('capture.hls.recordingNeedsPlaylist'));
      return;
    }
    const requestId = `hls-live-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    rememberDestination(requestId);
    activeHlsTaskRequestIdRef.current = requestId;
    activeHlsTaskManifestUrlRef.current = manifestUrl;
    activeHlsTaskRevisionRef.current = 0;
    setHlsTaskStatus({
      completedFragments: 0, totalFragments: 0, requestId, mode: 'local-plan', stage: 'preparing', state: 'running',
      logs: [createHlsTaskLogEntry({ mode: 'local-plan', stage: 'preparing', text: t('capture.hls.recordingCreated') })],
    });
    const target = reserveEmbeddedBrowserTaskStart(tabId, requestId).then(async () => {
      if (createOutputTargetSnapshot) return createOutputTargetSnapshot();
      const directory = await (resolveOutputDirectoryPath?.() ?? outputDirectoryPath);
      return {
        outputDirectoryPath: directory,
        cleanupOutputDirectory: async () => { if (directory) await onCleanupOutputDirectory?.(directory); },
        persistOutput: onPersistOutput,
      };
    });
    rememberHlsOutput(tabId, requestId, {
      cleanupOutputDirectory: async () => (await target).cleanupOutputDirectory(),
      persistOutput: async path => (await target).persistOutput(path),
    }, { resourceId, selectedVariantUrl: selectedHlsVariantUrl, selectedAudioUrl: selectedHlsAudioRenditionUrl });
    try {
      const output = await target;
      if (!getHlsOutput(tabId, requestId)) return;
      const fileName = deriveHlsOutputFileName(manifestUrl);
      const result = await startEmbeddedBrowserHlsRecording(tabId, {
        manifestUrl, resourceId, requestId,
        audioRenditionUrl: !track && audioUrl !== manifestUrl ? audioUrl : undefined,
        manualKeyBase64: normalizedHlsManualKey || undefined,
        outputDirectoryPath: output.outputDirectoryPath,
        segmentQuery: hlsSegmentQuery,
        suggestedFileName: track ? fileName.replace(/\.mp4$/, `-${track}.mp4`) : fileName,
        suggestedThreadCount: hlsCanTuneLocalDownloader ? normalizedHlsThreadCount : hlsRequest.plan.suggestedThreadCount,
        useSystemSaveDialog: false,
      });
      if (result?.cancelled) {
        await takeHlsOutput(tabId, requestId, { state: 'idle' })?.cleanupOutputDirectory();
      } else if (!result?.ok) {
        throw new Error(result?.error || t('capture.hls.recordingStartFailed'));
      } else if (getHlsOutput(tabId, requestId)?.live?.phase === 'starting') {
        setHlsLiveOutputPhase(tabId, requestId, 'recording');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : t('capture.hls.recordingStartFailed');
      const failed = takeHlsOutput(tabId, requestId, { state: 'error', error: message });
      if (failed) {
        await failed.cleanupOutputDirectory().catch(() => undefined);
        Toast.error(message);
      }
    } finally {
      void releaseEmbeddedBrowserTaskStart(tabId, requestId).catch(() => undefined);
    }
  }, [Toast, t, createOutputTargetSnapshot, rememberDestination, hlsCanTuneLocalDownloader, hlsManualKeyInvalid, hlsRequest, hlsSegmentQuery,
    hlsSelectedAudioRendition, isLive, normalizedHlsManualKey, normalizedHlsThreadCount,
    onCleanupOutputDirectory, onPersistOutput, outputDirectoryPath, resolveOutputDirectoryPath, selectedHlsAudioRenditionUrl,
    selectedHlsVariantUrl, variantUrl]);

  const handleStopLiveRecording = React.useCallback(async () => {
    if (!hlsRequest) return;
    const { tabId, id } = hlsRequest.resource;
    const recording = findHlsLiveOutput(tabId, id);
    if (!recording || !['recording', 'export-error'].includes(recording.phase)) return;
    const { requestId } = recording;
    const target = getHlsOutput(tabId, requestId);
    if (!target || target.retrying) return;
    target.retrying = true;
    setHlsLiveOutputPhase(tabId, requestId, 'stopping');
    let outputPath: string | undefined;
    try {
      const result = await stopEmbeddedBrowserHlsRecording(tabId, { requestId });
      if (!getHlsOutput(tabId, requestId)) return;
      if (result?.cancelled) {
        await takeHlsOutput(tabId, requestId, { state: 'idle' })?.cleanupOutputDirectory();
        return;
      }
      if (!result?.ok || !result.outputPath) throw new Error(result?.error || t('capture.hls.recordingExportFailed'));
      outputPath = result.outputPath;
      setHlsLiveOutputPhase(tabId, requestId, 'delivering');
      await target.persistOutput(outputPath);
      takeHlsOutput(tabId, requestId, { state: 'success', outputPath });
    } catch (error) {
      if (!getHlsOutput(tabId, requestId)) return;
      const message = error instanceof Error ? error.message : t(outputPath ? 'media.tool.importRetry' : 'capture.hls.recordingExportFailed');
      if (outputPath) takeHlsOutput(tabId, requestId, { state: 'error', error: message, outputPath });
      else setHlsLiveOutputPhase(tabId, requestId, 'export-error', message);
      Toast.error(message);
    } finally {
      target.retrying = false;
    }
  }, [Toast, hlsRequest, t]);

  const handleDiscardLiveRecording = React.useCallback(async () => {
    if (!tabId || !resourceId) return;
    const recording = findHlsLiveOutput(tabId, resourceId);
    if (recording?.phase !== 'export-error') return;
    const { requestId } = recording;
    const target = getHlsOutput(tabId, requestId);
    if (!target || target.retrying) return;
    target.retrying = true;
    try {
      const result = await discardEmbeddedBrowserHlsRecording(tabId, { requestId });
      if (!result?.ok) throw new Error(result?.error || t('capture.hls.discardFailed'));
      await takeHlsOutput(tabId, requestId, { state: 'idle' })?.cleanupOutputDirectory();
    } catch (error) {
      Toast.error(error instanceof Error ? error.message : t('capture.hls.discardFailed'));
    } finally {
      target.retrying = false;
    }
  }, [Toast, resourceId, tabId, t]);

  const handleVerifyHlsKey = React.useCallback(async () => {
    if (!hlsRequest) {
      Toast.warning(t('media.hls.empty'));
      return;
    }
    const verificationToken = `${hlsRequest.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    activeHlsKeyVerificationTokenRef.current = verificationToken;
    setVerifyingHlsKey(true);
    try {
      const snapshot = await listEmbeddedBrowserCapturedResources(hlsRequest.resource.tabId);
      const resources = snapshot?.status === 'active' ? snapshot.resources : [];
      const result = await verifyHlsResourceKey({
        manualKeyBase64: normalizedHlsManualKey || undefined,
        manifest: hlsRequest.manifest,
        manifestResource: hlsRequest.resource,
        resources,
      });
      if (activeHlsKeyVerificationTokenRef.current !== verificationToken) {
        return;
      }
      setHlsKeyVerificationResult(result);
      const message = describeEmbeddedBrowserHlsKeyVerificationResult(result, locale);
      if (result.mediaAlreadyReadable || result.ok) Toast.success(message);
      else Toast.warning(message);
    } catch (error: any) {
      const fallbackResult = {
        error: error?.message || t('capture.manifest.keyFailed'),
        mediaAlreadyReadable: false,
        ok: false,
        reason: 'verify-failed',
      } satisfies EmbeddedBrowserHlsKeyVerificationResult;
      if (activeHlsKeyVerificationTokenRef.current !== verificationToken) {
        return;
      }
      setHlsKeyVerificationResult(fallbackResult);
      Toast.error(fallbackResult.error);
    } finally {
      if (activeHlsKeyVerificationTokenRef.current === verificationToken) {
        activeHlsKeyVerificationTokenRef.current = '';
        setVerifyingHlsKey(false);
      }
    }
  }, [Toast, hlsRequest, locale, normalizedHlsManualKey, t]);

  const displayedStatus: HlsTaskStatus = live ? {
    ...hlsTaskStatus, requestId: live.requestId, canRetryLiveExport: live.phase === 'export-error',
    state: live.phase === 'export-error' ? 'error' : 'running',
    error: live.error,
  } : hlsTaskStatus;

  const fragmentProgress = !isLive && hlsTaskStatus.mode === 'local-plan' && hlsTaskStatus.state !== 'idle'
    ? projectHlsFragmentStates(fragmentList.tracks, hlsTaskStatus.fragmentLayout, hlsTaskStatus.fragmentStates)
    : undefined;
  const hasRetryTarget = React.useSyncExternalStore(subscribeHlsLiveOutputs, () =>
    Boolean(tabId && hlsTaskStatus.requestId && getHlsOutput(tabId, hlsTaskStatus.requestId)));
  const sameTracks = !hlsTaskStatus.fragmentLayout?.length || (
    hlsTaskStatus.fragmentLayout.length === fragmentList.tracks.length
    && hlsTaskStatus.fragmentLayout.every(entry => fragmentList.tracks.some(track => track.kind === entry.kind && track.sourceId === entry.sourceId))
  );
  const canRetryFailedFragments = !isLive && !savingHls && sameTracks && hasRetryTarget
    && hlsTaskStatus.state === 'error' && hlsTaskStatus.mode === 'local-plan'
    && hlsTaskStatus.canRetry !== false && Boolean(hlsTaskStatus.failedFragments?.length);
  function retryFragment(kind: HlsFragmentListTrack['kind'], index: number) {
    if (!canRetryFailedFragments || !Number.isSafeInteger(index) || index < 0) return;
    const track = kind === 'audio' ? fragmentProgress?.audio : fragmentProgress;
    if (track?.states[index - track.firstIndex] !== '3') return;
    const audioOffset = kind === 'audio' ? hlsTaskStatus.fragmentLayout?.find(entry => entry.kind === 'primary')?.count : 0;
    if (audioOffset !== undefined) void handleRetryFailedHls(index + 1 + audioOffset);
  }

  const savedDestination = playlistKey && displayedStatus.state !== 'idle' ? destinationHistory?.get(playlistKey) : undefined;
  const destinationRequestId = displayedStatus.requestId ?? displayedStatus.finishedLiveRequestId;
  return {
    hlsTaskDestination: savedDestination && savedDestination.requestId === destinationRequestId ? savedDestination.destination : undefined,
    isLive,
    configurationLocked: hlsLiveRecordingState !== 'idle' || savingHls
      || displayedStatus.state === 'running' || Boolean(displayedStatus.canRetryLiveExport),
    durationSeconds: isMaster ? inspection?.durationSeconds ?? 0 : hlsRequest?.plan.durationSeconds ?? 0,
    checkingSelection: canInspectSelection && isLive === undefined,
    fragmentList,
    fragmentProgress,
    canRetryFailedFragments,
    canSelectVariant: hlsCanSelectVariant,
    canTuneLocalDownloader: hlsCanTuneLocalDownloader,
    canVerifyHlsKey,
    hlsAudioRenditionOptions,
    hlsKeyVerificationResult,
    hlsLiveRecordingState,
    hlsManualKeyDraft,
    hlsManualKeyInputMode,
    hlsManualKeyInvalid,
    hlsRangeEnd: normalizedHlsRangeEnd,
    hlsRangeStart: normalizedHlsRangeStart,
    hlsRequest,
    hlsSegmentQueryDraft,
    hlsSelectedVariant: hlsEffectiveVariant,
    hlsSelectedVariantLabel,
    hlsSelectedAudioRendition,
    hlsSelectedSubtitleRendition,
    hlsSubtitleRenditionOptions,
    hlsTaskStatus: displayedStatus,
    hlsThreadCount: normalizedHlsThreadCount,
    hlsUsingFragmentRange,
    hlsVariantOptions,
    normalizedHlsManualKey,
    savingHls: savingHls || hlsLiveRecordingState === 'starting' || hlsLiveRecordingState === 'stopping',
    selectedHlsAudioRenditionUrl,
    selectedHlsSubtitleRenditionUrl,
    selectedHlsVariantUrl,
    verifyingHlsKey,
    handlers: {
      onRefreshFragmentList: () => setInspectionAttempt(attempt => attempt + 1),
      onStartLiveRecording: (track?: 'video' | 'audio') => void handleStartLiveRecording(track),
      onStopLiveRecording: () => void handleStopLiveRecording(),
      onDiscardLiveRecording: () => void handleDiscardLiveRecording(),
      onDownloadSelectedSubtitle: () => void handleDownloadSelectedSubtitle(),
      onRetryFragment: retryFragment,
      onRetryAllFailed: () => { if (canRetryFailedFragments) void handleRetryFailedHls(); },
      onRetryFailed: () => void (
        hlsTaskStatus.state === 'error'
          ? handleRetryFailedHls()
          : handleSaveHls()
      ),
      onSaveHls: () => void handleSaveHls(),
      onSetSelectedHlsAudioRenditionUrl: setSelectedHlsAudioRenditionUrl,
      onSetSelectedHlsSubtitleRenditionUrl: setSelectedHlsSubtitleRenditionUrl,
      onSetHlsManualKeyDraft: setHlsManualKeyDraft,
      onSetHlsSegmentQueryDraft: setHlsSegmentQueryDraft,
      onSetHlsRangeEnd: (value: number) => setHlsRangeEndDraft(Number(value || 1)),
      onSetHlsRangeStart: (value: number) => setHlsRangeStartDraft(Number(value || 1)),
      onSetHlsThreadCount: (value: number) => setHlsThreadCountDraft(Number(value || 1)),
      onSetSelectedHlsVariantUrl: setSelectedHlsVariantUrl,
      onVerifyHlsKey: () => void handleVerifyHlsKey(),
    },
  };
}
