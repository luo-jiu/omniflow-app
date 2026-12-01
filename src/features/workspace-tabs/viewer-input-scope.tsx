import { useMemo, type ReactNode } from 'react';
import { ViewerInputContext } from '@/contexts/viewer-input.context';

export function WorkspaceViewerInputProvider({
  window: host, windowId = 'main', focused, children,
}: { window: Window | null; windowId?: string; focused: boolean; children: ReactNode }) {
  const value = useMemo(() => ({ window: host, windowId, focused }), [host, windowId, focused]);
  return <ViewerInputContext.Provider value={value}>{children}</ViewerInputContext.Provider>;
}
