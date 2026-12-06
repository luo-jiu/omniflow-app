import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection';

export type CapturePanelSession = {
  view: 'resources' | 'buffered' | 'downloads';
  selected: string[];
  expanded: string[];
  previewId: string | null;
  hlsSelections: Map<string, HlsMediaSelection>;
  playerChoice?: { scope: string; id: number };
  showOptions: boolean;
  filterEnabled: boolean;
  extensionFilterIds: string[];
  scrollTop: number;
  sections: Map<string, { scope: string; collapsed: boolean; page: number }>;
};

const panels = new Map<string, { owner: string; libraryId: number; panel: CapturePanelSession }>();

export function getCapturePanelSession(tabId: string | null, libraryId?: number, owner?: string | null): CapturePanelSession {
  const existing = tabId ? panels.get(tabId) : undefined;
  if (existing && existing.libraryId === libraryId && existing.owner === owner) return existing.panel;
  const panel: CapturePanelSession = {
    view: 'resources', selected: [], expanded: [], previewId: null, hlsSelections: new Map(),
    showOptions: false, filterEnabled: false, extensionFilterIds: [], scrollTop: 0, sections: new Map(),
  };
  if (tabId && libraryId && owner) panels.set(tabId, { owner, libraryId, panel });
  return panel;
}

export function forgetCapturePanelTab(tabId: string) {
  panels.delete(tabId);
}

export function releaseCapturePanelSessions(libraryId?: number) {
  for (const [tabId, entry] of panels) {
    if (libraryId === undefined || entry.libraryId === libraryId) panels.delete(tabId);
  }
}
