import { useEffect } from 'react';
import { useBrowserMemorySaver } from '@/features/tab-memory-saver/preferences';
import { visibleWorkspaceContentIds, type WorkspaceTabLayout } from '@/features/workspace-tabs/layout';

// A native view can be detached briefly for a dialog or a window transfer.
// Keep the selection in every visible tab strip protected during that gap.
export function useBrowserMemoryPolicy(layout: WorkspaceTabLayout, mainVisible: boolean) {
  const { settings } = useBrowserMemorySaver();
  useEffect(() => {
    const bridge = window.electronEmbeddedBrowser;
    if (!bridge?.setMemorySaver) return;
    void bridge.setMemorySaver(settings, Array.from(visibleWorkspaceContentIds(layout, mainVisible))).catch(() => {
      // The host can already be gone during a workspace transition.
    });
  }, [layout, mainVisible, settings]);
}
