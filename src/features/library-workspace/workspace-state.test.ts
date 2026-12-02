import { describe, expect, it } from 'vitest';
import { createDefaultLibraryDetailWorkspaceState, normalizeLibraryDetailWorkspaceState } from './workspace-state';

describe('library landing page', () => {
  const initial = createDefaultLibraryDetailWorkspaceState();

  it('starts in the file workspace and restores it when the previous page has no lasting tab', () => {
    expect(initial.workspaceDisplayMode).toBe('file-viewer');
    for (const workspaceDisplayMode of ['system', 'browser'] as const) {
      expect(normalizeLibraryDetailWorkspaceState({ ...initial, workspaceDisplayMode }).workspaceDisplayMode).toBe('file-viewer');
    }
  });

  it('restores an explicitly selected Agent or tools workspace', () => {
    for (const workspaceDisplayMode of ['search-home', 'tools'] as const) {
      expect(normalizeLibraryDetailWorkspaceState({ ...initial, workspaceDisplayMode }).workspaceDisplayMode).toBe(workspaceDisplayMode);
    }
  });
});
