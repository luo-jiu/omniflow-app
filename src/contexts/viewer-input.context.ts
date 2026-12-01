import { createContext, useContext } from 'react';

interface ViewerInputScope {
  window: Window | null;
  windowId: string;
  focused: boolean;
}

export const ViewerInputContext = createContext<ViewerInputScope | null>(null);

export function useWorkspaceViewerInput(): ViewerInputScope {
  const value = useContext(ViewerInputContext);
  return value ?? { window: typeof window === 'undefined' ? null : window, windowId: 'main', focused: true };
}
