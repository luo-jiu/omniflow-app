import { createContext, useContext } from 'react';

interface ViewerInputScope {
  window: Window | null;
  windowId: string;
  tabId?: string;
  focused: boolean;
}

export const ViewerInputContext = createContext<ViewerInputScope | null>(null);

export function useWorkspaceViewerInput(): ViewerInputScope {
  const value = useContext(ViewerInputContext);
  return value ?? { window: typeof window === 'undefined' ? null : window, windowId: 'main', focused: true };
}

// The portal preserves its DOM nodes when moving between documents. Observers
// must follow the window that runs layout, even if the ref itself never changes.
export function useViewerLayoutWindow() {
  return useWorkspaceViewerInput().window?.document?.defaultView ?? globalThis;
}
