import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import BrowserToolbarActions from './BrowserToolbarActions';
import { BrowserBookmarkSavedSurface } from './BrowserBookmarkSavedSurface';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';

vi.mock('./BrowserBookmarkSavedSurface', () => ({ BrowserBookmarkSavedSurface: () => null }));

afterEach(() => vi.unstubAllGlobals());

it('opens once from the final toolbar button and routes a native selection to its own window', async () => {
  let complete!: (result: NativeDirectoryMenuResult) => void;
  const open = vi.fn(() => new Promise<NativeDirectoryMenuResult>(resolve => { complete = resolve; }));
  const cancel = vi.fn(async () => true);
  vi.stubGlobal('window', { electronEmbeddedBrowser: { toolbarMenu: { open, cancel } } });
  const history = vi.fn(), settings = vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<BrowserToolbarActions tab={null} host={{ windowId: 'child-a', libraryId: 2 }} bookmarks={[]} onMoveBookmark={vi.fn()} bookmark={{ matched: false, bookmark: null }}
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

it('moves only the newly created bookmark and ignores a save that finishes after navigation', async () => {
  const tab = { id: 'fixture-tab', title: 'Example', url: 'https://fixture.invalid/article' };
  const created: BrowserBookmarkItem = { id: 91, title: tab.title, kind: 'url', ownerUserId: 42, sortOrder: 0 };
  let finish!: (item: BrowserBookmarkItem) => void;
  const save = vi.fn(() => new Promise<BrowserBookmarkItem>(resolve => { finish = resolve; }));
  const move = vi.fn(async () => {});
  const show = (url: string) => <BrowserToolbarActions tab={{ ...tab, url }} bookmarks={[]} bookmark={{ matched: false }}
    onBookmark={save} onMoveBookmark={move} onDownloadButton={vi.fn()} captureVisible={false} onToggleCapture={vi.fn()}
    onHistory={vi.fn()} onSettings={vi.fn()} />;
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(show(tab.url), { createNodeMock: () => ({ focus: vi.fn() }) });
  });
  const star = () => view.root.findAllByType('button')[0];
  act(() => star().props.onClick());
  await act(async () => finish(created));
  act(() => view.root.findByType(BrowserBookmarkSavedSurface).props.onResult({ type: 'move', parentId: 83 }));
  expect(move).toHaveBeenCalledWith(91, 83);
  expect(view.root.findAllByType(BrowserBookmarkSavedSurface)).toHaveLength(0);
  act(() => star().props.onClick());
  act(() => view.update(show('https://fixture.invalid/next')));
  await act(async () => finish(created));
  expect(view.root.findAllByType(BrowserBookmarkSavedSurface)).toHaveLength(0);
  act(() => view.unmount());
});
