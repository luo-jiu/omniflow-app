import { useContext, useMemo, type ReactNode } from 'react';
import { FileViewerContext, resolveFileTabId, type FileViewerContextType } from '@/contexts/file-viewer.context';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { useFileViewer } from '@/hooks/useFileViewer';
import { WorkspaceSurface, type WorkspaceSurfaces } from './workspace-surfaces';
import { WorkspaceViewerInputProvider } from './viewer-input-scope';
import type { WorkspaceBackdropTarget } from './WorkspaceBackdrop';

export function WorkspaceContent({ id, windowId, host, focused, surfaces, toolbar, backdrop, immersiveViewers, routeOpen, children }: {
  id: string; windowId: string; host: Window; focused: boolean; surfaces: WorkspaceSurfaces;
  backdrop?: WorkspaceBackdropTarget | null;
  immersiveViewers?: boolean;
  toolbar: HTMLDivElement | null;
  routeOpen: (id: string, win: string, replaceId?: string | null, mode?: 'focus-existing') => string;
  children: ReactNode;
}) {
  const workspace = useContext(LibraryWorkspaceControlsContext);
  const controls = useMemo(() => ({
    ...workspace, workspaceWindowId: windowId, archiveViewToolbarHost: toolbar,
    workspaceBackdropHost: immersiveViewers ? backdrop?.element : undefined,
    setWorkspaceBackground: backdrop?.setBackground,
    playbackMeterRef: windowId === 'main' ? workspace.playbackMeterRef : undefined,
    setVideoWideMode: windowId === 'main' ? workspace.setVideoWideMode : undefined,
  }), [workspace, windowId, toolbar, backdrop, immersiveViewers]);
  const viewer = useFileViewer();
  const scoped = useMemo<FileViewerContextType>(() => {
    const tab = viewer.tabs.find(item => item.id === id);
    return {
      ...viewer,
      activeTabId: tab ? id : viewer.activeTabId,
      fileState: tab ?? viewer.fileState,
      activateTab(tabId) {
        routeOpen(tabId, windowId, undefined, 'focus-existing');
        viewer.activateTab(tabId);
      },
      setFileUrl(url, name, type, nodeId, options) {
        if (url) routeOpen(resolveFileTabId(url, nodeId), windowId, options?.replaceTabId, 'focus-existing');
        viewer.setFileUrl(url, name, type, nodeId, options);
      },
      reloadActiveTab: () => viewer.reloadActiveTab(id),
      setLoading: value => viewer.setLoading(value, id),
    };
  }, [viewer, id, routeOpen, windowId]);
  return <WorkspaceSurface id={id} host={host} surfaces={surfaces}>
    <WorkspaceViewerInputProvider window={host} windowId={windowId} tabId={id} focused={focused}>
      <FileViewerContext.Provider value={scoped}>
        <LibraryWorkspaceControlsContext.Provider value={controls}>{children}</LibraryWorkspaceControlsContext.Provider>
      </FileViewerContext.Provider>
    </WorkspaceViewerInputProvider>
  </WorkspaceSurface>;
}
