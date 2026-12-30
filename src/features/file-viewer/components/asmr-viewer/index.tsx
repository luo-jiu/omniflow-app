import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Modal, Spin, Toast } from '@douyinfe/semi-ui';
import {
  fetchNodeDetailById,
  getChildrenByNodeId,
  getFileLink,
} from '@/features/file-explorer/services/file.api';
import { getDirectoryBuiltInIcon, getFileNodeIcon, getFileNodeIconByParentBuiltInType, isImageExtension } from '@/features/file-explorer/utils/file-node-icon';
import { mapAudioArchiveChildrenForDisplay, normalizeArchiveMode } from '@/features/file-explorer/hooks/use-repository-tree/tree-utils';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import { AsmrCoverPickerList, AsmrViewerWrapper } from './style';
import { useFileViewer } from '@/hooks/useFileViewer';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { parseAsmrRouteInfo, resolveAsmrOwnerKey } from '@/features/file-viewer/utils/asmr-owner-key';
import type { PreviewFileType } from '@/utils/preview-file-type';
import type { AudioTrackPresentation } from '@/features/file-viewer/services/global-audio-player';
import { useGlobalAudioPlayback } from '@/features/file-viewer/hooks/useGlobalAudioPlayback';
import { isGlobalAudioOwnedBy } from '@/features/file-viewer/services/global-audio-owner';
import { globalAudioRetentionReason } from '@/features/file-viewer/services/global-audio-retention';
import {
  ASMR_VIEWER_SESSION_ESTIMATED_BYTES,
  ASMR_VIEWER_SESSION_SCHEMA_VERSION,
  parseAsmrViewerSessionSnapshot,
  type AsmrNodeItem,
  type AsmrPathItem,
  type AsmrViewerSessionSnapshot,
} from './asmr-viewer-session';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import { MediaVolumeControl } from '@/features/file-viewer/components/media-volume-control';
import { MediaPlaybackControls } from '@/features/file-viewer/components/media-playback-controls';
import { useAudioSpectrumColors } from '@/features/file-viewer/components/audio-spectrum-visualizer/use-audio-spectrum-colors';
import { AudioDockMeteor, type AudioDockMeteorEvent } from '@/features/audio-viewer/components/unified-audio-viewer/AudioDockMeteor';
import { AudioDockProgress } from '@/features/audio-viewer/components/unified-audio-viewer/audio-dock-progress';
import OutlineIcon from '@/components/ui/outline-icon';
import { ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { API_CONFIG } from '@/config/api';
import { matchesLibraryMutationScope, notifyLibraryNodesMutated, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { readAsmrFields, saveAsmrMetadata, type AsmrMetadataDraft, type AsmrMetadataSaveResult } from './asmr-metadata-editor';
import AsmrPlaybackMarker from './AsmrPlaybackMarker';
import { useAsmrFileMenu } from './use-asmr-file-menu';
import { useI18n } from '@/shared/i18n/react';
import {
  ActivityMarkButton, consumeActivityJump, formatActivity, formatMediaProgress, useActivityJump, useActivitySummaries,
} from '@/features/personal-activity';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import { mediaAnchor, type MediaActivitySource } from '../../services/media-activity';
import { loadMediaResume, type MediaPosition } from '../../services/media-resume';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { describeAsmrMetadataSave } from './asmr-metadata-feedback';

type ListPosition = Pick<AsmrViewerSessionSnapshot,
  'listAnchorItemId' | 'listAnchorOffsetRatio' | 'listScrollRatio' | 'listScrollTop'>;

const initialListPosition: ListPosition = {
  listAnchorItemId: null, listAnchorOffsetRatio: 0, listScrollRatio: null, listScrollTop: 0,
};

interface AsmrViewerProps {
  accountScope: string | null;
  contentRevision: string | null;
  folderNodeId: number | null;
  fileUrl: string;
  fileName?: string | null;
  libraryId: number | null;
  active?: boolean;
  reloadToken?: number;
  tabId: string;
}

const NAME_COLLATOR = new Intl.Collator('zh-Hans-CN', {
  numeric: true,
  sensitivity: 'base',
});

function normalizeExt(ext?: string): string {
  return String(ext || '').trim().toLowerCase().replace(/^\./, '');
}

function isDirectoryNode(item: AsmrNodeItem): boolean {
  return String(item.type) === 'dir' || Number(item.type) === 0;
}

function sortNodes(items: AsmrNodeItem[]): AsmrNodeItem[] {
  return [...items].sort((a, b) => {
    const aDir = isDirectoryNode(a);
    const bDir = isDirectoryNode(b);
    if (aDir !== bDir) {
      return aDir ? -1 : 1;
    }
    return NAME_COLLATOR.compare(String(a.name || ''), String(b.name || ''));
  });
}

function resolveDisplayName(item: AsmrNodeItem): string {
  if (isDirectoryNode(item)) {
    return item.name;
  }
  return buildFileFullName(item.name, item.ext);
}

function formatFileSize(size?: number): string {
  const bytes = Number(size || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function resolveRowType(item: AsmrNodeItem): string {
  const ext = normalizeExt(item.ext);
  if (ext) return ext.toUpperCase();
  return item.mimeType || '文件';
}

function resolveFileType(item: AsmrNodeItem): PreviewFileType {
  return resolveNodeFileIdentity({
    mimeType: item.mimeType,
    ext: item.ext,
    name: item.name,
    parentBuiltInType: 'AUDIO',
    parentArchiveMode: 1,
  }).previewKind;
}

function isAudioTrack(item: AsmrNodeItem): boolean {
  return !isDirectoryNode(item) && resolveFileType(item) === 'audio';
}

// Resumption can target a nested track while the user is browsing another
// directory. Rebuild that track's queue without changing their list or scroll.
async function resolveTrackQueue(libraryId: number, rootId: number, itemId: number) {
  const file = await fetchNodeDetailById(itemId);
  if (file.id !== itemId || file.libraryId !== libraryId || !isAudioTrack(file)) return;
  const visited = new Set<number>();
  let id = file.parentId;
  while (id !== rootId) {
    if (!id || visited.has(id) || visited.size >= 128) return;
    visited.add(id);
    const folder = await fetchNodeDetailById(id);
    if (folder.id !== id || folder.libraryId !== libraryId || !isDirectoryNode(folder)) return;
    id = folder.parentId;
  }
  const items = await getChildrenByNodeId(file.parentId, libraryId);
  return { queue: sortNodes(items as AsmrNodeItem[]).filter(isAudioTrack), parentId: file.parentId };
}

function isImageFile(item: AsmrNodeItem): boolean {
  if (isDirectoryNode(item)) return false;
  if (item.mimeType?.startsWith('image/')) return true;
  return isImageExtension(item.ext);
}

function normalizeViewerTitle(fileName: string | null | undefined, fallback: string): string {
  const raw = String(fileName || '').trim();
  if (!raw) return fallback;
  if (raw.toUpperCase().startsWith('ASMR ·')) {
    const parts = raw.split('·');
    if (parts.length >= 2) {
      const right = parts.slice(1).join('·').trim();
      if (right) return right;
    }
  }
  return raw;
}

function sanitizeMetaText(input: string): string {
  return String(input || '').trim();
}

function formatDuration(time: number): string {
  if (!Number.isFinite(time)) return '00:00';
  const minutes = Math.floor(Math.max(time, 0) / 60);
  const seconds = Math.floor(Math.max(time, 0) % 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

const AsmrViewer: React.FC<AsmrViewerProps> = ({
  accountScope,
  contentRevision,
  folderNodeId,
  fileUrl,
  fileName,
  libraryId: libraryIdProp,
  active = true,
  reloadToken = 0,
  tabId,
}) => {
  const { t, locale } = useI18n();
  const { setFileUrl } = useFileViewer();
  const routeInfo = useMemo(() => parseAsmrRouteInfo(fileUrl), [fileUrl]);
  const libraryId = useMemo(() => {
    if (libraryIdProp && Number.isFinite(libraryIdProp)) return libraryIdProp;
    return routeInfo?.libraryId ?? null;
  }, [libraryIdProp, routeInfo?.libraryId]);
  const rootNodeId = useMemo(() => {
    const fromProp = Number(folderNodeId);
    if (Number.isFinite(fromProp) && fromProp > 0) {
      return fromProp;
    }
    const fromRoute = Number(routeInfo?.nodeId);
    if (Number.isFinite(fromRoute) && fromRoute > 0) {
      return fromRoute;
    }
    return null;
  }, [folderNodeId, routeInfo?.nodeId]);
  const fallbackTitle = useMemo(() => normalizeViewerTitle(fileName, t('activity-media.collection')), [fileName, t]);
  const asmrOwnerKey = useMemo(() => resolveAsmrOwnerKey(fileUrl, rootNodeId), [fileUrl, rootNodeId]);

  const [pathStack, setPathStack] = useState<AsmrPathItem[]>([]);
  const [items, setItems] = useState<AsmrNodeItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [collectionName, setCollectionName] = useState<string>(fallbackTitle);
  const [rootIconContext, setRootIconContext] = useState<Pick<AsmrPathItem, 'builtInType' | 'archiveMode'> | null>(null);
  const [collectionSn, setCollectionSn] = useState<string>('');
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<'media.asmr.directoryInvalid' | 'media.asmr.directoryLoadFailed' | null>(null);
  const { containerRef: fileLabelContainerRef, badgesByNode } = useViewerFileLabelBadges(
    libraryId, active && !listLoading && !listError,
  );
  const { open: openFileMenu, openMediaDownload, close: closeFileMenu, fallback: fileMenu } = useAsmrFileMenu({
    enabled: active && !listLoading && !listError,
    libraryId,
    resourceScope: pathStack,
  });
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const [coverLoading, setCoverLoading] = useState(true);
  const [cover, setCover] = useState<{ nodeId: number; url: string } | null>(null);
  const coverUrl = cover?.url ?? null;
  const coverNodeId = cover?.nodeId ?? null;
  const [audioQueue, setAudioQueue] = useState<AsmrNodeItem[]>([]);
  const [currentAudioId, setCurrentAudioId] = useState<number | null>(null);
  const [currentAudioSrc, setCurrentAudioSrc] = useState<string | null>(null);
  const [seekingTime, setSeekingTime] = useState<number | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorName, setEditorName] = useState('');
  const [editorSn, setEditorSn] = useState('');
  const [editorCoverNodeId, setEditorCoverNodeId] = useState<number | null>(null);
  const [editorConflict, setEditorConflict] = useState<AsmrMetadataSaveResult>();
  const editorBaselineRef = useRef<AsmrMetadataDraft | null>(null);
  const editorRequestIdRef = useRef(0);
  const editorSavingRef = useRef(false);
  useEffect(() => {
    editorRequestIdRef.current += 1;
    editorBaselineRef.current = null;
    editorSavingRef.current = false;
    setEditorVisible(false);
    setEditorSaving(false);
    return () => { editorRequestIdRef.current += 1; };
  }, [accountScope, libraryId, rootNodeId]);
  const [coverPickerPathStack, setCoverPickerPathStack] = useState<AsmrPathItem[]>([]);
  const [coverPickerItems, setCoverPickerItems] = useState<AsmrNodeItem[]>([]);
  const [coverPickerLoading, setCoverPickerLoading] = useState(false);
  const {
    beginPlaybackRequest,
    cancelPlaybackRequest,
    ensureSource,
    updateTrackPresentation,
    getPlayerState,
    isOwnedSource,
    isPlaybackRequestCurrent,
    restorePosition,
    play,
    playerState,
    seekTo,
    setMuted,
    setVolume,
    togglePlay: toggleOwnedPlay,
  } = useGlobalAudioPlayback({ ownerType: 'asmr', ownerKey: asmrOwnerKey, tabId, libraryId });
  const retentionReason = globalAudioRetentionReason(playerState, tabId, libraryId);
  const spectrumColors = useAudioSpectrumColors(coverUrl);
  const [meteor, setMeteor] = useState<AudioDockMeteorEvent | null>(null);
  const meteorSerialRef = useRef(0);
  const progressVisualRef = useRef({ fromColor: spectrumColors.primary, ratio: 0 });
  const lastHandledEndedSerialRef = useRef(playerState.endedSerial);
  const pendingMeteorRef = useRef<Omit<AudioDockMeteorEvent, 'id' | 'src'> | null>(null);

  useEffect(() => {
    if (active) return;
    setEditorVisible(false);
    setMeteor(null);
  }, [active]);

  const listRequestIdRef = useRef(0);
  const coverRequestIdRef = useRef(0);
  const coverPickerRequestIdRef = useRef(0);
  const activePlaybackRequestIdRef = useRef<number | null>(null);
  const listViewportRef = useRef<HTMLDivElement | null>(null);
  const setListViewport = useCallback((element: HTMLDivElement | null) => {
    listViewportRef.current = element;
    fileLabelContainerRef(element);
  }, [fileLabelContainerRef]);
  const rowElementMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pathStackRef = useRef(pathStack);
  const itemsRef = useRef(items);
  const selectedIdRef = useRef(selectedId);
  const currentAudioIdRef = useRef(currentAudioId);
  const currentAudioParentNodeIdRef = useRef<number | null>(null);
  const activeRef = useRef(active);
  const isOwnedSourceRef = useRef(isOwnedSource);
  const playerSrcRef = useRef(playerState.src);
  const retentionReasonRef = useRef(retentionReason);
  const hasLoadedListRef = useRef(false);
  const pendingSessionRestoreRef = useRef<AsmrViewerSessionSnapshot | null>(null);
  const listScrollCaptureRafRef = useRef(0);
  const lastListPositionRef = useRef<{ path: AsmrPathItem[]; position: ListPosition }>();
  pathStackRef.current = pathStack;
  itemsRef.current = items;
  selectedIdRef.current = selectedId;
  currentAudioIdRef.current = currentAudioId;
  activeRef.current = active;
  isOwnedSourceRef.current = isOwnedSource;
  playerSrcRef.current = playerState.src;

  const captureSessionSnapshot = useCallback((): AsmrViewerSessionSnapshot | null => {
    if (pendingSessionRestoreRef.current) return pendingSessionRestoreRef.current;
    if (!hasLoadedListRef.current || pathStackRef.current.length === 0) return null;
    const path = pathStackRef.current;
    const viewport = listViewportRef.current;
    const rows = rowElementMapRef.current;
    const first = itemsRef.current[0];
    // Parked rows have zero geometry and unmount removes the refs. Only the
    // list position can be reused: playback and selection can still change.
    if (viewport?.clientHeight && first && rows.get(first.id)?.offsetHeight) {
      const scrollTop = Math.max(viewport.scrollTop, 0);
      const maxScrollable = viewport.scrollHeight - viewport.clientHeight;
      let listAnchorItemId: number | null = null;
      let listAnchorOffsetRatio = 0;
      for (const item of itemsRef.current) {
        const row = rows.get(item.id);
        if (!row?.offsetHeight || row.offsetTop > scrollTop) break;
        listAnchorItemId = item.id;
        listAnchorOffsetRatio = Math.min((scrollTop - row.offsetTop) / row.offsetHeight, 1);
      }
      lastListPositionRef.current = {
        path,
        position: {
          listAnchorItemId, listAnchorOffsetRatio, listScrollTop: scrollTop,
          listScrollRatio: maxScrollable > 0 ? scrollTop / maxScrollable : null,
        },
      };
    }
    const last = lastListPositionRef.current;
    return {
      ...(last?.path === path ? last.position : initialListPosition),
      currentAudioId: currentAudioIdRef.current,
      currentAudioParentNodeId: currentAudioIdRef.current == null
        ? null
        : currentAudioParentNodeIdRef.current,
      pathStack: path.map(({ id, name }) => ({ id, name })),
      selectedId: selectedIdRef.current,
    };
  }, []);

  const restoreSessionSnapshot = useCallback((payload: AsmrViewerSessionSnapshot) => {
    const snapshot = parseAsmrViewerSessionSnapshot(payload);
    if (!snapshot || snapshot.pathStack[0]?.id !== rootNodeId) return;
    pendingSessionRestoreRef.current = snapshot;
  }, [rootNodeId]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<AsmrViewerSessionSnapshot>>(() => ({
    capture: captureSessionSnapshot,
    restore: restoreSessionSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => ASMR_VIEWER_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => {
      const reasons: Array<'active' | 'playing' | 'busy'> = [];
      if (activeRef.current) reasons.push('active');
      const reason = globalAudioRetentionReason(
        getPlayerState(), tabId, libraryId, activePlaybackRequestIdRef.current !== null,
      );
      if (reason) reasons.push(reason);
      return reasons;
    },
  }), [captureSessionSnapshot, getPlayerState, libraryId, restoreSessionSnapshot, tabId]);

  const {
    capture: flushSessionSnapshot,
    notifyRetentionChanged,
    waitForInitialRestore,
  } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: rootNodeId,
    reloadToken,
    schemaVersion: ASMR_VIEWER_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'asmr',
  });

  useEffect(() => {
    if (retentionReasonRef.current === retentionReason) return;
    retentionReasonRef.current = retentionReason;
    notifyRetentionChanged();
  }, [notifyRetentionChanged, retentionReason]);

  const currentAudioQueueIndex = useMemo(
    () => audioQueue.findIndex(item => item.id === currentAudioId),
    [audioQueue, currentAudioId],
  );
  const title = sanitizeMetaText(collectionName) || fallbackTitle;
  const breadcrumbTitle = [title, ...pathStack.slice(1).map(item => item.name)].join(' / ');
  const currentDirectory = pathStack.length > 1 ? pathStack[pathStack.length - 1] : rootIconContext;
  const parentBuiltInType = String(currentDirectory?.builtInType || 'DEF').toUpperCase();
  const parentArchiveMode = parentBuiltInType === 'DEF' ? 0 : normalizeArchiveMode(currentDirectory?.archiveMode);
  const audioIdsWithSubtitles = useMemo(() => {
    if (parentBuiltInType !== 'AUDIO' || parentArchiveMode !== 1) return null;
    const nodes = items.map(item => ({ ...item, type: isDirectoryNode(item) ? 'dir' as const : 'file' as const }));
    const rows = mapAudioArchiveChildrenForDisplay(nodes, { builtInType: parentBuiltInType, archiveMode: parentArchiveMode });
    return new Set(rows.filter(row => row.options?.audioArchiveHasSubtitle).map(row => row.item.id));
  }, [items, parentArchiveMode, parentBuiltInType]);
  const summary = useActivitySummaries(libraryId, active && rootNodeId ? [rootNodeId] : []).get(rootNodeId ?? 0);
  const tracks = useMemo(() => items.filter(isAudioTrack), [items]);
  const trackActivity = useVisibleActivity(listViewportRef, libraryId, active && !!rootNodeId && !listLoading,
    tracks, rootNodeId ?? undefined);
  const jump = useActivityJump(libraryId, rootNodeId);
  const pendingJump = useRef<typeof jump>();
  const resumeId = summary?.itemId;
  const resumeIndex = audioQueue.findIndex(item => item.id === resumeId);
  const resumeTrack = audioQueue[resumeIndex] ?? tracks.find(item => item.id === resumeId);
  const resumeLabel = resumeTrack ? resolveDisplayName(resumeTrack) : summary?.anchor?.label;
  const resume = formatActivity(resumeIndex >= 0 && summary?.anchor?.kind === 'audio'
    ? { ...summary, anchor: { ...summary.anchor, index: audioQueue.length > 1 ? resumeIndex + 1 : undefined } }
    : summary, 'audio', t, locale);
  const resumeSeconds = summary?.anchor?.kind === 'audio' ? summary.anchor.seconds : undefined;
  const hasPrevAudio = currentAudioQueueIndex > 0;
  const hasNextAudio = currentAudioQueueIndex >= 0 && currentAudioQueueIndex < audioQueue.length - 1;
  const visibleCurrentTime = seekingTime ?? playerState.currentTime;
  const isCurrentAudioSource = Boolean(
    isOwnedSource
    && currentAudioSrc
    && playerState.src === currentAudioSrc
  );
  const showPlayerProgress = Boolean(
    active
    && currentAudioId !== null
    && isCurrentAudioSource
    && Number.isFinite(playerState.duration)
    && playerState.duration > 0
  );
  const showMeteor = Boolean(
    meteor
    && active
    && currentAudioId !== null
    && currentAudioSrc
    && meteor.src === currentAudioSrc
  );
  progressVisualRef.current = {
    fromColor: spectrumColors.primary,
    ratio: playerState.duration > 0 ? Math.min(Math.max(playerState.currentTime / playerState.duration, 0), 1) : 0,
  };
  const currentTrackName = useMemo(() => {
    if (currentAudioQueueIndex >= 0) {
      const active = audioQueue[currentAudioQueueIndex];
      return resolveDisplayName(active);
    }
    return playerState.trackName || t('activity-media.unselected');
  }, [audioQueue, currentAudioQueueIndex, playerState.trackName, t]);

  const loadDirectory = useCallback(async (targetNodeId: number, nextPathStack: AsmrPathItem[]) => {
    if (!libraryId) {
      setListError('media.asmr.directoryInvalid');
      setItems([]);
      return { items: [] as AsmrNodeItem[], success: false };
    }

    const requestId = ++listRequestIdRef.current;
    setListLoading(true);
    setListError(null);

    try {
      const children = (await getChildrenByNodeId(targetNodeId, libraryId)) as AsmrNodeItem[];
      if (requestId !== listRequestIdRef.current) {
        return { items: [] as AsmrNodeItem[], success: false };
      }
      const sorted = sortNodes(children || []);
      setPathStack(nextPathStack);
      setItems(sorted);
      setSelectedId(null);
      return { items: sorted, success: true };
    } catch (error) {
      runtimeLogger.error('加载 ASMR 目录失败:', error);
      if (requestId === listRequestIdRef.current) {
        setListError('media.asmr.directoryLoadFailed');
      }
      return { items: [] as AsmrNodeItem[], success: false };
    } finally {
      if (requestId === listRequestIdRef.current) {
        setListLoading(false);
      }
    }
  }, [libraryId]);

  const cancelPendingAudioPlayback = useCallback(() => {
    const requestId = activePlaybackRequestIdRef.current;
    activePlaybackRequestIdRef.current = null;
    if (requestId !== null) {
      cancelPlaybackRequest(requestId);
      notifyRetentionChanged();
    }
  }, [cancelPlaybackRequest, notifyRetentionChanged]);

  useEffect(() => cancelPendingAudioPlayback, [
    asmrOwnerKey,
    cancelPendingAudioPlayback,
    libraryId,
  ]);

  const trackSource = useCallback((queue: AsmrNodeItem[], index: number): MediaActivitySource | undefined => {
    if (!rootNodeId || !libraryId || !queue[index]) return;
    return {
      kind: 'audio', libraryId, workId: rootNodeId, itemId: queue[index].id,
      index: queue.length > 1 ? index + 1 : undefined, label: resolveDisplayName(queue[index]),
    };
  }, [libraryId, rootNodeId]);
  const playingSource = useMemo(() => trackSource(audioQueue, currentAudioQueueIndex),
    [audioQueue, currentAudioQueueIndex, trackSource]);
  const describeAudioQueue = useCallback((queue: AsmrNodeItem[]): AudioTrackPresentation => ({
    artist: 'ASMR',
    album: title,
    coverNodeId,
    playlist: queue.length > 1 ? {
      mode: 'order',
      tracks: queue.map((item, index) => ({
        nodeId: item.id, title: resolveDisplayName(item), thumbnailUrl: coverUrl, coverNodeId,
        activity: trackSource(queue, index),
      })),
    } : undefined,
  }), [coverNodeId, coverUrl, title, trackSource]);
  const presentation = useMemo(() => describeAudioQueue(audioQueue), [audioQueue, describeAudioQueue]);
  useEffect(() => {
    const track = audioQueue[currentAudioQueueIndex];
    if (track && isCurrentAudioSource && !coverLoading) {
      updateTrackPresentation(track.id, resolveDisplayName(track), coverUrl, { ...presentation, activity: playingSource });
    }
  }, [audioQueue, coverLoading, coverUrl, currentAudioQueueIndex, isCurrentAudioSource, playingSource, presentation, updateTrackPresentation]);

  const playAudioInAsmr = useCallback(async (
    target: AsmrNodeItem | number,
    queue: AsmrNodeItem[],
    parentNodeId?: number | null,
    options?: { animateTransition?: boolean; automatic?: boolean; position?: MediaPosition; paused?: boolean },
  ) => {
    const requestId = beginPlaybackRequest();
    const pendingResume = new AbortController();
    activePlaybackRequestIdRef.current = requestId;
    notifyRetentionChanged();
    try {
      if (!libraryId || !rootNodeId) return;
      if (typeof target === 'number') {
        const located = await resolveTrackQueue(libraryId, rootNodeId, target);
        if (!isPlaybackRequestCurrent(requestId)) return;
        queue = located?.queue ?? [];
        parentNodeId = located?.parentId;
      }
      const targetAudio = typeof target === 'number' ? queue.find(item => item.id === target) : target;
      if (!targetAudio || (typeof target === 'number' && !activeRef.current)) {
        if (activeRef.current) Toast.error(t('activity-media.queueFailed'));
        return;
      }
      const activity = trackSource(queue, queue.findIndex(item => item.id === targetAudio.id));
      const [url, position] = await Promise.all([
        getFileLink(targetAudio.id, libraryId, 60),
        options?.automatic ? undefined : options?.position ?? loadMediaResume(activity, 'item', pendingResume),
      ]);
      if (!isPlaybackRequestCurrent(requestId)) return;
      if (typeof target === 'number' && !activeRef.current) return;
      if (!url) throw new Error(t('media.download.fileLinkMissing'));
      const previousState = getPlayerState();
      const shouldAnimate = Boolean(
        options?.animateTransition
        && previousState.src
        && previousState.duration > 0
      );
      pendingMeteorRef.current = shouldAnimate
        ? { ...progressVisualRef.current }
        : null;
      const claimed = ensureSource(
        url,
        resolveDisplayName(targetAudio),
        coverUrl,
        targetAudio.id,
        requestId,
        { ...describeAudioQueue(queue), activity },
      );
      if (!claimed) return;
      if (position) {
        const status = await restorePosition(requestId, position, options?.paused);
        if (status === 'stale') return;
        if (status === 'invalid' && options?.position) {
          Toast.error(t('activity-media.unavailable'));
          return;
        }
      }
      if (!options?.paused) {
        const started = await play(requestId);
        if (!started || !isPlaybackRequestCurrent(requestId)) return;
      }
      lastHandledEndedSerialRef.current = getPlayerState().endedSerial;
      setAudioQueue(queue);
      setCurrentAudioId(targetAudio.id);
      currentAudioParentNodeIdRef.current = parentNodeId
        ?? currentAudioParentNodeIdRef.current
        ?? pathStackRef.current[pathStackRef.current.length - 1]?.id
        ?? null;
      setCurrentAudioSrc(url);
      setSelectedId(targetAudio.id);
      setSeekingTime(null);
      const previous = pendingMeteorRef.current;
      pendingMeteorRef.current = null;
      setMeteor(previous
        ? { ...previous, id: ++meteorSerialRef.current, src: url }
        : null);
    } catch (error: any) {
      if (!isPlaybackRequestCurrent(requestId)) return;
      runtimeLogger.error('ASMR 音频播放失败:', error);
      Toast.error(localizeApiError(error, t, t('activity-media.playFailed')));
    } finally {
      pendingResume.abort();
      if (activePlaybackRequestIdRef.current === requestId) {
        activePlaybackRequestIdRef.current = null;
        notifyRetentionChanged();
      }
    }
  }, [
    beginPlaybackRequest,
    coverUrl,
    describeAudioQueue,
    ensureSource,
    getPlayerState,
    isPlaybackRequestCurrent,
    libraryId,
    notifyRetentionChanged,
    play,
    restorePosition,
    rootNodeId,
    t,
    trackSource,
  ]);

  const locateTrack = useCallback((id: number, position: MediaPosition, paused: boolean) => {
    return playAudioInAsmr(id, tracks, pathStack[pathStack.length - 1]?.id, { position, paused });
  }, [pathStack, playAudioInAsmr, tracks]);

  useEffect(() => {
    if (!active || listLoading || !jump || jump.anchor.kind !== 'audio' || jump.workId !== rootNodeId
      || pendingJump.current === jump || jump.invalid || jump.anchor.seconds === undefined) return;
    pendingJump.current = jump;
    void locateTrack(jump.itemId, jump.anchor, true).finally(() => {
      consumeActivityJump(jump);
      if (pendingJump.current === jump) pendingJump.current = undefined;
    });
  }, [active, jump, listLoading, locateTrack, rootNodeId]);

  const resolveCover = useCallback(async (
    rootChildren: AsmrNodeItem[],
    preferredCoverNodeId?: number | null,
  ) => {
    if (!libraryId) {
      setCover(null);
      setCoverLoading(false);
      return;
    }

    const fallbackCover = rootChildren.find(isImageFile);
    const fallbackId = fallbackCover ? fallbackCover.id : null;
    const candidateIds = [preferredCoverNodeId, fallbackId]
      .filter((id): id is number => Number.isFinite(id) && Number(id) > 0)
      .filter((id, index, arr) => arr.indexOf(id) === index);

    if (candidateIds.length === 0) {

      setCover(null);
      setCoverLoading(false);
      return;
    }

    const requestId = ++coverRequestIdRef.current;
    setCoverLoading(true);
    for (const candidateId of candidateIds) {
      try {
        const url = await getFileLink(candidateId, libraryId, 60);
        if (requestId !== coverRequestIdRef.current) return;
        if (url) {

          setCover({ nodeId: candidateId, url });
          setCoverLoading(false);
          return;
        }
      } catch (error) {
        runtimeLogger.warn('加载 ASMR 封面失败，将尝试回退候选:', error);
      }
    }

    if (requestId === coverRequestIdRef.current) {

      setCover(null);
    }
    if (requestId === coverRequestIdRef.current) {
      setCoverLoading(false);
    }
  }, [libraryId]);

  const loadCoverPickerDirectory = useCallback(async (
    targetNodeId: number,
    nextPathStack: AsmrPathItem[],
  ) => {
    if (!libraryId) {
      setCoverPickerItems([]);
      return [] as AsmrNodeItem[];
    }
    const requestId = ++coverPickerRequestIdRef.current;
    setCoverPickerLoading(true);
    try {
      const children = (await getChildrenByNodeId(targetNodeId, libraryId)) as AsmrNodeItem[];
      if (requestId !== coverPickerRequestIdRef.current) {
        return [] as AsmrNodeItem[];
      }
      const sorted = sortNodes(children || []);
      setCoverPickerPathStack(nextPathStack);
      setCoverPickerItems(sorted);
      return sorted;
    } catch (error) {
      runtimeLogger.error('加载封面选择目录失败:', error);
      if (requestId === coverPickerRequestIdRef.current) {
        setCoverPickerPathStack(nextPathStack);
        setCoverPickerItems([]);
      }
      return [] as AsmrNodeItem[];
    } finally {
      if (requestId === coverPickerRequestIdRef.current) {
        setCoverPickerLoading(false);
      }
    }
  }, [libraryId]);

  const loadCollectionMeta = useCallback(async (targetNodeId: number) => {
    if (!libraryId) throw new Error('资料库参数异常');
    const detail = await fetchNodeDetailById(targetNodeId);
    if (detail.id !== targetNodeId || detail.libraryId !== libraryId) throw new Error('集合所属资料库已变化');
    const { sn, coverNodeId } = readAsmrFields(detail.viewMeta);
    return {
      name: sanitizeMetaText(detail.name) || fallbackTitle,
      sn,
      preferredCoverNodeId: coverNodeId,
      builtInType: detail.builtInType,
      archiveMode: detail.archiveMode,
    };
  }, [fallbackTitle, libraryId]);

  useEffect(() => {
    let disposed = false;
    let requestId = 0;
    if (!libraryId || !rootNodeId) return;
    const refresh = async () => {
      const current = ++requestId;
      try {
        const [meta, children] = await Promise.all([loadCollectionMeta(rootNodeId), getChildrenByNodeId(rootNodeId, libraryId)]);
        if (disposed || current !== requestId) return;
        setCollectionName(meta.name);
        setCollectionSn(meta.sn);
        await resolveCover(sortNodes(children as AsmrNodeItem[]), meta.preferredCoverNodeId);
      } catch (error) { if (!disposed) runtimeLogger.warn('刷新 ASMR 集合信息失败:', error); }
    };
    const unsubscribe = subscribeLibraryNodesMutated(event => {
      if (editorSavingRef.current || event.fileLabelsChanged || event.nodeId !== rootNodeId || !matchesLibraryMutationScope(event, accountScope, API_CONFIG.BASE_URL, libraryId)) return;
      void refresh();
    });
    return () => { disposed = true; unsubscribe(); };
  }, [accountScope, libraryId, loadCollectionMeta, resolveCover, rootNodeId]);

  // MediaHub 注册由 globalAudioPlayer 服务层完成；详见 docs/media-hub-contract.md。
  // 卸载时不主动 clear，tab 关闭由 FileViewerContext.releaseForTab 兜底。

  useEffect(() => {
    let canceled = false;
    setRootIconContext(null);
    if (!rootNodeId || !Number.isFinite(rootNodeId) || !libraryId) {
      hasLoadedListRef.current = false;
      setPathStack([]);
      setItems([]);
      setListError('media.asmr.directoryInvalid');
      setListLoading(false);
      setCollectionName(fallbackTitle);
      setCollectionSn('');

      setCover(null);
      setCoverLoading(false);
      return;
    }

    const rootPath: AsmrPathItem[] = [{ id: rootNodeId, name: 'ROOT' }];
    hasLoadedListRef.current = false;
    setCover(null);

    setCoverLoading(true);

    void (async () => {
      const metadataPromise = loadCollectionMeta(rootNodeId)
        .then((meta) => {
          if (canceled) return null;
          setCollectionName(meta.name);
          setCollectionSn(meta.sn);
          setRootIconContext({ builtInType: meta.builtInType, archiveMode: meta.archiveMode });
          return meta.preferredCoverNodeId;
        })
        .catch((error) => {
          if (canceled) return null;
          runtimeLogger.warn('加载 ASMR 元信息失败，已回退默认展示:', error);
          setCollectionName(fallbackTitle);
          setCollectionSn('');
          return null;
        });
      const [initialRestoreSource, rootResult] = await Promise.all([
        waitForInitialRestore(),
        loadDirectory(rootNodeId, rootPath),
      ]);
      if (canceled || !rootResult.success) return;
      const pendingRestore = pendingSessionRestoreRef.current;
      const restorePath = pendingRestore?.pathStack[0]?.id === rootNodeId
        ? pendingRestore.pathStack
        : rootPath;
      const rootChildren = rootResult.items;
      if (initialRestoreSource === 'blocked') {
        hasLoadedListRef.current = true;
        const preferredCoverNodeId = await metadataPromise;
        if (canceled) return;
        await resolveCover(rootChildren, preferredCoverNodeId);
        return;
      }
      let restoredItems = rootChildren;
      let restoredPath = rootPath;
      for (const desiredSegment of restorePath.slice(1)) {
        const validSegment = restoredItems.find(item => (
          item.id === desiredSegment.id && isDirectoryNode(item)
        ));
        if (!validSegment) break;
        const nextPath = [...restoredPath, validSegment];
        const nextResult = await loadDirectory(validSegment.id, nextPath);
        if (canceled) return;
        if (!nextResult.success) break;
        restoredItems = nextResult.items;
        restoredPath = nextPath;
      }
      hasLoadedListRef.current = true;
      if (restoredPath.length !== restorePath.length) pendingSessionRestoreRef.current = null;
      const restoredSelectedId = pendingRestore?.selectedId ?? null;
      setSelectedId(restoredItems.some(item => item.id === restoredSelectedId) ? restoredSelectedId : null);
      if (pendingRestore?.currentAudioId && isOwnedSourceRef.current && playerSrcRef.current) {
        const audioParentNodeId = pendingRestore.currentAudioParentNodeId
          ?? restoredPath[restoredPath.length - 1]?.id
          ?? null;
        let audioParentItems = restoredItems;
        if (audioParentNodeId && audioParentNodeId !== restoredPath[restoredPath.length - 1]?.id) {
          try {
            const children = (await getChildrenByNodeId(audioParentNodeId, libraryId)) as AsmrNodeItem[];
            if (canceled) return;
            audioParentItems = sortNodes(children || []);
          } catch (error) {
            runtimeLogger.warn('恢复 ASMR 播放队列失败:', error);
            audioParentItems = [];
          }
        }
        const restoredQueue = audioParentItems.filter(item => (
          !isDirectoryNode(item) && resolveFileType(item) === 'audio'
        ));
        const restoredAudio = restoredQueue.find(item => item.id === getPlayerState().sourceNodeId);
        if (restoredAudio) {
          setAudioQueue(restoredQueue);
          setCurrentAudioId(restoredAudio.id);
          currentAudioParentNodeIdRef.current = audioParentNodeId;
          setCurrentAudioSrc(playerSrcRef.current);
        }
      }
      const preferredCoverNodeId = await metadataPromise;
      if (canceled) return;
      await resolveCover(rootChildren, preferredCoverNodeId);
    })();
    return () => {
      canceled = true;
    };
  }, [
    fallbackTitle,
    getPlayerState,
    libraryId,
    loadCollectionMeta,
    loadDirectory,
    resolveCover,
    rootNodeId,
    waitForInitialRestore,
  ]);

  useEffect(() => {
    if (currentAudioId === null) {
      return;
    }
    if (isOwnedSource && playerState.src && playerState.sourceNodeId !== currentAudioId) {
      const track = audioQueue.find(item => item.id === playerState.sourceNodeId);
      if (track) {
        setCurrentAudioId(track.id);
        setCurrentAudioSrc(playerState.src);
        setSelectedId(track.id);
        setSeekingTime(null);
        return;
      }
    }
    if (!playerState.src || !currentAudioSrc || playerState.src !== currentAudioSrc) {
      setCurrentAudioId(null);
      currentAudioParentNodeIdRef.current = null;
      setCurrentAudioSrc(null);
      setAudioQueue([]);
      setSeekingTime(null);
    }
  }, [audioQueue, currentAudioId, currentAudioSrc, isOwnedSource, playerState.sourceNodeId, playerState.src]);

  useEffect(() => {
    if (!active || !hasLoadedListRef.current) return;
    const pending = pendingSessionRestoreRef.current;
    const viewport = listViewportRef.current;
    if (!pending || !viewport) return;
    const frame = window.requestAnimationFrame(() => {
      const anchorElement = pending.listAnchorItemId == null
        ? null
        : rowElementMapRef.current.get(pending.listAnchorItemId) ?? null;
      const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
      const targetTop = anchorElement
        ? anchorElement.offsetTop + pending.listAnchorOffsetRatio * Math.max(anchorElement.offsetHeight, 1)
        : pending.listScrollRatio != null && maxScrollable > 0
          ? pending.listScrollRatio * maxScrollable
          : pending.listScrollTop;
      viewport.scrollTop = Math.min(Math.max(targetTop, 0), maxScrollable);
      pendingSessionRestoreRef.current = null;
      flushSessionSnapshot();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, flushSessionSnapshot, items]);

  useEffect(() => {
    if (!hasLoadedListRef.current) return;
    flushSessionSnapshot();
  }, [currentAudioId, flushSessionSnapshot, pathStack, selectedId]);

  useEffect(() => {
    const viewport = listViewportRef.current;
    if (!viewport) return;
    const onScroll = () => {
      if (pendingSessionRestoreRef.current || listScrollCaptureRafRef.current) return;
      listScrollCaptureRafRef.current = window.requestAnimationFrame(() => {
        listScrollCaptureRafRef.current = 0;
        flushSessionSnapshot();
      });
    };
    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', onScroll);
      if (listScrollCaptureRafRef.current) {
        window.cancelAnimationFrame(listScrollCaptureRafRef.current);
        listScrollCaptureRafRef.current = 0;
      }
    };
  }, [flushSessionSnapshot]);

  const toggleCurrentAudio = useCallback(() => {
    const state = getPlayerState();
    if (!active || currentAudioId === null || !currentAudioSrc || state.src !== currentAudioSrc
      || state.sourceNodeId !== currentAudioId
      || !isGlobalAudioOwnedBy(state, { ownerType: 'asmr', ownerKey: asmrOwnerKey, tabId, libraryId })) {
      return false;
    }
    void toggleOwnedPlay().catch(error => {
      runtimeLogger.error('ASMR 音频切换播放失败:', error);
    });
    return true;
  }, [active, asmrOwnerKey, currentAudioId, currentAudioSrc, getPlayerState, libraryId, tabId, toggleOwnedPlay]);

  const handleOpenNode = useCallback(async (item: AsmrNodeItem) => {
    if (!active || !libraryId) return;
    if (isDirectoryNode(item)) {
      const nextStack = [...pathStack, item];
      await loadDirectory(item.id, nextStack);
      return;
    }

    try {
      const fileType = resolveFileType(item);
      if (fileType === 'audio') {
        if (item.id === currentAudioId && toggleCurrentAudio()) return;
        await playAudioInAsmr(item, tracks, pathStack[pathStack.length - 1]?.id ?? null);
        return;
      }
      if (fileType === 'other') return;

      const url = await getFileLink(item.id, libraryId, 60);
      if (!url) {
        Toast.error('无法获取文件访问地址');
        return;
      }
      setFileUrl(url, resolveDisplayName(item), fileType, item.id);
    } catch (error: any) {
      runtimeLogger.error('打开 ASMR 内文件失败:', error);
      Toast.error(error?.message || '打开文件失败');
    }
  }, [active, currentAudioId, libraryId, loadDirectory, pathStack, playAudioInAsmr, setFileUrl, toggleCurrentAudio, tracks]);

  const handleJumpToCrumb = useCallback(async (index: number) => {
    if (index < 0 || index >= pathStack.length) return;
    const nextStack = pathStack.slice(0, index + 1);
    const target = nextStack[nextStack.length - 1];
    await loadDirectory(target.id, nextStack);
  }, [loadDirectory, pathStack]);

  const handlePlayPrevAudio = useCallback(async () => {
    if (!hasPrevAudio || currentAudioQueueIndex <= 0) return;
    const prevTrack = audioQueue[currentAudioQueueIndex - 1];
    await playAudioInAsmr(prevTrack, audioQueue);
  }, [audioQueue, currentAudioQueueIndex, hasPrevAudio, playAudioInAsmr]);

  const handlePlayNextAudio = useCallback(async () => {
    if (!hasNextAudio || currentAudioQueueIndex < 0) return;
    const nextTrack = audioQueue[currentAudioQueueIndex + 1];
    await playAudioInAsmr(nextTrack, audioQueue, currentAudioParentNodeIdRef.current, { animateTransition: true });
  }, [audioQueue, currentAudioQueueIndex, hasNextAudio, playAudioInAsmr]);

  useEffect(() => {
    if (!active || !isCurrentAudioSource) return;
    if (playerState.endedSerial <= 0 || playerState.endedSerial === lastHandledEndedSerialRef.current) return;
    lastHandledEndedSerialRef.current = playerState.endedSerial;
    if (!hasNextAudio || currentAudioQueueIndex < 0) return;
    const nextTrack = audioQueue[currentAudioQueueIndex + 1];
    if (nextTrack) {
      void playAudioInAsmr(nextTrack, audioQueue, currentAudioParentNodeIdRef.current, { animateTransition: true, automatic: true });
    }
  }, [
    active,
    audioQueue,
    currentAudioQueueIndex,
    hasNextAudio,
    isCurrentAudioSource,
    playAudioInAsmr,
    playerState.endedSerial,
  ]);

  const openEditor = useCallback(() => {
    if (!rootNodeId || !libraryId || editorSavingRef.current) return;
    const requestId = ++editorRequestIdRef.current;
    editorBaselineRef.current = null;
    setEditorConflict(undefined);
    setEditorVisible(true);
    setEditorLoading(true);
    const rootPath: AsmrPathItem[] = [{ id: rootNodeId, name: 'ROOT' }];
    void loadCoverPickerDirectory(rootNodeId, rootPath);
    void (async () => {
      try {
        const meta = await loadCollectionMeta(rootNodeId);
        if (requestId !== editorRequestIdRef.current) return;
        editorBaselineRef.current = { name: meta.name, sn: meta.sn, coverNodeId: meta.preferredCoverNodeId };
        setEditorName(meta.name);
        setEditorSn(meta.sn);
        setEditorCoverNodeId(meta.preferredCoverNodeId);
      } catch (error) {
        if (requestId !== editorRequestIdRef.current) return;
        runtimeLogger.error('加载 ASMR 编辑信息失败:', error);
        const t = getTranslator(getCurrentAppLanguage());
        Toast.error(localizeApiError(error, t, t('media.asmr.loadFailed')));
        setEditorVisible(false);
      } finally {
        if (requestId === editorRequestIdRef.current) setEditorLoading(false);
      }
    })();
  }, [libraryId, loadCollectionMeta, loadCoverPickerDirectory, rootNodeId]);

  const handleCoverPickerJumpToCrumb = useCallback(async (index: number) => {
    if (index < 0 || index >= coverPickerPathStack.length) return;
    const nextStack = coverPickerPathStack.slice(0, index + 1);
    const target = nextStack[nextStack.length - 1];
    await loadCoverPickerDirectory(target.id, nextStack);
  }, [coverPickerPathStack, loadCoverPickerDirectory]);

  const handleCoverPickerOpenNode = useCallback(async (item: AsmrNodeItem) => {
    if (!isDirectoryNode(item)) return;
    const nextStack = [...coverPickerPathStack, { id: item.id, name: item.name }];
    await loadCoverPickerDirectory(item.id, nextStack);
  }, [coverPickerPathStack, loadCoverPickerDirectory]);

  const acceptLatestField = () => {
    const conflict = editorConflict?.conflict;
    const baseline = editorBaselineRef.current;
    if (!conflict || !baseline || editorSavingRef.current) return;
    if (conflict.field === 'serialNumber') {
      editorBaselineRef.current = { ...baseline, sn: conflict.latest };
      setEditorSn(conflict.latest);
    } else {
      editorBaselineRef.current = { ...baseline, coverNodeId: conflict.latest };
      setEditorCoverNodeId(conflict.latest);
    }
    setEditorConflict(undefined);
  };

  const handleSaveEditor = useCallback(async () => {
    const baseline = editorBaselineRef.current;
    if (!rootNodeId || !libraryId || !baseline || editorSavingRef.current || editorLoading) return;
    const nextName = sanitizeMetaText(editorName);
    if (!nextName) { Toast.error(getTranslator(getCurrentAppLanguage())('media.asmr.nameRequired')); return; }
    const requestId = editorRequestIdRef.current;
    const assertCurrent = () => {
      if (requestId !== editorRequestIdRef.current) throw new Error('编辑目标已变化');
    };
    editorSavingRef.current = true;
    setEditorSaving(true);
    const result = await saveAsmrMetadata(libraryId, rootNodeId, baseline, {
      name: nextName, sn: sanitizeMetaText(editorSn), coverNodeId: editorCoverNodeId,
    }, { assertCurrent });
    if (requestId !== editorRequestIdRef.current) return;
    editorBaselineRef.current = result.baseline;
    setEditorConflict(result.conflict ? result : undefined);
    if (result.savedFields.includes('name')) setCollectionName(result.baseline.name);
    if (result.savedFields.includes('serialNumber')) setCollectionSn(result.baseline.sn);
    if (accountScope && result.savedFields.length > 0) {
      notifyLibraryNodesMutated({ accountScope, backendScope: API_CONFIG.BASE_URL, libraryId, nodeId: rootNodeId,
        affectedParentIds: result.affectedParentIds, ...(result.savedFields.includes('name') ? { name: result.baseline.name, type: 'dir' } : {}) });
    }
    if (result.status === 'saved') {
      setEditorVisible(false);
      Toast.success(describeAsmrMetadataSave(result, getCurrentAppLanguage()));
    } else if (!result.conflict) {
      runtimeLogger.warn('ASMR 保存未完成:', result.error);
      Toast.error(describeAsmrMetadataSave(result, getCurrentAppLanguage()));
      if (result.status === 'unknown') {
        setEditorVisible(false);
        editorBaselineRef.current = null;
      }
    }
    // Refresh the displayed collection independently of the draft. A failed
    // rename does not undo an earlier cover change.
    if (result.status === 'saved' || result.status === 'unknown' || result.conflict || result.savedFields.includes('cover')) {
      try {
        const [children, meta] = await Promise.all([getChildrenByNodeId(rootNodeId, libraryId), loadCollectionMeta(rootNodeId)]);
        assertCurrent();
        setCollectionName(meta.name);
        setCollectionSn(meta.sn);
        await resolveCover(sortNodes(children as AsmrNodeItem[]), meta.preferredCoverNodeId);
      } catch (error) { runtimeLogger.warn('ASMR 信息刷新未完成:', error); }
    }
    if (requestId === editorRequestIdRef.current) {
      editorSavingRef.current = false;
      setEditorSaving(false);
    }
  }, [accountScope, editorCoverNodeId, editorLoading, editorName, editorSn, libraryId, loadCollectionMeta, resolveCover, rootNodeId]);

  return (
    <AsmrViewerWrapper data-player-active={currentAudioId !== null}>
      <section className="top-section">
        <div
          className="cover-panel"
          aria-busy={coverLoading}
          onContextMenu={coverLoading ? undefined : event => openMediaDownload(event, coverNodeId)}
        >
          {coverLoading ? null : coverUrl ? (
            <img src={coverUrl} alt={title} className="cover-image" draggable={false} />
          ) : (
            <div className="cover-placeholder">
              <span>{t('media.asmr.noCover')}</span>
              <span>{t('media.asmr.autoCover')}</span>
            </div>
          )}
        </div>

        <div className="meta-panel">
          <div className="meta-tools">
            <Button
              type="tertiary"
              theme="borderless"
              icon={<OutlineIcon name="pencil" variant="rounded" inheritColor />}
              aria-label={t('media.asmr.edit')}
              title={t('media.asmr.edit')}
              onClick={openEditor}
            />
          </div>
          <div className="title-row">
            <h2 className="title" title={title}>{title}</h2>
          </div>
          <p className="subtitle" title={collectionSn || ''}>
            {collectionSn || '-'}
          </p>
          {resume.primary && (
            <div className="work-activity">
              {resumeSeconds !== undefined && resumeId ? (
                <button type="button" className="work-resume"
                  onClick={() => { void locateTrack(resumeId, { seconds: resumeSeconds }, false); }}>
                  {t('activity-media.resume', { position: resume.primary })}
                </button>
              ) : <span>{resume.primary}</span>}
              {resumeSeconds !== undefined && resumeLabel && <span className="resume-track" title={resumeLabel}>{resumeLabel}</span>}
              {resume.secondary && <span className="work-details">{resume.secondary}</span>}
            </div>
          )}
        </div>
      </section>

      <section className="bottom-section">
        <div className="path-strip">
          <nav className="path-breadcrumb" aria-label={t('activity-media.directory')} title={breadcrumbTitle}>
            {pathStack.map((item, index) => {
              const isCurrent = index === pathStack.length - 1;
              const name = index === 0 ? title : item.name;
              return (
                <React.Fragment key={`${item.id}-${index}`}>
                  {isCurrent ? (
                    <span className="crumb-label crumb-current" aria-current="location" title={name}>{name}</span>
                  ) : (
                    <>
                      <button type="button" className="crumb-label crumb-btn" title={name} disabled={listLoading}
                        onClick={() => { void handleJumpToCrumb(index); }}>
                        {name}
                      </button>
                      <span className="crumb-sep"><OutlineIcon name="chevron-right" inheritColor /></span>
                    </>
                  )}
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        <div className="list-shell" data-workspace-scroll ref={setListViewport} aria-busy={listLoading}>
          {listLoading ? null : listError ? (
            <div className="state-error">{t(listError)}</div>
          ) : items.length === 0 ? (
            <div className="state-empty">{t('media.asmr.empty')}</div>
          ) : (
            <>
              <div className="rows">
                {items.map((item) => {
                  const isDir = isDirectoryNode(item);
                  const displayName = resolveDisplayName(item);
                  const position = formatMediaProgress(trackActivity.get(item.id), 'audio', t, locale).primary;
                  const isCurrentAudioRow = !isDir && isCurrentAudioSource && item.id === currentAudioId;
                  return (
                    <div
                      key={item.id}
                      ref={(element) => {
                        if (element) {
                          rowElementMapRef.current.set(item.id, element);
                        } else {
                          rowElementMapRef.current.delete(item.id);
                        }
                      }}
                      className={`row${selectedId === item.id ? ' is-selected' : ''}`}
                      data-file-label-node-id={item.id}
                      onClick={() => setSelectedId(item.id)}
                      onPointerEnter={() => prefetchFileLabels(item.id)}
                      onContextMenu={event => openFileMenu(event, {
                        id: item.id,
                        label: displayName,
                        builtInType: item.builtInType,
                        archiveMode: item.archiveMode,
                        openFolder: isDir ? () => handleOpenNode(item) : undefined,
                      })}
                      onDoubleClick={() => {
                        void handleOpenNode(item);
                      }}
                      title={displayName}
                    >
                      <div className="row-main">
                        <span className="row-icon">
                          {isDir
                            ? getDirectoryBuiltInIcon(item.builtInType, item.archiveMode) ?? getDirectoryBuiltInIcon('DEF')
                            : getFileNodeIconByParentBuiltInType(item.ext, parentBuiltInType, parentArchiveMode, item.name, {
                              mimeType: item.mimeType,
                              hasAudioSubtitle: audioIdsWithSubtitles?.has(item.id),
                            })}
                        </span>
                        <span className="row-track">
                          <span className="row-name">{displayName}</span>
                          {position && <span className="track-position compact">{position}</span>}
                        </span>
                        {isCurrentAudioRow ? (
                          <AsmrPlaybackMarker playing={playerState.isPlaying} active={active} onToggle={toggleCurrentAudio} />
                        ) : null}
                      </div>
                      <div className="row-file-labels">
                        <FileLabelDots tags={badgesByNode.get(item.id)} />
                      </div>
                      <span className="track-position wide" title={position}>{position}</span>
                      <span className="row-type">{isDir ? t('activity-media.folder') : resolveRowType(item)}</span>
                      <span className="row-size">{isDir ? '-' : formatFileSize(item.fileSize)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="list-filler" aria-hidden="true" data-first-row={items.length % 2 === 0 ? 'plain' : 'stripe'} />
            </>
          )}
        </div>

        {currentAudioId !== null ? (
          <div className="audio-player-bar" data-progress-visible={showPlayerProgress} data-meteor-active={showMeteor}>
            {showMeteor && meteor ? (
              <AudioDockMeteor
                key={meteor.id}
                event={meteor}
                color={spectrumColors.primary}
                onFinish={() => setMeteor(current => current?.id === meteor.id ? null : current)}
              />
            ) : null}
            <AudioDockProgress
              visible={showPlayerProgress}
              disabled={!isCurrentAudioSource}
              duration={playerState.duration}
              value={visibleCurrentTime}
              startColor={spectrumColors.mirrored}
              endColor={spectrumColors.primary}
              smooth={active && playerState.isPlaying && seekingTime === null && !showMeteor}
              readTime={() => {
                const state = getPlayerState();
                return isCurrentAudioSource ? state.currentTime : null;
              }}
              onPreview={(time) => {
                setSeekingTime(time);
                seekTo(time);
              }}
              onCommit={() => setSeekingTime(null)}
              onCancel={() => setSeekingTime(null)}
            />

            <div className="player-brief" onContextMenu={event => openMediaDownload(event, currentAudioId)}>
              <span className="audio-cover mini">
                {coverUrl ? <img src={coverUrl} alt="" draggable={false} /> : <OutlineIcon name="music" inheritColor />}
              </span>
              <span className="player-track">
                <span className="player-title" title={currentTrackName}>{currentTrackName}</span>
                <span className="player-artist">ASMR</span>
              </span>
            </div>

            <MediaPlaybackControls
              className="player-controls"
              playing={isCurrentAudioSource && playerState.isPlaying}
              onToggle={toggleCurrentAudio}
              onBack={handlePlayPrevAudio}
              onForward={handlePlayNextAudio}
              backDisabled={!hasPrevAudio}
              forwardDisabled={!hasNextAudio}
            />

            <div className="player-extra">
              <span className="time-display">{formatDuration(visibleCurrentTime)} / {formatDuration(playerState.duration)}</span>

              {playingSource && isCurrentAudioSource && (
                <ActivityMarkButton target={playingSource} anchor={() => {
                  const live = getPlayerState();
                  return live.sourceNodeId === currentAudioId && live.src === currentAudioSrc
                    && isGlobalAudioOwnedBy(live, { ownerType: 'asmr', ownerKey: asmrOwnerKey, tabId, libraryId })
                    ? mediaAnchor(playingSource, live.currentTime) : undefined;
                }} />
              )}
              <MediaVolumeControl
                muted={playerState.isMuted}
                volume={playerState.volume}
                onMutedChange={setMuted}
                onVolumeChange={setVolume}
              />
            </div>
          </div>
        ) : null}
      </section>

      <ViewerContextMenu
        fallback={fileMenu}
        onClose={closeFileMenu}
        className="directory-context-menu"
        ariaLabel={t('media.menu.asmrActions')}
      />
      <Modal
        title={t('media.asmr.editCollection')}
        visible={editorVisible}
        centered
        width={660}
        onCancel={() => {
          if (!editorSaving) {
            editorRequestIdRef.current += 1;
            editorBaselineRef.current = null;
            setEditorVisible(false);
          }
        }}
        onOk={() => {
          void handleSaveEditor();
        }}
        okText={t('media.asmr.save')}
        cancelText={t('media.asmr.cancel')}
        confirmLoading={editorSaving}
        okButtonProps={{ disabled: editorLoading }}
      >
        {editorLoading ? (
          <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Spin size="middle" tip={t('media.asmr.loading')} />
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '250px 1fr', gap: 12, minHeight: 300 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <div style={{ marginBottom: 4, color: 'var(--semi-color-text-1)', fontSize: 11 }}>{t('media.asmr.name')}</div>
                <Input
                  disabled={editorSaving}
                  value={editorName}
                  maxLength={255}
                  onChange={(value) => setEditorName(value)}
                  placeholder={t('media.asmr.namePlaceholder')}
                  size="small"
                />
              </div>
              <div>
                <div style={{ marginBottom: 4, color: 'var(--semi-color-text-1)', fontSize: 11 }}>{t('media.asmr.sn')}</div>
                <Input
                  disabled={editorSaving}
                  value={editorSn}
                  maxLength={128}
                  onChange={(value) => setEditorSn(value)}
                  placeholder={t('media.asmr.snPlaceholder')}
                  size="small"
                />
              </div>
              <div>
                <div style={{ marginBottom: 4, color: 'var(--semi-color-text-1)', fontSize: 11 }}>{t('media.asmr.cover')}</div>
                <Input
                  value={editorCoverNodeId ? String(editorCoverNodeId) : ''}
                  readOnly
                  placeholder={t('media.asmr.coverDefault')}
                  size="small"
                />
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button
                  theme="light"
                  size="small"
                  disabled={editorSaving}
                  onClick={() => setEditorCoverNodeId(null)}
                >
                  {t('media.asmr.clearCover')}
                </Button>
              </div>
              {editorConflict && <div style={{ overflowWrap: 'anywhere' }}>
                <div role="alert" style={{ color: 'var(--semi-color-text-0)', marginBottom: 6 }}>
                  {describeAsmrMetadataSave(editorConflict, locale)}
                </div>
                <Button size="small" disabled={editorSaving} onClick={acceptLatestField}>
                  {t('media.asmr.useLatest')}
                </Button>
              </div>}
            </div>

            <div
              style={{
                border: '1px solid var(--semi-color-border)',
                borderRadius: 8,
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                minHeight: 0,
              }}
            >
              <div
                style={{
                  height: 32,
                  borderBottom: '1px solid var(--semi-color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0 8px',
                  gap: 4,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  fontSize: 11,
                }}
              >
                {coverPickerPathStack.map((item, index) => {
                  const isCurrent = index === coverPickerPathStack.length - 1;
                  return (
                    <React.Fragment key={`${item.id}-${index}`}>
                      <button
                        type="button"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: isCurrent ? 'var(--semi-color-text-0)' : 'var(--semi-color-text-1)',
                          cursor: isCurrent ? 'default' : 'pointer',
                          fontWeight: isCurrent ? 600 : 500,
                          padding: 0,
                        }}
                        disabled={isCurrent || coverPickerLoading}
                        onClick={() => {
                          void handleCoverPickerJumpToCrumb(index);
                        }}
                      >
                        {item.name}
                      </button>
                      {!isCurrent ? <span style={{ color: 'var(--semi-color-text-2)' }}>/</span> : null}
                    </React.Fragment>
                  );
                })}
              </div>

              <AsmrCoverPickerList>
                {coverPickerLoading ? (
                  <div style={{ height: 190, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Spin size="middle" />
                  </div>
                ) : coverPickerItems.length === 0 ? (
                  <div style={{ height: 190, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--semi-color-text-2)', fontSize: 11 }}>
                    {t('media.asmr.empty')}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {coverPickerItems.map((item) => {
                      const isDir = isDirectoryNode(item);
                      const isImage = !isDir && isImageFile(item);
                      const selected = !isDir && editorCoverNodeId === item.id;
                      return (
                        <div
                          key={`cover-picker-${item.id}`}
                          style={{
                            height: 32,
                            display: 'grid',
                            gridTemplateColumns: 'minmax(0, 1fr) auto',
                            alignItems: 'center',
                            gap: 6,
                            border: selected
                              ? '1px solid var(--semi-color-primary)'
                              : '1px solid transparent',
                            borderRadius: 6,
                            padding: '0 8px',
                            background: selected
                              ? 'var(--semi-color-primary-light-default)'
                              : 'transparent',
                            cursor: isDir || isImage ? 'pointer' : 'default',
                          }}
                          onDoubleClick={() => {
                            if (isDir) {
                              void handleCoverPickerOpenNode(item);
                            }
                          }}
                          onClick={() => {
                            if (isDir) {
                              return;
                            }
                            if (isImage && !editorSaving) {
                              setEditorCoverNodeId(item.id);
                            }
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, fontSize: 11 }}>
                            <span style={{ width: 20, display: 'inline-flex', justifyContent: 'center' }}>
                              {isDir ? <OutlineIcon name="folder" /> : getFileNodeIcon(item.ext, item.name, {
                                mimeType: item.mimeType,
                                parentBuiltInType: 'AUDIO',
                                parentArchiveMode: 1,
                              })}
                            </span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {resolveDisplayName(item)}
                            </span>
                          </div>
                          <span style={{ color: 'var(--semi-color-text-2)', fontSize: 10 }}>
                            {isDir ? t('media.asmr.folder') : isImage ? t('media.asmr.selectImage') : t('media.asmr.coverUnavailable')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </AsmrCoverPickerList>
            </div>
          </div>
        )}
      </Modal>
    </AsmrViewerWrapper>
  );
};

export default AsmrViewer;
