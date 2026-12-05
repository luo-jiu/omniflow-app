import { useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ConfigProvider } from '@douyinfe/semi-ui';
import { BrowserFeedbackContext, defaultBrowserFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { trackToolScrollPositions } from './tool-scroll-positions';
import { lazyWorkspaceView } from '@/features/library-workspace/lazy-workspace-view';
import {
  getRetainedToolWorkspaces, subscribeToolWorkspaces, ToolSession, ToolSessionContext, type ToolWorkspaceBinding,
} from './retained-workspace-store';

const RetainedToolContent = lazyWorkspaceView(() => import('./RetainedToolContent'));

export function ToolWorkspaceOutlet({ session, visible, ...props }: ToolWorkspaceBinding['props'] & {
  session: ToolSession; visible: boolean; onRefreshDirectory?: (id: number) => Promise<void> | void;
}) {
  const controls = useContext(LibraryWorkspaceControlsContext);
  const feedback = useContext(BrowserFeedbackContext);
  const ref = useRef<HTMLDivElement>(null);
  const { rootNodeId, selectedTreeNode, selectedNodeIds, pluginCommandRequest, onRefreshDirectory } = props;
  useLayoutEffect(() => session.connectDirectory(onRefreshDirectory), [session, onRefreshDirectory]);
  useLayoutEffect(() => {
    const host = ref.current;
    if (visible && host) session.bind({
      host, controls, feedback, props: { rootNodeId, selectedTreeNode, selectedNodeIds, pluginCommandRequest },
    });
  }, [session, visible, controls, feedback, rootNodeId, selectedTreeNode, selectedNodeIds, pluginCommandRequest]);
  useLayoutEffect(() => {
    const host = ref.current;
    return () => { if (host) session.unbind(host); };
  }, [session, visible]);
  return visible ? <div ref={ref} className="workspace-pane active" /> : null;
}

function RetainedToolInstance({ session }: { session: ToolSession }) {
  useSyncExternalStore(subscribeToolWorkspaces, session.getRevision);
  const binding = session.binding;
  const [container] = useState(() => (binding?.host.ownerDocument ?? document).createElement('div'));
  const positions = useRef<ReturnType<typeof trackToolScrollPositions>>();
  useLayoutEffect(() => {
    const scroll = trackToolScrollPositions(container);
    positions.current = scroll;
    return () => { scroll.dispose(); positions.current = undefined; };
  }, [container]);
  const host = binding?.host;
  useLayoutEffect(() => {
    if (!host) return;
    container.style.cssText = 'display:flex; flex:1; min-width:0; min-height:0';
    host.append(container);
    positions.current?.restore();
    return () => { container.remove(); };
  }, [container, host]);

  const tools = <ToolSessionContext.Provider value={session}>
    <WorkspaceVisibilityContext.Provider value={Boolean(binding)}>
      <LibraryWorkspaceControlsContext.Provider value={binding?.controls ?? {}}>
        <RetainedToolContent session={session} binding={binding} />
      </LibraryWorkspaceControlsContext.Provider>
    </WorkspaceVisibilityContext.Provider>
  </ToolSessionContext.Provider>;
  return createPortal(<ConfigProvider getPopupContainer={() => container.ownerDocument.body}>
    <BrowserFeedbackContext.Provider value={binding?.feedback ?? defaultBrowserFeedback}>{tools}</BrowserFeedbackContext.Provider>
  </ConfigProvider>, container);
}

export function RetainedToolWorkspaces() {
  const sessions = useSyncExternalStore(subscribeToolWorkspaces, getRetainedToolWorkspaces);
  return <>{sessions.map(session => <RetainedToolInstance key={session.instanceId} session={session} />)}</>;
}
