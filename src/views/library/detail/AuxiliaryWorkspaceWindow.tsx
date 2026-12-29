import { useCallback, useContext, useLayoutEffect, type PropsWithChildren } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { applyThemeView, cancelThemeTransition } from '@/features/appearance/theme-dom';
import { useI18n } from '@/shared/i18n/react';
import { WorkspaceRail, WorkspaceWindowBody, type WorkspaceWindowProps } from '@/features/workspace-tabs/WorkspaceWindowView';
import { WorkspaceBackdrop, type WorkspaceBackdropTarget } from '@/features/workspace-tabs/WorkspaceBackdrop';
import { ContentBody, ContentToolbar, WorkspaceContentSurface } from './layout-styles';

const FileWindowFrame = styled.div`
  position: fixed;
  inset: 0;
`;

const AuxiliaryFrame = styled(WorkspaceContentSurface)`
  position: fixed;
  inset: 0;
  color: var(--app-text);
  .primary-content-toolbar { padding-left: 84px; -webkit-app-region: drag; }
  .primary-content-toolbar button, .workspace-view-toolbar-host { -webkit-app-region: no-drag; }
  html:is([data-platform="windows"], [data-platform="linux"]) & .primary-content-toolbar { padding-left: 8px; padding-right: 140px; }
  html[data-window-fullscreen="true"] & .primary-content-toolbar { padding-left: 6px; padding-right: 8px; }
`;

export function AuxiliaryWindowShell({ target, windowId, children }: PropsWithChildren<{ target: Window; windowId: string }>) {
  const view = useContext(AppearanceViewContext);
  const body = target.document.body;
  // Mirroring attributes copies the final palette, but color registration and animation are per document.
  useLayoutEffect(() => { if (view) applyThemeView(view, body); }, [view, body]);
  useLayoutEffect(() => () => cancelThemeTransition(body), [body]);
  return <AuxiliaryFrame data-shell-part="content" data-workspace-window={windowId}>{children}</AuxiliaryFrame>;
}

export default function AuxiliaryWorkspaceWindow(props: WorkspaceWindowProps & {
  target: Window;
  onReturn?: () => void;
  returnToGallery?: boolean;
  returnToMarks?: boolean;
  registerBackdrop: (id: string, target: WorkspaceBackdropTarget | null) => void;
  onToolbar: (id: string, node: HTMLDivElement | null) => void;
}) {
  const { t } = useI18n();
  const { onToolbar, windowId } = props;
  const toolbarRef = useCallback((node: HTMLDivElement | null) => onToolbar(windowId, node), [windowId, onToolbar]);
  const backLabel = t(props.returnToMarks ? 'marks.back' : props.returnToGallery ? 'shell.workspace.returnGallery' : 'shell.workspace.returnParent');
  return createPortal(<FileWindowFrame data-shell-part="frame">
    <WorkspaceBackdrop windowId={windowId} register={props.registerBackdrop} />
    <AuxiliaryWindowShell target={props.target} windowId={props.windowId}>
      <ContentToolbar className="primary-content-toolbar" role="toolbar" aria-label={t('shell.workspace.toolbar')}>
        {props.onReturn && <div className="toolbar-left">
          <button type="button" className="toolbar-action-btn" title={backLabel} aria-label={backLabel} onClick={props.onReturn}>
            <OutlineIcon name="back" />
          </button>
        </div>}
        <div className="toolbar-spacer" />
        <div className="toolbar-right">
          <div className="workspace-view-toolbar-host" ref={toolbarRef}/>
        </div>
      </ContentToolbar>
      <WorkspaceRail {...props} />
      <ContentBody>
        <div className="workspace-pane active">
          <WorkspaceWindowBody {...props} />
        </div>
      </ContentBody>
    </AuxiliaryWindowShell>
  </FileWindowFrame>, props.target.document.body);
}
