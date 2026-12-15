import React, { FC, ReactNode } from "react";
import MainWrapper from "./style.ts";
import { useFileViewer } from "@/hooks/useFileViewer";
import WelcomeView from "@/features/file-viewer/components/welcome-view";
import { FileTabViewer } from '@/features/file-viewer/components/file-dispatcher/FileTabViewer';
import FileTabsBar from "./FileTabsBar";
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { useRetainedViewers } from '@/features/file-viewer/session/use-retained-viewers';

interface IProps {
  children?: ReactNode;
  hideTabsBar?: boolean;
  workspaceActive?: boolean;
  presentation?: {
    visible: ReadonlySet<string>;
    render: (tabId: string, viewer: React.ReactNode) => React.ReactNode;
  };
}

/**
 * 主工作区容器
 * 负责在“欢迎页”和“文件预览页”之间切换
 */
const AppMain: FC<IProps> = ({ hideTabsBar = false, workspaceActive = true, presentation }) => {
  const { fileState, tabs, activeTabId, activateTab, closeTab, reorderTabs, selectViewer, updateFileTabResource, onViewerReclaimed } = useFileViewer();
  const accountScope = useViewerAccountScope();
  const singlePane = React.useMemo(() => new Set(workspaceActive && activeTabId ? [activeTabId] : []),
    [activeTabId, workspaceActive]);
  const visible = presentation?.visible ?? singlePane;
  const keepAliveTabs = useRetainedViewers(tabs, visible, onViewerReclaimed);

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
    const isActive = visible.has(tab.id);
    const viewer = <FileTabViewer
      key={`${tab.id}:${tab.reloadToken ?? 0}:${tab.viewerGeneration ?? 0}`}
      active={isActive} accountScope={accountScope} tab={tab}
      selectViewer={selectViewer} updateFileTabResource={updateFileTabResource}
    />;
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
