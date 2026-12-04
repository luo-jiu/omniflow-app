import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import BrowserToolbarActions from './BrowserToolbarActions';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';

afterEach(() => vi.unstubAllGlobals());

it('opens once from the final toolbar button and routes a native selection to its own window', async () => {
  let complete!: (result: NativeDirectoryMenuResult) => void;
  const open = vi.fn(() => new Promise<NativeDirectoryMenuResult>(resolve => { complete = resolve; }));
  const cancel = vi.fn(async () => true);
  vi.stubGlobal('window', { electronEmbeddedBrowser: { toolbarMenu: { open, cancel } } });
  const history = vi.fn(), settings = vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<BrowserToolbarActions tab={null} workspaceWindowId="child-a" bookmark={{ matched: false, bookmark: null }}
      onBookmark={vi.fn()} onDownloadButton={vi.fn()} captureVisible={false} onToggleCapture={vi.fn()}
      onHistory={history} onSettings={settings} />);
  });
  const more = renderer.root.findByProps({ 'data-browser-toolbar-more': '' });
  expect(renderer.root.findAllByType('button').at(-1)).toBe(more);
  expect(more.props['aria-haspopup']).toBe('menu');
  expect(more.props['aria-label']).toBeTruthy();
  const button = { getBoundingClientRect: () => ({ left: 135, bottom: 41 }), focus: vi.fn() };
  act(() => {
    more.props.onKeyDown({ key: 'ArrowDown', currentTarget: button, nativeEvent: {}, preventDefault: vi.fn() });
    more.props.onClick({ currentTarget: button });
  });
  expect(more.props['aria-expanded']).toBe(true);
  expect(open).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledWith({ requestId: expect.any(String), x: 135, y: 41, workspaceWindowId: 'child-a' });
  await act(async () => complete({ type: 'action', key: 'history' }));
  expect(history).toHaveBeenCalledOnce();
  expect(more.props['aria-expanded']).toBe(false);
  act(() => more.props.onClick({ currentTarget: button }));
  await act(async () => complete({ type: 'action', key: 'settings' }));
  expect(settings).toHaveBeenCalledOnce();
  act(() => more.props.onClick({ currentTarget: button }));
  act(() => renderer.unmount());
  expect(cancel).toHaveBeenCalledOnce();
  await act(async () => complete({ type: 'action', key: 'settings' }));
  expect(settings).toHaveBeenCalledOnce();
});
