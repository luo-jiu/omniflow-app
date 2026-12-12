import React, { FC, ReactNode } from "react";
import MainWrapper from "./style.ts";
import { useFileViewer } from "@/hooks/useFileViewer";
import WelcomeView from "@/features/file-viewer/components/welcome-view";
import FileDispatcher from "@/features/file-viewer/components/file-dispatcher";
import FileTabsBar from "./FileTabsBar";
import { useAuth } from '@/hooks/useAuth';
import {
  buildViewerHotRetentionCandidates,
  createUserViewerAccountScope,
  DEFAULT_VIEWER_HOT_RETENTION_BUDGET,
  planViewerHotRetention,
  prepareViewerHotEvictions,
  VIEWER_HOT_RETENTION_ENFORCEMENT_ENABLED,
  ViewerHotAccessOrderOwner,
  viewerSessionRegistry,
} from '@/features/file-viewer/session';

interface IProps {
  children?: ReactNode;
  hideTabsBar?: boolean;
  workspaceActive?: boolean;
  presentation?: {
    visible: ReadonlySet<string>;
    render: (tabId: string, viewer: React.ReactNode) => React.ReactNode;
  };
}

const subscribeViewerHotRetention = (listener: () => void) => (
  viewerSessionRegistry.subscribeRetention(listener)
);

const getViewerHotRetentionRevision = () => viewerSessionRegistry.getRetentionRevision();

/**
 * 主工作区容器
 * 负责在“欢迎页”和“文件预览页”之间切换
 */
const AppMain: FC<IProps> = ({ hideTabsBar = false, workspaceActive = true, presentation }) => {
  const { fileState, tabs, activeTabId, activateTab, closeTab, reorderTabs, selectViewer } = useFileViewer();
  const { user } = useAuth();
  const hotRetentionRevision = React.useSyncExternalStore(
    subscribeViewerHotRetention,
    getViewerHotRetentionRevision,
    getViewerHotRetentionRevision,
  );
  const accountScope = React.useMemo(
    () => createUserViewerAccountScope(Number(user?.id)),
    [user?.id],
  );
  const hotAccessOrderOwnerRef = React.useRef<ViewerHotAccessOrderOwner | null>(null);
  if (hotAccessOrderOwnerRef.current === null) {
    hotAccessOrderOwnerRef.current = new ViewerHotAccessOrderOwner();
  }
  const [keepAliveTabIds, setKeepAliveTabIds] = React.useState<string[]>(() => (
    activeTabId ? [activeTabId] : []
  ));

  const tabMap = React.useMemo(() => {
    return new Map(tabs.map((tab) => [tab.id, tab]));
  }, [tabs]);

  React.useEffect(() => {
    hotAccessOrderOwnerRef.current?.retain(tabs.map(tab => tab.id));
  }, [tabs]);

  React.useEffect(() => {
    if (workspaceActive && activeTabId) {
      hotAccessOrderOwnerRef.current?.touch(activeTabId);
    }
  }, [activeTabId, workspaceActive]);

  React.useEffect(() => {
    setKeepAliveTabIds((prev) => {
      const survived = prev.filter((tabId) => tabMap.has(tabId));
      const wanted = presentation?.visible ?? (activeTabId ? [activeTabId] : []);
      for (const id of wanted) if (tabMap.has(id) && !survived.includes(id)) survived.push(id);
      return survived.length === prev.length && survived.every((id, i) => id === prev[i]) ? prev : survived;
    });
  }, [activeTabId, tabMap, presentation?.visible]);

  const keepAliveTabs = React.useMemo(() => {
    const cached = keepAliveTabIds
      .map((tabId) => tabMap.get(tabId))
      .filter((tab): tab is NonNullable<typeof tab> => Boolean(tab));
    const wanted = presentation?.visible ?? (activeTabId ? [activeTabId] : []);
    const retained = new Set(cached.map(tab => tab.id));
    for (const id of wanted) {
      const tab = tabMap.get(id);
      if (tab && !retained.has(id)) cached.push(tab);
    }
    return cached;
  }, [activeTabId, keepAliveTabIds, presentation?.visible, tabMap]);

  React.useEffect(() => {
    if (!VIEWER_HOT_RETENTION_ENFORCEMENT_ENABLED || !workspaceActive) return;
    const accessOrders = new Map(
      hotAccessOrderOwnerRef.current
        ?.snapshot(keepAliveTabs.map(tab => tab.id))
        .map(item => [item.tabId, item.lastAccessOrder])
      ?? [],
    );
    const liveProjections = viewerSessionRegistry.getLiveRetentionProjections();
    const tabProjections = keepAliveTabs.map(tab => ({
      active: presentation ? presentation.visible.has(tab.id) : tab.id === activeTabId,
      lastAccessOrder: accessOrders.get(tab.id) ?? null,
      libraryId: tab.libraryId,
      tabId: tab.id,
      viewerKind: tab.fileType,
      viewerId: liveProjections.find(item => item.libraryId === tab.libraryId && item.tabId === tab.id)?.viewerId,
    }));
    const candidates = buildViewerHotRetentionCandidates(
      tabProjections,
      liveProjections,
    );
    const plan = planViewerHotRetention(candidates, DEFAULT_VIEWER_HOT_RETENTION_BUDGET);
    if (plan.evictions.length === 0) return;
    const prepared = prepareViewerHotEvictions(
      plan.evictions,
      tabProjections,
      target => viewerSessionRegistry.prepareLiveInstanceForHotEviction(target),
      target => viewerSessionRegistry.hasRestorableSnapshotForHotEviction(target),
    );
    if (prepared.evictedTabIds.length === 0) return;
    const evictedTabIds = new Set(prepared.evictedTabIds);
    setKeepAliveTabIds(prev => prev.filter(tabId => !evictedTabIds.has(tabId)));
  }, [activeTabId, hotRetentionRevision, keepAliveTabs, presentation, workspaceActive]);

  // 如果没有文件在查看，显示欢迎视图
  if (!presentation && !fileState.fileUrl && !fileState.loading) {
    return (
      <MainWrapper>
        {hideTabsBar ? null : (
          <FileTabsBar
            tabs={tabs}
            activeTabId={activeTabId}
            onActivate={activateTab}
            onClose={closeTab}
            onReorder={reorderTabs}
          />
        )}
        <div className="main-content">
          <WelcomeView />
        </div>
      </MainWrapper>
    );
  }

  const stages = keepAliveTabs.map(tab => {
    const isActive = presentation ? presentation.visible.has(tab.id) : workspaceActive && tab.id === activeTabId;
    const viewer = (
                <FileDispatcher
                  key={`${tab.id}:${tab.reloadToken ?? 0}:${tab.viewerGeneration ?? 0}`}
                  viewerId={tab.viewerId}
                  viewerGeneration={tab.viewerGeneration}
                  onSelectViewer={(id, remember) => selectViewer(tab.id, id, remember)}
                  nodeId={tab.nodeId}
                  accountScope={accountScope}
                  libraryId={tab.libraryId}
                  fileUrl={tab.fileUrl}
                  fileName={tab.fileName}
                  fileType={tab.fileType}
                  returnTarget={tab.returnTarget}
                  videoMediaNodeId={tab.videoMediaNodeId}
                  videoCoverNodeId={tab.videoCoverNodeId}
                  videoSubtitleSources={tab.videoSubtitleSources}
                  videoPlaylist={tab.videoPlaylist}
                  videoAutoPlay={tab.videoAutoPlay}
                  videoTransition={tab.videoTransition}
                  loading={tab.loading}
                  active={isActive}
                  reloadToken={tab.reloadToken ?? 0}
                  contentRevision={tab.contentRevision}
                  tabId={tab.id}
                />
    );
    if (presentation) return <React.Fragment key={tab.id}>{presentation.render(tab.id, viewer)}</React.Fragment>;
    return <div key={tab.id} className={`tab-stage ${isActive ? 'active' : 'inactive'}`}
      data-viewer-interaction-root aria-hidden={!isActive}>{viewer}</div>;
  });

  if (presentation) return <>{stages}</>;
  return <MainWrapper className="viewer-mode">
    {!hideTabsBar && <FileTabsBar tabs={tabs} activeTabId={activeTabId} onActivate={activateTab}
      onClose={closeTab} onReorder={reorderTabs} />}
    <div className="main-content"><div className="tab-stage-stack">{stages}</div></div>
  </MainWrapper>;
}

export default AppMain;
