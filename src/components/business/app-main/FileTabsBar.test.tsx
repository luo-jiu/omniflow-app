import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import FileTabsBar from './FileTabsBar';

const fileTab: FileViewerTab = {
  id: 'node:7',
  libraryId: 2,
  nodeId: 7,
  fileUrl: 'file',
  fileName: '文档.txt',
  fileType: 'text',
  loading: false,
  contentRevision: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('workspace tab right-click routing', () => {
  it('routes real tabs and blank space separately and ignores a collapsing tab hit', () => {
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
    });
    const onContextMenu = vi.fn();
    const extra = { id: 'system:settings', title: '设置', active: false, onActivate: vi.fn(), onClose: vi.fn() };

    function Harness() {
      const [tabs, setTabs] = React.useState([fileTab]);
      return <FileTabsBar
        tabs={tabs}
        extraTabs={[extra]}
        activeTabId={fileTab.id}
        onActivate={vi.fn()}
        onClose={() => setTabs([])}
        onReorder={vi.fn()}
        onContextMenu={onContextMenu}
      />;
    }

    let view: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(<Harness />, {
        createNodeMock: ({ props }) => props['data-file-tab-id'] === fileTab.id
          ? { getBoundingClientRect: () => ({ left: 10, right: 90, top: 10, bottom: 40 }) }
          : null,
      });
    });

    try {
      const tab = (id: string) => view.root.find(node => node.type === 'div' && node.props['data-file-tab-id'] === id);
      const target = {};
      const event = { target, currentTarget: target, clientY: 15, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      const buttonEvent = { ...event, clientX: 15 };
      tab(fileTab.id).props.onContextMenu(buttonEvent);
      expect(event.stopPropagation).toHaveBeenCalledOnce();
      expect(onContextMenu).toHaveBeenLastCalledWith(buttonEvent, { id: fileTab.id, kind: 'file', tab: fileTab });

      tab(extra.id).props.onContextMenu(buttonEvent);
      expect(onContextMenu).toHaveBeenLastCalledWith(buttonEvent, { id: extra.id, kind: 'extra', tab: extra });

      const blankStrip = () => view.root.find(node => (
        node.type === 'div' && node.props.onContextMenu && !node.props['data-file-tab-id']
      ));
      const blankEvent = { ...event, clientX: 200 };
      blankStrip().props.onContextMenu(blankEvent);
      expect(onContextMenu).toHaveBeenLastCalledWith(blankEvent, null);

      act(() => {
        tab(fileTab.id).find(node => node.type === 'button' && node.props['aria-label'] === '关闭标签')
          .props.onClick({ stopPropagation: vi.fn() });
      });
      onContextMenu.mockClear();
      blankStrip().props.onContextMenu(buttonEvent);
      expect(onContextMenu).not.toHaveBeenCalled();
      blankStrip().props.onContextMenu(blankEvent);
      expect(onContextMenu).toHaveBeenCalledWith(blankEvent, null);
    } finally {
      act(() => view.unmount());
    }
  });
});
