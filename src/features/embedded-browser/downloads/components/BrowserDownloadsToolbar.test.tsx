import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrowserDownloadsOverlayResult } from '@/service/overlay/types';
import type { BrowserDownloadItem } from '../types';
import { BrowserDownloadsToolbar } from './BrowserDownloadsToolbar';

const { open, openChild } = vi.hoisted(() => ({ open: vi.fn(), openChild: vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
vi.mock('@/service/overlay/overlay.api', () => ({ openOverlaySession: open, openWorkspaceDownloadsOverlay: openChild }));

function download(receivedBytes: number): BrowserDownloadItem {
  return { status: 'downloading', download: {
    downloadId: 'a', fileName: 'a.mp4', state: 'progress', url: 'https://media.test',
    receivedBytes, totalBytes: 100,
  } };
}

function pendingOverlay() {
  let resolve!: (result: BrowserDownloadsOverlayResult) => void;
  const result = new Promise<BrowserDownloadsOverlayResult>(done => { resolve = done; });
  return { resolve, result, updateProps: vi.fn().mockResolvedValue(true), cancel: vi.fn().mockResolvedValue(true) };
}

let view: ReactTestRenderer;
const button = { getBoundingClientRect: () => ({ right: 900, bottom: 40 }), closest: () => null, focus: vi.fn() };
beforeEach(() => {
  vi.stubGlobal('window', { electronOverlay: {}, innerWidth: 1000, innerHeight: 600, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  open.mockReset();
  openChild.mockReset();
});
afterEach(() => { act(() => view.unmount()); vi.unstubAllGlobals(); });

it('updates the open bubble during a transfer and opens a fresh one when the picker returns', async () => {
  const first = pendingOverlay(), second = pendingOverlay();
  open.mockReturnValueOnce(first).mockReturnValueOnce(second);
  const action = vi.fn(() => true);
  const render = (bytes: number, picking: boolean) => <BrowserDownloadsToolbar items={[download(bytes)]} picking={picking} onAction={action} />;
  act(() => { view = create(render(10, false), { createNodeMock: () => button }); });
  act(() => view.root.findByType('button').props.onClick());
  act(() => view.update(render(70, false)));
  expect(open).toHaveBeenCalledTimes(1);
  expect(first.updateProps).toHaveBeenLastCalledWith(expect.objectContaining({
    items: [expect.objectContaining({ id: 'a', receivedBytes: 70 })],
  }));
  await act(async () => first.resolve({ type: 'action', action: 'choose-directory', downloadId: 'a' }));
  expect(action).toHaveBeenCalledWith('choose-directory', 'a');
  act(() => view.update(render(70, true)));
  expect(view.root.findByType('button').props['aria-expanded']).toBe(false);
  act(() => view.update(render(90, false)));
  expect(open).toHaveBeenCalledTimes(2);
  await act(async () => second.resolve({ type: 'cancel' }));
  expect(view.root.findByType('button').props['aria-expanded']).toBe(false);
  expect(button.focus).toHaveBeenCalled();
});

it('cancels on leaving the toolbar and ignores an action from the old window', async () => {
  const session = pendingOverlay();
  open.mockReturnValue(session);
  const action = vi.fn();
  act(() => { view = create(<BrowserDownloadsToolbar items={[download(20)]} picking={false} onAction={action} />,
    { createNodeMock: () => button }); });
  act(() => view.root.findByType('button').props.onClick());
  act(() => view.update(<></>));
  expect(session.cancel).toHaveBeenCalledOnce();
  await act(async () => session.resolve({ type: 'action', action: 'discard', downloadId: 'a' }));
  expect(action).not.toHaveBeenCalled();
});

it('keeps an auxiliary download bubble on its physical window and anchors to its viewport', () => {
  const host = { windowId: 'child-a', libraryId: 3 };
  const session = pendingOverlay();
  openChild.mockReturnValue(session);
  const childWindow = Object.assign(new EventTarget(), { innerWidth: 600, innerHeight: 400 });
  const childButton = { ...button, ownerDocument: { defaultView: childWindow },
    getBoundingClientRect: () => ({ right: 480, bottom: 48 }) };
  act(() => { view = create(<BrowserDownloadsToolbar host={host} items={[]} picking={false} onAction={() => false} />,
    { createNodeMock: () => childButton }); });
  act(() => view.root.findByType('button').props.onClick());
  expect(openChild).toHaveBeenCalledWith(host, expect.objectContaining({ anchor: { rightFraction: 0.8, bottomFraction: 0.12 } }));
  expect(open).not.toHaveBeenCalled();
  act(() => view.update(<></>));
  expect(session.cancel).toHaveBeenCalledOnce();
});
