import { describe, expect, it } from 'vitest';
import { createWorkspaceTabLayout, moveWorkspaceTab } from '@/features/workspace-tabs/layout';
import type { BrowserPageTabEvent } from '@/shared/browser-page-tab';
import { placeBrowserPageTab } from './browser-tabs';

const opened: Extract<BrowserPageTabEvent, { type: 'open' }> = {
  type: 'open', tabId: 'child', sourceTabId: 'source', url: 'https://example.test/new', background: false,
};

describe('page-created browser tabs', () => {
  it('places a foreground guest in the source tab’s current window and selects it', () => {
    const main = createWorkspaceTabLayout(['existing', 'source'], 'existing');
    const detached = moveWorkspaceTab(main, 'source', 'detached', null);
    const placement = placeBrowserPageTab(detached, opened)!;
    expect(placement.windowId).toBe('detached');
    expect(placement.layout.windows.main).toBe(detached.windows.main);
    expect(placement.layout.windows.detached.tabs.map(tab => tab.id)).toEqual(['source', 'child']);
    expect(placement.layout.windows.detached.activeId).toBe('child');
    expect(placement.tab).toMatchObject({ id: opened.tabId, kind: 'page', url: opened.url, titleSource: 'url' });
  });

  it('keeps the selected tab when a background guest opens from an inactive tab', () => {
    let layout = createWorkspaceTabLayout(['main', 'source', 'selected'], 'main');
    layout = moveWorkspaceTab(layout, 'source', 'detached', null);
    layout = moveWorkspaceTab(layout, 'selected', 'detached', null);
    const placement = placeBrowserPageTab(layout, { ...opened, background: true, url: 'about:blank' })!;
    expect(placement.layout.windows.detached.tabs.map(tab => tab.id)).toEqual(['source', 'selected', 'child']);
    expect(placement.layout.windows.detached.activeId).toBe('selected');
    expect(placement.layout.windows.main.activeId).toBe('main');
    expect(placement.tab.url).toBe('about:blank');
  });

  it('does not place a guest when its source is absent from the workspace', () => {
    const layout = createWorkspaceTabLayout(['unrelated']);
    expect(placeBrowserPageTab(layout, opened)).toBeNull();
  });
});
