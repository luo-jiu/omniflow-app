import { useEffect } from 'react';
import { useBrowserMemorySaver, useBrowserTransferBufferStore } from '@/features/tab-memory-saver/preferences';
import { visibleWorkspaceContentIds, type WorkspaceTabLayout } from '@/features/workspace-tabs/layout';

// Subscribe outside React rendering so a slider drag doesn't redraw the entire library.
export function useSyncBrowserTransferBuffer() {
  const { readLimitMiB, subscribe } = useBrowserTransferBufferStore();
  useEffect(() => {
    const bridge = window.electronEmbeddedBrowser;
    if (!bridge?.setTransferBufferMiB) return;
    let applied: number | null | undefined;
    const sync = () => {
      const current = readLimitMiB();
      if (applied === current) return;
      applied = current;
      void bridge.setTransferBufferMiB(current).catch(() => {
        // A window transfer may briefly detach its host. Retry on the next focus or preference change.
        if (applied === current) applied = undefined;
      });
    };
    sync();
    const unsubscribe = subscribe(sync);
    window.addEventListener('focus', sync);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', sync);
    };
  }, [readLimitMiB, subscribe]);
}

// A native view can be detached briefly for a dialog or a window transfer.
// Keep the selection in every visible tab strip protected during that gap.
export function useBrowserMemoryPolicy(layout: WorkspaceTabLayout, mainVisible: boolean) {
  useSyncBrowserTransferBuffer();
  const { settings } = useBrowserMemorySaver();
  useEffect(() => {
    const bridge = window.electronEmbeddedBrowser;
    if (!bridge?.setMemorySaver) return;
    void bridge.setMemorySaver(settings, Array.from(visibleWorkspaceContentIds(layout, mainVisible))).catch(() => {
      // The host can already be gone during a workspace transition.
    });
  }, [layout, mainVisible, settings]);
}
