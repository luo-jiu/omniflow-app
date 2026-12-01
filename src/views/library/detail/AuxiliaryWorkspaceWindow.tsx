import { useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { WorkspaceRail, WorkspaceWindowBody, type WorkspaceWindowProps } from '@/features/workspace-tabs/WorkspaceWindowView';
import { ContentToolbar, SidebarCollapseIcon } from './layout-styles';

const Shell = styled.div`
  position: fixed; inset: 0; display: flex; flex-direction: column;
  color: var(--app-text); background: var(--app-bg); overflow: hidden;
  .primary-content-toolbar { padding-left: 84px; -webkit-app-region: drag; }
  .primary-content-toolbar button, .workspace-view-toolbar-host { -webkit-app-region: no-drag; }
  html:is([data-platform="windows"], [data-platform="linux"]) & .primary-content-toolbar { padding-left: 8px; padding-right: 140px; }
  html[data-window-fullscreen="true"] & .primary-content-toolbar { padding-left: 6px; padding-right: 8px; }
  .workspace-body { flex: 1; display: flex; min-width: 0; min-height: 0; }
  .workspace-view { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
`;

export default function AuxiliaryWorkspaceWindow(props: WorkspaceWindowProps & {
  target: Window;
  onShowDirectory: () => void;
  onPrimaryMode: (mode: 'agent' | 'tools' | 'browser') => void;
  onRefresh?: () => void;
  onReturn?: () => void;
  onToolbar: (id: string, node: HTMLDivElement | null) => void;
}) {
  const { onToolbar, windowId } = props;
  const toolbarRef = useCallback((node: HTMLDivElement | null) => onToolbar(windowId, node), [windowId, onToolbar]);
  const toolbar = (label: string, icon: ReactNode, click?: () => void) =>
    <button type="button" className="toolbar-action-btn" title={label} aria-label={label} disabled={!click} onClick={click}>{icon}</button>;
  return createPortal(<Shell data-workspace-window={props.windowId}>
    <ContentToolbar className="primary-content-toolbar" role="toolbar" aria-label="工作区工具">
      <div className="toolbar-left">
        {toolbar('在主窗口查看目录树', <SidebarCollapseIcon />, props.onShowDirectory)}
        {toolbar('在主窗口打开 Agent', <OutlineIcon name="agent" />, () => props.onPrimaryMode('agent'))}
        {toolbar(props.onReturn ? '返回上一级' : '文件工作区', <OutlineIcon name={props.onReturn ? 'back' : 'folder'} selected />, props.onReturn ?? (() => props.target.focus()))}
        {toolbar('在主窗口打开工具区', <OutlineIcon name="tools" />, () => props.onPrimaryMode('tools'))}
        {toolbar('在主窗口打开内置浏览器', <OutlineIcon name="browser" />, () => props.onPrimaryMode('browser'))}
      </div>
      <div className="toolbar-right">
        <div className="workspace-view-toolbar-host" ref={toolbarRef}/>
        {toolbar('刷新当前标签页', <OutlineIcon name="refresh" />, props.onRefresh)}
      </div>
    </ContentToolbar>
    <div className="workspace-body">
      <div className="workspace-view"><WorkspaceRail {...props} /><WorkspaceWindowBody {...props} /></div>
    </div>
  </Shell>, props.target.document.body);
}
