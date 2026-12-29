import { useMemo, type ReactNode } from 'react';
import { ViewerInputContext } from '@/contexts/viewer-input.context';

export function WorkspaceViewerInputProvider({
  window: host, windowId = 'main', tabId, focused, children,
}: { window: Window | null; windowId?: string; tabId?: string; focused: boolean; children: ReactNode }) {
  const value = useMemo(() => ({ window: host, windowId, tabId, focused }), [host, windowId, tabId, focused]);
  return <ViewerInputContext.Provider value={value}>{children}</ViewerInputContext.Provider>;
}
