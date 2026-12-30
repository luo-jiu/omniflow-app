import { orderFileTabs } from './file-viewer-tab-order';
import { afterLocalEdits, localEditPending } from '@/features/file-viewer/services/local-text-edits';
import { isViewerContributionId } from '@/shared/viewer-contribution-id';
import { defaultViewerId, viewerRegistry, viewerMatches, resolveViewerContribution } from '@/features/file-viewer/contributions/viewer-registry';
import { readViewerAssociation, saveViewerAssociation } from '@/features/file-viewer/contributions/viewer-associations';
import { viewerSessionRegistry } from '@/features/file-viewer/session/viewer-session-runtime';
import { markReclaimedReader } from '@/features/file-viewer/session/reader-wake';
import React, { useState, useEffect, ReactNode } from 'react';
import {
  FileViewerContext,
  resolveFileTabId,
  type FileViewerState,
  type FileViewerTab,
  type FileViewerOpenOptions,
  type FileViewerVideoPlaylist,
  type FileViewerSubtitleSource,
  type FileViewerTabResourceUpdate,
} from './file-viewer.context';
import { normalizeFileViewerReturnTarget } from './file-viewer-return-target';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { floatingVideoService } from '@/features/file-viewer/services/floating-video.service';
import {
  commitPendingActivation,
  peekPendingActivation,
  subscribePendingActivation,
} from './file-viewer-pending-activation';
import {
  getFileViewerStateCache,
  setFileViewerStateCache,
} from './file-viewer-cache';
import { isDisposingLibraryWorkspace } from '@/features/workspace-resource-release';
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import { updateExistingFileViewerTabResource } from './file-viewer-tab-resource';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import { subscribeLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import { watchDirectoryViewerChanges, isDirectoryViewer } from '@/features/file-viewer/services/directory-viewer-changes';
import { watchPeerViewerChanges } from '@/features/file-viewer/services/library-peer-viewers';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { API_CONFIG } from '@/config/api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { libraryWindowScope } from '@/service/library-window-changes';
import { recordRecentFileOpen } from '@/features/file-viewer/services/recent-files';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { buildFileFullName, splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import {
  disposeViewerSessionOnClose,
  useViewerAccountScope,
} from '@/features/file-viewer/session';

const defaultFileViewerState: FileViewerState = {
  nodeId: null,
  fileUrl: null,
  fileName: null,
  fileType: null,
  tabTypeLabel: null,
  loading: false,
};

interface FileViewerStoreState {
  fileState: FileViewerState;
  tabs: FileViewerTab[];
  activeTabId: string | null;
}

const defaultFileViewerStoreState: FileViewerStoreState = {
  fileState: defaultFileViewerState,
  tabs: [],
  activeTabId: null,
};

function toFileState(tab: FileViewerTab | null): FileViewerState {
  if (!tab) {
    return defaultFileViewerState;
  }
  return {
    nodeId: tab.nodeId,
    fileUrl: tab.fileUrl,
    fileName: tab.fileName,
    fileType: tab.fileType,
    tabTypeLabel: tab.tabTypeLabel ?? null,
    videoMediaNodeId: tab.videoMediaNodeId,
    videoCoverNodeId: tab.videoCoverNodeId,
    videoSubtitleSources: tab.videoSubtitleSources,
    videoPlaylist: tab.videoPlaylist ?? null,
    videoAutoPlay: tab.videoAutoPlay ?? false,
    loading: tab.loading,
  };
}

function normalizeVideoSubtitleSources(
  sources: FileViewerSubtitleSource[] | null | undefined,
): FileViewerSubtitleSource[] | undefined {
  if (!sources || sources.length === 0) return undefined;
  return sources.map(source => ({
    ...source,
    sortOrder: source.sortOrder ?? null,
  }));
}

function sameVideoSource(tab: FileViewerTab, options?: FileViewerOpenOptions) {
  const previous = tab.videoPlaylist;
  const next = options?.videoPlaylist;
  return (tab.videoMediaNodeId ?? tab.nodeId) === (options?.videoMediaNodeId ?? tab.nodeId)
    && previous?.source?.libraryId === next?.source?.libraryId
    && previous?.source?.nodeId === next?.source?.nodeId
    && (previous?.source != null || previous?.id === next?.id);
}

function canResumeTab(tab: FileViewerTab, url: string, options?: FileViewerOpenOptions) {
  if (options?.replaceTabId || options?.viewerId || options?.recordRecent === false) return false;
  if (options && 'contentRevision' in options && normalizeContentRevision(options.contentRevision) !== tab.contentRevision) return false;
  if (tab.fileType === 'video') {
    if (options?.videoAutoPlay || options?.videoTransitionRatio != null) return false;
    return sameVideoSource(tab, options);
  }
  // Folder playback and a music archive share a file type, but not a view.
  return tab.fileType !== 'audio_archive' || tab.fileUrl === url;
}

function normalizeVideoPlaylist(
  playlist: FileViewerVideoPlaylist | null | undefined,
): FileViewerVideoPlaylist | null {
  if (!playlist || !playlist.items || playlist.items.length === 0) return null;
  const items = playlist.items.map(item => ({
    ...item,
    nodeId: Number(item.nodeId),
    libraryId: Number(item.libraryId),
    sortOrder: item.sortOrder ?? null,
    durationSeconds: item.durationSeconds ?? null,
    subtitleCardNodeId: Number.isFinite(Number(item.subtitleCardNodeId)) && Number(item.subtitleCardNodeId) > 0
      ? Number(item.subtitleCardNodeId)
      : null,
    subtitleSources: normalizeVideoSubtitleSources(item.subtitleSources),
  })).filter(item => (
    Number.isFinite(item.nodeId)
    && item.nodeId > 0
    && Number.isFinite(item.libraryId)
    && item.libraryId > 0
  ));
  if (items.length === 0) return null;
  return {
    coverNodeId: normalizePositiveId(playlist.coverNodeId) ?? undefined,
    id: String(playlist.id || ''),
    title: String(playlist.title || ''),
    items,
    openedFromCollection: playlist.openedFromCollection === true,
    total: Number.isFinite(Number(playlist.total)) && Number(playlist.total) >= 0
      ? Number(playlist.total)
      : null,
    nextOffset: Number.isFinite(Number(playlist.nextOffset)) && Number(playlist.nextOffset) >= 0
      ? Number(playlist.nextOffset)
      : null,
    hasMore: Boolean(playlist.hasMore),
    source: playlist.source?.kind === 'video_archive_collection'
      && Number.isFinite(Number(playlist.source.nodeId))
      && Number(playlist.source.nodeId) > 0
      && Number.isFinite(Number(playlist.source.libraryId))
      && Number(playlist.source.libraryId) > 0
      ? {
        kind: 'video_archive_collection',
        nodeId: Number(playlist.source.nodeId),
        libraryId: Number(playlist.source.libraryId),
      }
      : null,
  };
}

function normalizePositiveId(value: number | null | undefined): number | null {
  const normalized = Number(value);
  return Number.isSafeInteger(normalized) && normalized > 0 ? normalized : null;
}

function normalizeContentRevision(value: string | null | undefined): string | null {
  const normalized = String(value || '').trim();
  return normalized || null;
}

function normalizeStoreState(
  raw: FileViewerStoreState | null | undefined,
  libraryId?: number | null,
): FileViewerStoreState {
  if (!raw) {
    return defaultFileViewerStoreState;
  }
  const providerLibraryId = normalizePositiveId(libraryId);
  const tabs = raw.tabs.map(tab => ({
    ...tab,
    libraryId: providerLibraryId ?? normalizePositiveId(tab.libraryId),
    contentRevision: normalizeContentRevision(tab.contentRevision),
    returnTarget: normalizeFileViewerReturnTarget(tab.returnTarget),
    videoAutoPlay: false,
    videoTransition: undefined,
    viewerId: isViewerContributionId(tab.viewerId) ? tab.viewerId : undefined,
    viewerGeneration: Number.isSafeInteger(tab.viewerGeneration) && Number(tab.viewerGeneration) >= 0 ? tab.viewerGeneration : 0,
  }));
  if (raw.activeTabId === null) {
    return {
      ...raw,
      tabs,
      fileState: defaultFileViewerState,
    };
  }
  const activeTab = tabs.find(tab => tab.id === raw.activeTabId) || null;
  if (!activeTab) {
    return {
      ...raw,
      tabs,
      activeTabId: null,
      fileState: defaultFileViewerState,
    };
  }
  return {
    ...raw,
    tabs,
    fileState: toFileState(activeTab),
  };
}

function closeTabInState(state: FileViewerStoreState, tabId: string): FileViewerStoreState {
  const targetIndex = state.tabs.findIndex(tab => tab.id === tabId);
  if (targetIndex < 0) {
    return state;
  }

  const nextTabs = state.tabs.filter(tab => tab.id !== tabId);
  if (state.activeTabId !== tabId) {
    return {
      ...state,
      tabs: nextTabs,
    };
  }

  const fallback = nextTabs[targetIndex] ?? nextTabs[targetIndex - 1] ?? null;
  return {
    ...state,
    tabs: nextTabs,
    activeTabId: fallback?.id ?? null,
    fileState: toFileState(fallback),
  };
}

function reorderTabsInState(
  state: FileViewerStoreState,
  draggedTabId: string,
  targetTabId: string,
  position: 'before' | 'after',
): FileViewerStoreState {
  if (!draggedTabId || !targetTabId || draggedTabId === targetTabId) {
    return state;
  }
  const fromIndex = state.tabs.findIndex(tab => tab.id === draggedTabId);
  const targetIndex = state.tabs.findIndex(tab => tab.id === targetTabId);
  if (fromIndex < 0 || targetIndex < 0) {
    return state;
  }

  const nextTabs = [...state.tabs];
  const [draggedTab] = nextTabs.splice(fromIndex, 1);
  if (!draggedTab) {
    return state;
  }

  const baseTargetIndex = nextTabs.findIndex(tab => tab.id === targetTabId);
  if (baseTargetIndex < 0) {
    return state;
  }

  const insertIndex = position === 'after'
    ? baseTargetIndex + 1
    : baseTargetIndex;
  nextTabs.splice(insertIndex, 0, draggedTab);

  return {
    ...state,
    tabs: nextTabs,
  };
}

export const FileViewerProvider: React.FC<{
  children: ReactNode;
  cacheKey?: string;
  libraryId?: number | null;
}> = ({
  children,
  cacheKey,
  libraryId = null,
}) => {
  const viewerAccountScope = useViewerAccountScope();
  const [viewerState, setViewerState] = useState<FileViewerStoreState>(() => {
    if (!cacheKey) {
      return defaultFileViewerStoreState;
    }
    return normalizeStoreState(getFileViewerStateCache<FileViewerStoreState>(cacheKey), libraryId);
  });
  const activeCacheKeyRef = React.useRef<string | undefined>(cacheKey);
  const skipPersistRef = React.useRef(false);
  const tabsRef = React.useRef(viewerState.tabs);
  tabsRef.current = viewerState.tabs;
  useEffect(() => {
    if (!viewerAccountScope || !libraryId) return;
    return watchPeerViewerChanges({ accountScope: viewerAccountScope, backendScope: API_CONFIG.BASE_URL, libraryId }, () => {
      const nodeIds = new Set<number>();
      const archiveIds = new Set<number>();
      for (const tab of tabsRef.current) {
        if (tab.libraryId !== libraryId || !tab.nodeId) continue;
        nodeIds.add(tab.nodeId);
        if (isDirectoryViewer(tab)) archiveIds.add(tab.nodeId);
      }
      return { nodeIds, archiveIds };
    });
  }, [viewerAccountScope, libraryId]);
  useEffect(() => subscribeLibraryNodesMutated(event => {
    if (!matchesLibraryMutationScope(event, viewerAccountScope, API_CONFIG.BASE_URL, libraryId)
      || !event.nodeId || event.name === undefined) return;
    setViewerState(previous => {
      const tabs = previous.tabs.map(tab => {
        if (tab.nodeId !== event.nodeId || tab.libraryId !== event.libraryId) return tab;
        const ext = event.ext ?? splitFileBaseNameAndExt(tab.fileName || '').ext;
        const fileName = event.type === 'dir' ? event.name! : buildFileFullName(event.name!, ext);
        return tab.fileName === fileName ? tab : { ...tab, fileName };
      });
      return { ...previous, tabs, fileState: toFileState(tabs.find(tab => tab.id === previous.activeTabId) || null) };
    });
  }), [libraryId, viewerAccountScope]);
  useEffect(() => {
    let disposed = false;
    const requests = new Map<number, number>();
    const unsubscribe = subscribeLibraryFileContentChanged(change => {
      if (change.accountScope !== viewerAccountScope || change.backendScope !== API_CONFIG.BASE_URL
        || change.libraryId !== libraryId
        || !tabsRef.current.some(tab => tab.nodeId === change.nodeId && tab.libraryId === libraryId)) return;
      const sequence = (requests.get(change.nodeId) || 0) + 1;
      requests.set(change.nodeId, sequence);
      void getFileLink(change.nodeId, change.libraryId).then(fileUrl => {
        if (disposed || requests.get(change.nodeId) !== sequence) return;
        setViewerState(previous => {
          const tabs = previous.tabs.map(tab => tab.nodeId === change.nodeId && tab.libraryId === change.libraryId
            ? { ...tab, fileUrl, contentRevision: null, reloadToken: (tab.reloadToken || 0) + 1 } : tab);
          return { ...previous, tabs, fileState: toFileState(tabs.find(tab => tab.id === previous.activeTabId) || null) };
        });
      }).catch(error => runtimeLogger.warn('刷新已修改文件的预览资源失败', error));
    });
    return () => { disposed = true; unsubscribe(); };
  }, [libraryId, viewerAccountScope]);

  // 跨路由"待激活 tab"消费：预留给未来外部 MediaHub 入口 setPendingActivation；
  // 设计要点（解决 StrictMode 双 mount 把 setState 丢弃的问题）：
  //   - 不在调 setState 的同时 commit pending；
  //   - 把"清 pending"和"viewerState.activeTabId 真的等于 tabId"挂钩；
  //   - tabs / activeTabId / pendingTick 任意变化都重跑 effect 直到 pending 能匹配上。
  // 详见 docs/media-hub-contract.md。
  const [pendingTick, setPendingTick] = useState(0);
  useEffect(() => subscribePendingActivation(() => setPendingTick((n) => n + 1)), []);

  useEffect(() => {
    if (libraryId == null) return;
    const tabId = peekPendingActivation(libraryId);
    if (!tabId) return;
    // 已经激活到位 → 清 pending
    if (viewerState.activeTabId === tabId) {
      commitPendingActivation(libraryId, tabId);
      return;
    }
    // 还未激活：tab 在 → setState 激活；tab 不在 → 等下一次 tabs 变化再来
    const target = viewerState.tabs.find((tab) => tab.id === tabId);
    if (!target) return;
    setViewerState((prev) => {
      if (prev.activeTabId === tabId) return prev;
      const persistTarget = prev.tabs.find((tab) => tab.id === tabId);
      if (!persistTarget) return prev;
      return {
        ...prev,
        activeTabId: tabId,
        fileState: toFileState(persistTarget),
      };
    });
    // 下一帧 render 后 viewerState.activeTabId 变，本 effect 重跑走第一个分支清 pending
  }, [libraryId, viewerState.activeTabId, viewerState.tabs, pendingTick]);

  // 关闭或替换 tab 时务必通知媒体服务释放对应资源（同浏览器关 tab 一致）。
  // 服务层是 MediaHub 的真实持有者，组件卸载不再触发释放，必须从这里兜底。
  // 详见 docs/media-hub-contract.md。
  const releaseMediaForTab = React.useCallback((tabId: string) => {
    globalAudioPlayer.releaseForTab(tabId);
    floatingVideoService.releaseForTab(tabId);
  }, []);

  // The library list has no cached workspace to reclaim its player after navigation.
  useEffect(() => {
    if (cacheKey || libraryId) return;
    return () => tabsRef.current.forEach(tab => releaseMediaForTab(tab.id));
  }, [cacheKey, libraryId, releaseMediaForTab]);

  const onViewerReclaimed = React.useCallback((tab: FileViewerTab) => {
    if (tab.fileType !== 'video' && tab.fileType !== 'gallery') return;
    floatingVideoService.trimIdleDecoders(tab.id);
    // Playlist autoplay belongs to the original open. Waking a paused episode must stay quiet.
    if (!tab.videoAutoPlay) return;
    const pausedTab = { ...tab, videoAutoPlay: false };
    markReclaimedReader(pausedTab);
    setViewerState(previous => {
      const index = previous.tabs.indexOf(tab);
      if (index < 0) return previous;
      const tabs = [...previous.tabs];
      tabs[index] = pausedTab;
      return { ...previous, tabs, fileState: previous.activeTabId === tab.id ? toFileState(tabs[index]) : previous.fileState };
    });
  }, []);

  const activateTab = (tabId: string) => {
    setViewerState(prev => {
      const targetTab = prev.tabs.find(tab => tab.id === tabId);
      if (!targetTab || prev.activeTabId === tabId) return prev;
      return { ...prev, activeTabId: tabId, fileState: toFileState(targetTab) };
    });
  };

  const setFileUrl = (
    url: string | null,
    fileName: string | null,
    fileType: FileViewerFileType | null,
    nodeId?: number | null,
    options?: FileViewerOpenOptions,
  ) => {
    if (!url) {
      setViewerState(prev => ({
        ...prev,
        activeTabId: null,
        fileState: defaultFileViewerState,
      }));
      return;
    }

    const tabId = resolveFileTabId(url, nodeId);
    const currentTab = tabsRef.current.find(tab => tab.id === tabId);
    // A bare URL change on the active resource is a refresh. Navigating back to
    // a background tab with a newly signed link must leave its live viewer alone.
    const refreshActive = !options && viewerState.activeTabId === tabId && currentTab?.fileUrl !== url;
    if (!refreshActive && libraryId && nodeId && currentTab?.libraryId === libraryId && currentTab.nodeId === nodeId
      && fileType && currentTab.fileType === fileType && canResumeTab(currentTab, url, options)) {
      activateTab(tabId);
      return;
    }
    const replaceTabId = options?.replaceTabId && !localEditPending(options.replaceTabId) ? options.replaceTabId : null;
    const videoTransition = fileType === 'video' && replaceTabId && replaceTabId !== tabId
      && typeof options?.videoTransitionRatio === 'number' && Number.isFinite(options.videoTransitionRatio)
      ? { id: crypto.randomUUID(), ratio: Math.min(Math.max(options.videoTransitionRatio, 0), 1) }
      : undefined;
    const association = viewerAccountScope && libraryId && nodeId
      ? readViewerAssociation(viewerAccountScope, libraryId, { fileName, fileType, libraryId, nodeId }) : undefined;
    const requestedViewerId = isViewerContributionId(options?.viewerId) ? options.viewerId : currentTab?.viewerId ?? association;
    const defaultId = defaultViewerId({ fileType, fileName });
    const changesViewer = currentTab && (currentTab.viewerId ?? defaultViewerId(currentTab)) !== (requestedViewerId ?? defaultId);
    const changesVideoSource = currentTab?.fileType === 'video' && fileType === 'video' && !sameVideoSource(currentTab, options);
    if ((changesViewer || changesVideoSource) && currentTab?.libraryId) {
      viewerSessionRegistry.captureAndDetachTab(currentTab.libraryId, tabId);
      releaseMediaForTab(tabId);
    }
    if (replaceTabId && replaceTabId !== tabId) {
      releaseMediaForTab(replaceTabId);
    }
    setViewerState(prev => {
      const replacingTab = replaceTabId
        ? prev.tabs.find(tab => tab.id === replaceTabId) || null
        : null;
      const existingTab = prev.tabs.find(tab => tab.id === tabId);
      const baseTab = replacingTab ?? existingTab;
      const videoSubtitleSources = normalizeVideoSubtitleSources(options?.videoSubtitleSources);
      const videoPlaylist = normalizeVideoPlaylist(options?.videoPlaylist);
      const returnTarget = normalizeFileViewerReturnTarget(options?.returnTarget);
      const hasContentRevision = Boolean(
        options && Object.prototype.hasOwnProperty.call(options, 'contentRevision'),
      );
      const nextViewerId = isViewerContributionId(options?.viewerId) ? options.viewerId : existingTab?.viewerId ?? association;
      const generationChanged = existingTab && (existingTab.viewerId ?? defaultViewerId(existingTab)) !== (nextViewerId ?? defaultId);
      const nextTab: FileViewerTab = {
        id: tabId,
        libraryId: normalizePositiveId(libraryId),
        nodeId: nodeId ?? null,
        fileUrl: url,
        fileName,
        fileType,
        viewerId: nextViewerId,
        viewerGeneration: (baseTab?.viewerGeneration ?? 0) + (generationChanged || changesVideoSource ? 1 : 0),
        tabTypeLabel: options?.tabTypeLabel ?? null,
        returnTarget,
        videoMediaNodeId: fileType === 'video' ? normalizePositiveId(options?.videoMediaNodeId) ?? undefined : undefined,
        videoCoverNodeId: fileType === 'video' ? normalizePositiveId(options?.videoCoverNodeId) ?? undefined : undefined,
        videoSubtitleSources,
        videoPlaylist,
        videoAutoPlay: Boolean(options?.videoAutoPlay),
        videoTransition,
        loading: false,
        reloadToken: baseTab?.reloadToken ?? 0,
        contentRevision: hasContentRevision
          ? normalizeContentRevision(options?.contentRevision)
          : normalizeContentRevision(existingTab?.contentRevision),
      };
      const existingIndex = prev.tabs.findIndex(tab => tab.id === tabId);
      const nextTabs = [...prev.tabs];
      const replaceIndex = replaceTabId ? prev.tabs.findIndex(tab => tab.id === replaceTabId) : -1;
      if (replaceIndex >= 0) {
        const withoutTargetDuplicate = nextTabs.filter((tab, index) => (
          index === replaceIndex || tab.id !== tabId
        ));
        const nextReplaceIndex = withoutTargetDuplicate.findIndex(tab => tab.id === replaceTabId);
        withoutTargetDuplicate[nextReplaceIndex] = {
          ...nextTab,
          loading: replacingTab?.loading ?? existingTab?.loading ?? false,
          reloadToken: replacingTab?.reloadToken ?? existingTab?.reloadToken ?? 0,
        };
        const activeTab = withoutTargetDuplicate[nextReplaceIndex] ?? nextTab;
        return {
          ...prev,
          tabs: withoutTargetDuplicate,
          activeTabId: tabId,
          fileState: toFileState(activeTab),
        };
      }
      if (existingIndex >= 0) {
        nextTabs[existingIndex] = {
          ...nextTab,
          // 切换来源时不沿用旧的返回目标。
          returnTarget,
          // loading 由 setLoading 统一维护，防止打开同 tab 时闪烁。
          loading: existingTab?.loading ?? false,
          reloadToken: existingTab?.reloadToken ?? 0,
        };
      } else {
        nextTabs.push(nextTab);
      }
      const activeTab = nextTabs.find(tab => tab.id === tabId) ?? nextTab;
      return {
        ...prev,
        tabs: nextTabs,
        activeTabId: tabId,
        fileState: toFileState(activeTab),
      };
    });
    const scope = libraryWindowScope(viewerAccountScope, API_CONFIG.BASE_URL, libraryId);
    if (scope && nodeId && Number.isSafeInteger(nodeId) && nodeId > 0 && options?.recordRecent !== false) {
      void recordRecentFileOpen(scope, nodeId).catch(error => runtimeLogger.warn('记录最近打开失败', error));
    }
  };

  const setLoading = (loading: boolean, targetId?: string) => {
    setViewerState(prev => {
      const id = targetId ?? prev.activeTabId;
      if (!id) {
        return {
          ...prev,
          fileState: { ...prev.fileState, loading },
        };
      }

      const nextTabs = prev.tabs.map(tab => (
        tab.id === id
          ? { ...tab, loading }
          : tab
      ));
      const activeTab = nextTabs.find(tab => tab.id === prev.activeTabId) || null;
      return {
        ...prev,
        tabs: nextTabs,
        fileState: toFileState(activeTab),
      };
    });
  };

  const updateFileTabResource = React.useCallback((
    tabId: string,
    update: FileViewerTabResourceUpdate,
  ) => {
    setViewerState(prev => {
      const result = updateExistingFileViewerTabResource(prev.tabs, tabId, update);
      if (!result) return prev;
      return {
        ...prev,
        tabs: result.tabs,
        fileState: prev.activeTabId === tabId
          ? toFileState(result.updatedTab)
          : prev.fileState,
      };
    });
  }, []);

  const closingViewer = (tab: FileViewerTab | undefined) => {
    if (!tab) return { viewerKind: null };
    const live = viewerSessionRegistry.getLiveRetentionProjections().find(item => item.libraryId === tab.libraryId && item.tabId === tab.id);
    if (live) return { viewerKind: live.viewerKind, viewerId: live.viewerId };
    const { selected } = resolveViewerContribution(tab, tab.viewerId);
    return { viewerKind: selected?.id === defaultViewerId(tab) ? selected.fileTypes[0] : tab.fileType, viewerId: selected?.id };
  };

  const closeTab = (tabId: string) => afterLocalEdits([tabId], () => {
    releaseMediaForTab(tabId);
    const tab = viewerState.tabs.find(item => item.id === tabId);
    disposeViewerSessionOnClose({
      accountScope: viewerAccountScope,
      libraryId: tab?.libraryId ?? null,
      nodeId: tab?.nodeId ?? null,
      ...closingViewer(tab),
    });
    setViewerState(prev => closeTabInState(prev, tabId));
  });

  const closeTabByNodeId = (nodeId: number) => {
    const targetIds = viewerState.tabs
      .filter(tab => tab.nodeId === nodeId)
      .map(tab => tab.id);
    if (targetIds.length === 0) return;
    // 副作用必须在 setState 外执行——updater 必须保持纯函数，否则 StrictMode 双调用会重复 release。
    targetIds.forEach(releaseMediaForTab);
    viewerState.tabs
      .filter(tab => targetIds.includes(tab.id))
      .forEach((tab) => disposeViewerSessionOnClose({
        accountScope: viewerAccountScope,
        libraryId: tab.libraryId,
        nodeId: tab.nodeId,
        ...closingViewer(tab),
      }));
    setViewerState(prev => targetIds.reduce((state, tabId) => closeTabInState(state, tabId), prev));
  };

  const closeDeletedNodeRef = React.useRef(closeTabByNodeId);
  closeDeletedNodeRef.current = closeTabByNodeId;
  useEffect(() => subscribeLibraryFilesDeleted(event => {
    if (event.accountScope !== viewerAccountScope || event.backendScope !== API_CONFIG.BASE_URL || event.libraryId !== libraryId) return;
    event.nodeIds.forEach(nodeId => closeDeletedNodeRef.current(nodeId));
  }), [libraryId, viewerAccountScope]);

  useEffect(() => watchDirectoryViewerChanges(viewerAccountScope, libraryId, {
    tabs: () => tabsRef.current,
    refresh: parentIds => {
      setViewerState(previous => {
        let changed = false;
        const tabs = previous.tabs.map(tab => {
          if (tab.libraryId !== libraryId || !tab.nodeId || !parentIds.has(tab.nodeId) || !isDirectoryViewer(tab)) return tab;
          changed = true;
          return { ...tab, reloadToken: (tab.reloadToken ?? 0) + 1 };
        });
        return changed
          ? { ...previous, tabs, fileState: toFileState(tabs.find(tab => tab.id === previous.activeTabId) ?? null) }
          : previous;
      });
    },
    replace: (target, preview) => {
      if (!preview) {
        // Plain folders and empty video folders have no standalone viewer.
        closeDeletedNodeRef.current(target.nodeId!);
        return;
      }
      viewerSessionRegistry.captureAndDetachTab(target.libraryId!, target.id);
      releaseMediaForTab(target.id);
      setViewerState(previous => {
        const index = previous.tabs.findIndex(item => item.id === target.id && item.libraryId === target.libraryId);
        if (index < 0) return previous;
        const tabs = [...previous.tabs];
        const current = tabs[index];
        tabs[index] = {
          id: current.id, libraryId: current.libraryId, nodeId: current.nodeId, fileName: current.fileName,
          returnTarget: current.returnTarget, ...preview, loading: false, contentRevision: null,
          videoAutoPlay: false, viewerGeneration: (current.viewerGeneration ?? 0) + 1,
          reloadToken: (current.reloadToken ?? 0) + 1,
        };
        return { ...previous, tabs, fileState: previous.activeTabId === current.id ? toFileState(tabs[index]) : previous.fileState };
      });
    },
  }), [libraryId, viewerAccountScope, releaseMediaForTab]);

  const selectViewer = React.useCallback((tabId: string, viewerId: string, remember = false) => {
    const tab = tabsRef.current.find(item => item.id === tabId);
    const contribution = viewerRegistry.get(viewerId);
    if (!tab || !contribution || !viewerMatches(contribution, tab)) throw new Error('Viewer unavailable');
    const changesViewer = (tab.viewerId ?? defaultViewerId(tab)) !== viewerId;
    const captured = changesViewer && tab.libraryId ? viewerSessionRegistry.captureTab(tab.libraryId, tabId) : [];
    if (remember) {
      if (!viewerAccountScope || !tab.libraryId || !tab.nodeId) throw new Error('No library scope');
      saveViewerAssociation(viewerAccountScope, tab.libraryId, tab, viewerId);
    }
    if (!changesViewer) return;
    viewerSessionRegistry.detachCapturedInstances(captured);
    releaseMediaForTab(tabId);
    setViewerState(previous => {
      const tabs = previous.tabs.map(item => item.id === tabId ? { ...item, viewerId, viewerGeneration: (item.viewerGeneration ?? 0) + 1 } : item);
      return { ...previous, tabs, fileState: toFileState(tabs.find(item => item.id === previous.activeTabId) ?? null) };
    });
  }, [releaseMediaForTab, viewerAccountScope]);

  const reloadActiveTab = (targetId?: string) => {
    const activeId = targetId ?? viewerState.activeTabId;
    if (!activeId) return;
    afterLocalEdits([activeId], () => {
      reloadTab(activeId);
    });
  };

  const reloadTab = (activeId: string) => {
    setViewerState(prev => {
      const nextTabs = prev.tabs.map(tab => (
        tab.id === activeId
          ? { ...tab, reloadToken: (tab.reloadToken ?? 0) + 1 }
          : tab
      ));
      const activeTab = nextTabs.find(tab => tab.id === activeId) || null;
      if (!activeTab) {
        return prev;
      }
      return {
        ...prev,
        tabs: nextTabs,
        fileState: activeId === prev.activeTabId ? toFileState(activeTab) : prev.fileState,
      };
    });
  };

  const commitTabOrder = React.useCallback((contentIds: readonly string[]) => {
    setViewerState(prev => {
      const tabs = orderFileTabs(prev.tabs, contentIds);
      return tabs === prev.tabs ? prev : { ...prev, tabs };
    });
  }, []);

  const reorderTabs = (draggedTabId: string, targetTabId: string, position: 'before' | 'after') => {
    setViewerState(prev => reorderTabsInState(prev, draggedTabId, targetTabId, position));
  };

  React.useEffect(() => {
    if (cacheKey === activeCacheKeyRef.current) return;
    activeCacheKeyRef.current = cacheKey;
    skipPersistRef.current = true;
    if (!cacheKey) {
      setViewerState(defaultFileViewerStoreState);
      return;
    }
    setViewerState(normalizeStoreState(getFileViewerStateCache<FileViewerStoreState>(cacheKey), libraryId));
  }, [cacheKey, libraryId]);

  React.useEffect(() => {
    if (!cacheKey) return;
    if (isDisposingLibraryWorkspace(libraryId)) return;
    if (skipPersistRef.current) {
      skipPersistRef.current = false;
      return;
    }
    setFileViewerStateCache<FileViewerStoreState>(cacheKey, viewerState);
  }, [cacheKey, libraryId, viewerState]);

  const consumeVideoTransition = React.useCallback((tabId: string, transitionId: string) => {
    setViewerState(previous => {
      const index = previous.tabs.findIndex(tab => tab.id === tabId && tab.videoTransition?.id === transitionId);
      if (index < 0) return previous;
      const tabs = [...previous.tabs];
      const tab = { ...tabs[index] };
      delete tab.videoTransition;
      tabs[index] = tab;
      return { ...previous, tabs };
    });
  }, []);

  return (
    <FileViewerContext.Provider
      value={{
        fileState: viewerState.fileState,
        tabs: viewerState.tabs,
        activeTabId: viewerState.activeTabId,
        setFileUrl,
        updateFileTabResource,
        setLoading,
        activateTab,
        closeTab,
        releaseTransferredTab: id => {
          releaseMediaForTab(id);
          setViewerState(previous => closeTabInState(previous, id));
        },
        closeTabByNodeId,
        reloadActiveTab,
        selectViewer,
        consumeVideoTransition,
        onViewerReclaimed,
        reorderTabs,
        commitTabOrder,
      }}
    >
      {children}
    </FileViewerContext.Provider>
  );
};
