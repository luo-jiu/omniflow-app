import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { LOCAL_PREVIEW_PREFIX } from '@/features/file-viewer/services/local-preview';
import { I18nProvider } from '@/shared/i18n/react';
import FileTabsBar, { ExtraTabIcon, FileTabIcon } from './FileTabsBar';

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

it('updates the system tooltip and local fallback icon name when the language changes', () => {
  const local = { ...fileTab, fileUrl: LOCAL_PREVIEW_PREFIX + '7', fileName: '未命名.unknownfileext' };
  const extra = { id: 'system:settings', title: '设置', active: false, onActivate: vi.fn(), onClose: vi.fn() };
  const render = (locale: 'en-US' | 'zh-CN') => (
    <I18nProvider locale={locale}>
      <FileTabIcon tab={local} />
      <ExtraTabIcon tab={extra} />
    </I18nProvider>
  );
  let view!: TestRenderer.ReactTestRenderer;
  act(() => { view = TestRenderer.create(render('zh-CN')); });
  try {
    expect(view.root.findByType('svg').props['aria-label']).toBe('未知文件类型');
    expect(view.root.findAllByProps({ title: '系统' }).length).toBeGreaterThan(0);
    act(() => view.update(render('en-US')));
    expect(view.root.findByType('svg').props['aria-label']).toBe('Unknown file type');
    expect(view.root.findAllByProps({ title: 'System' }).length).toBeGreaterThan(0);
  } finally {
    act(() => view.unmount());
  }
});

it('updates a renamed label tab in place and uses the same swatch in the overflow menu', () => {
  const scrollTo = vi.fn();
  const viewport = { clientWidth: 160, scrollWidth: 360, scrollLeft: 0, scrollTo, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const frameCallbacks: FrameRequestCallback[] = [];
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout: vi.fn(() => 1),
    clearTimeout: vi.fn(),
    requestAnimationFrame: (callback: FrameRequestCallback) => frameCallbacks.push(callback),
    cancelAnimationFrame: vi.fn(),
  });
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });

  const labelId = 'file-label:17';
  const settings = { id: 'system:settings', title: '设置', active: false, onActivate: vi.fn(), onClose: vi.fn() };
  const onLabelClose = vi.fn();
  const onLabelActivate = vi.fn();
  const onFileAction = vi.fn();
  const render = (title: string, color: string, showLabel = true) => {
    const label = {
      id: labelId,
      title,
      icon: <FileLabelSwatch color={color} />,
      compactIcon: true,
      active: true,
      onActivate: onLabelActivate,
      onClose: onLabelClose,
    };
    return <FileTabsBar
      tabs={[]}
      extraTabs={showLabel ? [settings, label] : [settings]}
      activeTabId={null}
      onActivate={onFileAction}
      onClose={onFileAction}
      onReorder={onFileAction}
    />;
  };

  let labelWidth = 88;
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(render('红色', '#FF5E63'), {
      createNodeMock: ({ type, props }) => {
        if (props['data-file-tab-id'] === labelId) return { offsetLeft: 92, get offsetWidth() { return labelWidth; } };
        if (props['data-file-tab-id'] === settings.id) return { offsetLeft: 0, offsetWidth: 88 };
        if (props.className === 'tabs-top-scroll') return { scrollLeft: 0 };
        return type === 'div' ? viewport : null;
      },
    });
  });

  const tab = (id: string) => view.root.find(node => node.type === 'div' && node.props['data-file-tab-id'] === id);
  const swatch = (container: TestRenderer.ReactTestInstance, color: string) => container.findAll(node => (
    node.type === 'span' && node.props.style?.['--file-label-fill'] === color && node.props['aria-hidden'] === 'true'
  ));
  const runFrames = () => act(() => frameCallbacks.splice(0).forEach(callback => callback(0)));

  try {
    expect(tab(labelId).props['aria-label']).toBe('红色');
    expect(swatch(tab(labelId), '#FF5E63').map(node => node.props.style)).toEqual([
      expect.objectContaining({ width: 12, height: 12 }),
    ]);
    expect(tab(settings.id).findAllByProps({ title: '系统' })).toHaveLength(0);
    runFrames();
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 70, behavior: 'smooth' });

    const longTitle = '这是一个很长的自定义文件标签名称';
    labelWidth = 178;
    act(() => view.update(render(longTitle, '#3885DB')));
    runFrames();
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 92, behavior: 'smooth' });
    expect(tab(labelId).props['aria-label']).toBe(longTitle);
    expect(swatch(tab(labelId), '#FF5E63')).toHaveLength(0);
    expect(swatch(tab(labelId), '#3885DB')).toHaveLength(1);

    act(() => view.root.find(node => node.type === 'button' && node.props['aria-label'] === '更多标签').props.onClick());
    expect(swatch(view.root, '#3885DB')).toHaveLength(2);
    expect(view.root.findAll(node => node.type === 'span' && node.props.title === longTitle)).toHaveLength(1);

    const close = () => tab(labelId).find(node => node.type === 'button' && node.props['aria-label'] === '关闭标签');
    act(() => {
      close().props.onClick({ stopPropagation: vi.fn() });
      view.update(render(longTitle, '#3885DB', false));
    });
    expect(onLabelClose).toHaveBeenCalledOnce();
    expect(onFileAction).not.toHaveBeenCalled();
    expect(close().props.disabled).toBe(true);

    act(() => view.update(render('橙色', '#FF9F45')));
    expect(tab(labelId).props['aria-label']).toBe('橙色');
    expect(close().props.disabled).toBe(false);
    expect(swatch(tab(labelId), '#FF9F45')).toHaveLength(1);
    expect(swatch(tab(labelId), '#3885DB')).toHaveLength(0);
  } finally {
    act(() => view.unmount());
  }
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
