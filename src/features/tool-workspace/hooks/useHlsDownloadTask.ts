import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';

import { pickDefaultHlsVariant, selectHlsAudioRendition } from '../../../../electron/service/embedded-browser/processing/hls-media-selection';
import {
  applyCatCatchHlsSegmentQueryToPlan as applyEmbeddedBrowserHlsSegmentQuery,
  extractCatCatchHlsSegmentQueryDefault as extractEmbeddedBrowserHlsSegmentQueryDefault,
} from '../../../../electron/service/embedded-browser/cat-catch-port/hls/segment-query';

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
  retryEmbeddedBrowserHlsPlanFailed,
  subscribeEmbeddedBrowserHlsTask,
  type EmbeddedBrowserHlsTaskProjection,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource.api';
import { withResourceRefererHeader } from '@/features/embedded-browser/resources/services/embedded-browser-resource-request';
import {
  normalizeHlsKeyCandidateValue,
  type EmbeddedBrowserHlsKeyVerificationResult,
} from '@/features/embedded-browser/resources/model/embedded-browser-hls-key-verifier';
import { findHlsLiveOutput, getHlsOutput, rememberHlsOutput, setHlsLiveOutputPhase, subscribeHlsLiveOutputs, subscribeHlsLiveResults, takeHlsOutput } from './hls-retry-output';
import { selectNewestMatchingHlsTaskProjection } from './hls-task-projection';

import { filterHlsRenditionsForVariant } from '../hls-rendition-groups';
import type { ToolWorkspaceMediaHlsRequest } from '../types';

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
  canRetryLiveExport?: boolean;
  bytesReceived?: number;
  bytesTotal?: number;
  completedFragments: number;
  durationSeconds?: number;
  error?: string;
  etaSeconds?: number;
  ffmpegSpeedText?: string;
  failedFragments?: number[];
  lastOutputPath?: string;
  logs: HlsTaskLogEntry[];
  mode?: 'direct-manifest' | 'local-plan';
  processedSeconds?: number;
  requestId?: string;
  speedBps?: number;
  stage?: HlsTaskStage;
  state: 'idle' | 'running' | 'success' | 'error';
  totalFragments: number;
};

export type HlsLiveRecordingState = 'idle' | 'starting' | 'recording' | 'stopping';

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
  createOutputTargetSnapshot?: () => Promise<{
    cleanupOutputDirectory: () => Promise<void>;
    outputDirectoryPath?: string;
    persistOutput: (outputPath: string) => Promise<void>;
  }>;
  hlsRequest: ToolWorkspaceMediaHlsRequest | null;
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
}, index: number) {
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
  const title = parts.length ? parts.join(' · ') : `变体 ${index + 1}`;
  return `${title} · ${deriveHlsOutputFileName(variant.url)}`;
}

function formatHlsRenditionOptionLabel(rendition: {
  autoselect?: boolean;
  default?: boolean;
  forced?: boolean;
  groupId?: string;
  language?: string;
  name?: string;
  url?: string;
}, index: number) {
  const parts: string[] = [];
  if (rendition.name) {
    parts.push(rendition.name);
  }
  if (rendition.language) {
    parts.push(rendition.language);
  }
  if (rendition.groupId) {
    parts.push(`group:${rendition.groupId}`);
  }
  if (rendition.default) {
    parts.push('default');
  }
  if (rendition.autoselect) {
    parts.push('autoselect');
  }
  if (rendition.forced) {
    parts.push('forced');
  }
  return parts.join(' · ') || `轨道 ${index + 1}`;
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

function getHlsTaskProgressPercent(status: HlsTaskStatus) {
  if (status.state === 'success' || status.stage === 'completed') {
    return 100;
  }
  if (status.stage === 'preparing') {
    return 6;
  }
  if (status.stage === 'downloading-fragments') {
    if (status.totalFragments > 0) {
      return Math.max(8, Math.min(82, Math.round((status.completedFragments / status.totalFragments) * 82)));
    }
    return 24;
  }
  if (status.stage === 'rewriting-playlist') {
    return 88;
  }
  if (status.stage === 'ffmpeg') {
    if (status.durationSeconds && status.processedSeconds && status.durationSeconds > 0) {
      const ratio = Math.max(0, Math.min(1, status.processedSeconds / status.durationSeconds));
      return Math.max(90, Math.min(99, Math.round(90 + ratio * 9)));
    }
    return 95;
  }
  if (status.state === 'error') {
    if (status.totalFragments > 0) {
      return Math.max(6, Math.min(95, Math.round((status.completedFragments / status.totalFragments) * 82)));
    }
    return 0;
  }
  return 0;
}

function describeHlsTaskProgress(status: HlsTaskStatus) {
  if (status.state === 'idle') {
    return '等待你发起 HLS 处理任务。';
  }
  if (status.stage === 'downloading-fragments' && status.totalFragments > 0) {
    return `正在拉取分片，已完成 ${Math.min(status.completedFragments, status.totalFragments)} / ${status.totalFragments}。`;
  }
  if (status.stage === 'rewriting-playlist') {
    return '本地分片已经齐了，正在整理成本地播放列表。';
  }
  if (status.stage === 'ffmpeg') {
    if (status.durationSeconds && status.processedSeconds) {
      return `分片准备完成，ffmpeg 正在合成，已处理 ${Math.min(status.processedSeconds, status.durationSeconds).toFixed(1)} / ${status.durationSeconds.toFixed(1)} 秒。`;
    }
    return '分片准备完成，正在交给 ffmpeg 合成最终文件。';
  }
  if (status.state === 'success') {
    return '本次 HLS 任务已经完成，可以直接看产物路径或继续导入。';
  }
  if (status.state === 'error') {
    return '任务中途失败了，可以先看最近日志和错误说明，再决定是否重试。';
  }
  return '任务正在准备阶段。';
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
      error: '结束分片不能早于起始分片',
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
      error: '当前分片范围内没有可下载的片段',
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

export function useHlsDownloadTask(input: UseHlsDownloadTaskInput) {
  const { t } = useI18n();
  const { toast: Toast } = useBrowserWindowFeedback();
  const {
    createOutputTargetSnapshot,
    hlsRequest,
    onCleanupOutputDirectory,
    onPersistOutput,
    outputDirectoryPath,
    resolveOutputDirectoryPath,
  } = input;
  const [savingHls, setSavingHls] = React.useState(false);
  const [verifyingHlsKey, setVerifyingHlsKey] = React.useState(false);
  const [hlsManualKeyDraft, setHlsManualKeyDraft] = React.useState('');
  const [hlsSegmentQueryDraft, setHlsSegmentQueryDraft] = React.useState('');
  const [hlsSegmentQueryEnabled, setHlsSegmentQueryEnabled] = React.useState(false);
  const [selectedHlsVariantUrl, setSelectedHlsVariantUrl] = React.useState('');
  const [selectedHlsAudioRenditionUrl, setSelectedHlsAudioRenditionUrl] = React.useState('');
  const [selectedHlsSubtitleRenditionUrl, setSelectedHlsSubtitleRenditionUrl] = React.useState('');
  const [hlsThreadCountDraft, setHlsThreadCountDraft] = React.useState(6);
  const [hlsRangeStartDraft, setHlsRangeStartDraft] = React.useState(1);
  const [hlsRangeEndDraft, setHlsRangeEndDraft] = React.useState(1);
  const [hlsKeyVerificationResult, setHlsKeyVerificationResult] = React.useState<EmbeddedBrowserHlsKeyVerificationResult | null>(null);
  const tabId = hlsRequest?.resource.tabId;
  const resourceId = hlsRequest?.resource.id;
  const live = React.useSyncExternalStore(subscribeHlsLiveOutputs, () => findHlsLiveOutput(tabId, resourceId));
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
  const hlsSegmentQuery = hlsSegmentQueryEnabled ? hlsSegmentQueryDraft : null;
  const hlsAes128KeyCount = React.useMemo(() => (
    hlsRequest?.plan.keys.filter((key) => String(key.method || '').toUpperCase() === 'AES-128').length || 0
  ), [hlsRequest]);
  const hlsNonAesKeyCount = React.useMemo(() => (
    hlsRequest?.plan.keys.filter((key) => String(key.method || '').toUpperCase() !== 'AES-128').length || 0
  ), [hlsRequest]);
  const hlsVariantOptions = React.useMemo<HlsVariantOption[]>(() => {
    if (!hlsRequest?.plan.variants.length) {
      return [];
    }
    return hlsRequest.plan.variants.map((variant, index) => ({
      label: formatHlsVariantLabel(variant, index),
      value: variant.url,
    }));
  }, [hlsRequest]);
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
  const [checkedSelection, setCheckedSelection] = React.useState<{
    request: ToolWorkspaceMediaHlsRequest; variantUrl?: string; audioUrl: string; isLive: boolean | null;
  } | null>(null);
  const variantUrl = hlsEffectiveVariant?.url;
  const isMaster = Boolean(hlsRequest?.plan.isMaster);
  const hasCheckedSelection = checkedSelection?.request === hlsRequest && checkedSelection?.variantUrl === variantUrl
    && checkedSelection?.audioUrl === selectedHlsAudioRenditionUrl;
  const isLive = live ? true : isMaster ? (hasCheckedSelection ? checkedSelection?.isLive : undefined) : hlsRequest?.plan.isLive;
  React.useEffect(() => {
    if (!hlsRequest || !isMaster || !variantUrl || !/^https?:\/\//i.test(hlsRequest.resource.url)) return;
    let disposed = false;
    void inspectEmbeddedBrowserHlsSelection(hlsRequest.resource.tabId, {
      resourceId: hlsRequest.resource.id, variantUrl, audioRenditionUrl: selectedHlsAudioRenditionUrl || undefined,
    }).then(result => {
      if (!disposed) setCheckedSelection({ request: hlsRequest, variantUrl, audioUrl: selectedHlsAudioRenditionUrl, isLive: result.isLive ?? null });
    }).catch(() => {
      if (!disposed) setCheckedSelection({ request: hlsRequest, variantUrl, audioUrl: selectedHlsAudioRenditionUrl, isLive: null });
    });
    return () => { disposed = true; };
  }, [hlsRequest, isMaster, selectedHlsAudioRenditionUrl, variantUrl]);
  const hlsAudioRenditionOptions = React.useMemo<HlsRenditionOption[]>(() => (
    filterHlsRenditionsForVariant(hlsAudioRenditions, hlsEffectiveVariant, 'AUDIO')
      .filter((rendition) => Boolean(rendition.url))
      .map((rendition, index) => ({
        groupId: rendition.groupId,
        label: formatHlsRenditionOptionLabel(rendition, index),
        value: String(rendition.url || ''),
      }))
  ), [hlsAudioRenditions, hlsEffectiveVariant]);
  const hlsSubtitleRenditionOptions = React.useMemo<HlsRenditionOption[]>(() => (
    filterHlsRenditionsForVariant(hlsSubtitleRenditions, hlsEffectiveVariant, 'SUBTITLES')
      .filter((rendition) => Boolean(rendition.url))
      .map((rendition, index) => ({
        groupId: rendition.groupId,
        label: formatHlsRenditionOptionLabel(rendition, index),
        value: String(rendition.url || ''),
      }))
  ), [hlsEffectiveVariant, hlsSubtitleRenditions]);
  const hlsSelectedAudioRendition = React.useMemo(() => hlsEffectiveVariant
    ? selectHlsAudioRendition(hlsEffectiveVariant, hlsAudioRenditions, selectedHlsAudioRenditionUrl) || null
    : null, [hlsAudioRenditions, hlsEffectiveVariant, selectedHlsAudioRenditionUrl]);
  const hlsSelectedSubtitleRendition = React.useMemo(() => (
    hlsSubtitleRenditions.find((rendition) => rendition.url === selectedHlsSubtitleRenditionUrl) || null
  ), [hlsSubtitleRenditions, selectedHlsSubtitleRenditionUrl]);
  const hlsTaskManifestUrls = React.useMemo(() => Array.from(new Set([
    hlsRequest?.plan.manifestUrl,
    ...(hlsRequest?.plan.variants || []).map(variant => variant.url),
    ...(hlsRequest?.plan.renditions || []).map(rendition => rendition.url),
  ].map(value => String(value || '').trim()).filter(Boolean))), [hlsRequest]);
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
  const hlsTaskProgressPercent = React.useMemo(() => (
    getHlsTaskProgressPercent(hlsTaskStatus)
  ), [hlsTaskStatus]);
  const hlsTaskProgressSummary = React.useMemo(() => (
    describeHlsTaskProgress(hlsTaskStatus)
  ), [hlsTaskStatus]);

  React.useEffect(() => {
    setHlsManualKeyDraft('');
    setHlsSegmentQueryDraft(extractEmbeddedBrowserHlsSegmentQueryDefault(hlsRequest?.plan.manifestUrl || '') || '');
    setHlsSegmentQueryEnabled(false);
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
      ...previous, state: result.state, requestId: undefined, error: result.error,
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
      return selectNewestMatchingHlsTaskProjection(items.filter(item =>
        !item.requestId?.startsWith('hls-live-') || item.requestId === recording?.requestId), {
        afterRevision: activeHlsTaskRevisionRef.current,
        manifestUrls: hlsTaskManifestUrls,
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
          bytesReceived: payload.bytesReceived ?? (payload.status === 'running' ? previous.bytesReceived : undefined),
          bytesTotal: payload.bytesTotal ?? (payload.status === 'running' ? previous.bytesTotal : undefined),
          completedFragments: payload.completedFragments ?? previous.completedFragments,
          durationSeconds: payload.durationSeconds ?? previous.durationSeconds,
          error: payload.status === 'error' ? payload.error : undefined,
          etaSeconds: payload.etaSeconds ?? (payload.status === 'running' ? previous.etaSeconds : undefined),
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
  }, [hlsRequest, hlsTaskManifestUrls, isLive]);

  const handleSaveHls = React.useCallback(async () => {
    if (!hlsRequest) {
      Toast.warning('先从资源面板解析 HLS，再送到工具页');
      return;
    }
    if (isLive) {
      Toast.warning('直播流先用“开始录制 / 停止录制”，再导出最终文件');
      return;
    }
    if (hlsManualKeyInvalid) {
      Toast.warning('自定义 key 需要是 16 字节 AES-128，支持 hex 或 base64');
      return;
    }
    if (selectedHlsAudioRenditionUrl && (normalizedHlsManualKey || hlsUsingCustomThreadCount || hlsUsingFragmentRange)) {
      Toast.warning(t('capture.hls.dualAdvanced'));
      return;
    }
    let effectivePlan = applyEmbeddedBrowserHlsSegmentQuery(hlsRequest.plan, hlsSegmentQuery);
    if (hlsCanTuneLocalDownloader && (hlsUsingCustomThreadCount || hlsUsingFragmentRange)) {
      const slicedPlanResult = createHlsPlanSlice(effectivePlan, {
        endFragment: normalizedHlsRangeEnd,
        startFragment: normalizedHlsRangeStart,
        threadCount: normalizedHlsThreadCount,
      });
      if (!slicedPlanResult.ok) {
        Toast.warning(slicedPlanResult.error);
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
    const requestId = `hls-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
            text: '已创建 HLS 处理任务',
          }),
          createHlsTaskLogEntry({
            mode: taskMode,
            stage: 'preparing',
            text: selectedHlsVariantUrl ? `已选择变体：${hlsSelectedVariantLabel || selectedHlsVariantUrl}` : '当前使用自动变体策略',
          }),
          ...(selectedHlsAudioRenditionUrl ? [createHlsTaskLogEntry({
            mode: taskMode,
            stage: 'preparing',
            text: `已选择独立音轨：${hlsSelectedAudioRendition?.name || hlsSelectedAudioRendition?.language || selectedHlsAudioRenditionUrl}`,
          })] : []),
          ...(hlsSegmentQueryEnabled || hlsUsingCustomThreadCount || hlsUsingFragmentRange ? [createHlsTaskLogEntry({
            mode: 'local-plan',
            stage: 'preparing',
            text: hlsSegmentQueryEnabled
              ? '已启用分片参数替换'
              : `使用下载控制：线程 ${normalizedHlsThreadCount}，分片 #${normalizedHlsRangeStart}-#${normalizedHlsRangeEnd}`,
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
            segmentQuery: hlsSegmentQuery ?? undefined,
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
            text: '任务已取消',
          })),
          state: 'idle',
        }));
        return;
      }
      if (!result?.outputPath) {
        throw new Error(result?.error || 'HLS 下载已完成，但未返回输出路径');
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
        error: error?.message || 'HLS 下载失败',
        failedFragments,
        etaSeconds: undefined,
        ffmpegSpeedText: undefined,
        logs: appendHlsTaskLogs(previous.logs, createHlsTaskLogEntry({
          level: 'error',
          mode: previous.mode,
          stage: 'error',
          text: error?.message || 'HLS 下载失败',
        })),
        processedSeconds: undefined,
        stage: 'error',
        state: 'error',
        speedBps: undefined,
      }));
      Toast.error(error?.message || 'HLS 下载失败');
    } finally {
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
    hlsSegmentQueryEnabled,
    hlsSelectedAudioRendition,
    hlsSelectedVariantLabel,
    hlsUsingCustomThreadCount,
    hlsUsingFragmentRange,
    normalizedHlsManualKey,
    normalizedHlsRangeEnd,
    normalizedHlsRangeStart,
    normalizedHlsThreadCount,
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
      Toast.warning('先选择一条字幕轨');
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
        throw new Error('字幕下载已完成，但未返回输出路径');
      }
      Toast.success('字幕轨已保存到本地');
    } catch (error: any) {
      Toast.error(error?.message || '字幕轨下载失败');
    }
  }, [Toast, hlsRequest, outputDirectoryPath, selectedHlsSubtitleRenditionUrl]);

  const handleRetryFailedHls = React.useCallback(async () => {
    if (!hlsRequest) {
      Toast.warning('先从资源面板解析 HLS，再送到工具页');
      return;
    }
    if (hlsTaskStatus.mode !== 'local-plan' || hlsTaskStatus.state !== 'error' || !hlsTaskStatus.requestId) {
      void handleSaveHls();
      return;
    }
    if (!hlsTaskStatus.failedFragments?.length) {
      void handleSaveHls();
      return;
    }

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
      activeHlsTaskManifestUrlRef.current = hlsRequest.plan.manifestUrl;
      setHlsTaskStatus((previous) => ({
        ...previous,
        error: undefined,
        ffmpegSpeedText: undefined,
        logs: appendHlsTaskLogs(previous.logs, createHlsTaskLogEntry({
          level: 'info',
          mode: 'local-plan',
          stage: 'downloading-fragments',
          text: `开始重试 ${previous.failedFragments?.length || 0} 个失败分片`,
        })),
        processedSeconds: undefined,
        stage: 'downloading-fragments',
        state: 'running',
      }));

      const result = await retryEmbeddedBrowserHlsPlanFailed(hlsRequest.resource.tabId, {
        requestId: hlsTaskStatus.requestId,
      });
      if (result?.cancelled || (!result?.outputPath && !result?.failedFragments?.length)) {
        await takeHlsOutput(tabId, requestId)?.cleanupOutputDirectory();
      }
      if (result?.cancelled) {
        setHlsTaskStatus(previous => ({ ...previous, state: 'idle', failedFragments: undefined }));
        return;
      }
      if (!result?.outputPath) {
        throw new Error(result?.error || 'HLS 重试已完成，但未返回输出路径');
      }
      takeHlsOutput(tabId, requestId);
      await outputTarget.persistOutput(result.outputPath);
    } catch (error: any) {
      setHlsTaskStatus((previous) => ({
        ...previous,
        bytesReceived: undefined,
        bytesTotal: undefined,
        error: error?.message || 'HLS 重试失败',
        etaSeconds: undefined,
        ffmpegSpeedText: undefined,
        logs: appendHlsTaskLogs(previous.logs, createHlsTaskLogEntry({
          level: 'error',
          mode: previous.mode,
          stage: 'error',
          text: error?.message || 'HLS 重试失败',
        })),
        processedSeconds: undefined,
        stage: 'error',
        state: 'error',
        speedBps: undefined,
      }));
      Toast.error(error?.message || 'HLS 重试失败');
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
    activeHlsTaskRequestIdRef.current = requestId;
    activeHlsTaskManifestUrlRef.current = manifestUrl;
    activeHlsTaskRevisionRef.current = 0;
    setHlsTaskStatus({
      completedFragments: 0, totalFragments: 0, requestId, mode: 'local-plan', stage: 'preparing', state: 'running',
      logs: [createHlsTaskLogEntry({ mode: 'local-plan', stage: 'preparing', text: t('capture.hls.recordingCreated') })],
    });
    const target = Promise.resolve().then(async () => {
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
        segmentQuery: hlsSegmentQueryEnabled ? hlsSegmentQueryDraft : undefined,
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
    }
  }, [Toast, t, createOutputTargetSnapshot, hlsCanTuneLocalDownloader, hlsManualKeyInvalid, hlsRequest, hlsSegmentQueryDraft,
    hlsSegmentQueryEnabled, hlsSelectedAudioRendition, isLive, normalizedHlsManualKey, normalizedHlsThreadCount,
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
      Toast.warning('先从资源面板解析 HLS，再送到工具页');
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
      if (result.mediaAlreadyReadable) {
        Toast.success('片段本身可读，不需要 key');
        return;
      }
      if (result.ok && result.candidate) {
        Toast.success(`已验证到可用 key：${result.candidate.label}`);
        return;
      }
      Toast.warning(result.error || 'key 验证未命中');
    } catch (error: any) {
      const fallbackResult = {
        error: error?.message || 'key 验证失败',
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
  }, [Toast, hlsRequest, normalizedHlsManualKey]);

  return {
    isLive,
    canSelectVariant: hlsCanSelectVariant,
    canTuneLocalDownloader: hlsCanTuneLocalDownloader,
    hlsAes128KeyCount,
    hlsAudioRenditions,
    hlsAudioRenditionOptions,
    hlsKeyVerificationResult,
    hlsLiveRecordingState,
    hlsManualKeyDraft,
    hlsManualKeyInputMode,
    hlsManualKeyInvalid,
    hlsNonAesKeyCount,
    hlsRangeEnd: normalizedHlsRangeEnd,
    hlsRangeStart: normalizedHlsRangeStart,
    hlsRequest,
    hlsSegmentQueryDraft,
    hlsSegmentQueryEnabled,
    hlsSelectedVariant: hlsEffectiveVariant,
    hlsSelectedVariantLabel,
    hlsSelectedAudioRendition,
    hlsSelectedSubtitleRendition,
    hlsSubtitleRenditions,
    hlsSubtitleRenditionOptions,
    hlsTaskProgressPercent,
    hlsTaskProgressSummary,
    hlsTaskStatus: live ? {
      ...hlsTaskStatus, requestId: live.requestId, canRetryLiveExport: live.phase === 'export-error',
      state: live.phase === 'export-error' ? 'error' as const : 'running' as const,
      error: live.error,
    } : hlsTaskStatus,
    hlsThreadCount: normalizedHlsThreadCount,
    hlsUsingCustomThreadCount,
    hlsUsingFragmentRange,
    hlsVariantOptions,
    normalizedHlsManualKey,
    savingHls: savingHls || hlsLiveRecordingState === 'starting' || hlsLiveRecordingState === 'stopping',
    selectedHlsAudioRenditionUrl,
    selectedHlsSubtitleRenditionUrl,
    selectedHlsVariantUrl,
    verifyingHlsKey,
    handlers: {
      onStartLiveRecording: (track?: 'video' | 'audio') => void handleStartLiveRecording(track),
      onStopLiveRecording: () => void handleStopLiveRecording(),
      onDiscardLiveRecording: () => void handleDiscardLiveRecording(),
      onDownloadSelectedSubtitle: () => void handleDownloadSelectedSubtitle(),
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
      onSetHlsSegmentQueryEnabled: setHlsSegmentQueryEnabled,
      onSetHlsRangeEnd: (value: number) => setHlsRangeEndDraft(Number(value || 1)),
      onSetHlsRangeStart: (value: number) => setHlsRangeStartDraft(Number(value || 1)),
      onSetHlsThreadCount: (value: number) => setHlsThreadCountDraft(Number(value || 1)),
      onSetSelectedHlsVariantUrl: setSelectedHlsVariantUrl,
      onVerifyHlsKey: () => void handleVerifyHlsKey(),
    },
  };
}
