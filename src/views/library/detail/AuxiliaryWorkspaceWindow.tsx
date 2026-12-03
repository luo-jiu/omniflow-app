import { useCallback } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { workspaceToolbarSurfaceStyles } from '@/components/ui/workspace-toolbar-styles';
import { useI18n } from '@/shared/i18n/react';
import { WorkspaceRail, WorkspaceWindowBody, type WorkspaceWindowProps } from '@/features/workspace-tabs/WorkspaceWindowView';
import { ContentToolbar } from './layout-styles';

export const AuxiliaryWindowShell = styled.div`
  ${workspaceToolbarSurfaceStyles}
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
  onRefresh?: () => void;
  onReturn?: () => void;
  returnToGallery?: boolean;
  onToolbar: (id: string, node: HTMLDivElement | null) => void;
}) {
  const { t } = useI18n();
  const { onToolbar, windowId } = props;
  const toolbarRef = useCallback((node: HTMLDivElement | null) => onToolbar(windowId, node), [windowId, onToolbar]);
  const backLabel = t(props.returnToGallery ? 'shell.workspace.returnGallery' : 'shell.workspace.returnParent');
  const refreshLabel = t('shell.workspace.refreshTab');
  return createPortal(<AuxiliaryWindowShell data-workspace-window={props.windowId}>
    <ContentToolbar className="primary-content-toolbar" role="toolbar" aria-label={t('shell.workspace.toolbar')}>
      {props.onReturn && <div className="toolbar-left">
        <button type="button" className="toolbar-action-btn" title={backLabel} aria-label={backLabel} onClick={props.onReturn}>
          <OutlineIcon name="back" />
        </button>
      </div>}
      <div className="toolbar-spacer" />
      <div className="toolbar-right">
        <div className="workspace-view-toolbar-host" ref={toolbarRef}/>
        <button type="button" className="toolbar-action-btn" title={refreshLabel} aria-label={refreshLabel} disabled={!props.onRefresh} onClick={props.onRefresh}>
          <OutlineIcon name="refresh" />
        </button>
      </div>
    </ContentToolbar>
    <div className="workspace-body">
      <div className="workspace-view"><WorkspaceRail {...props} /><WorkspaceWindowBody {...props} /></div>
    </div>
  </AuxiliaryWindowShell>, props.target.document.body);
}
