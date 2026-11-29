import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { buildBrowserDownloadsOverlayProps } from '../services/browser-downloads-overlay';
import type { BrowserDownloadItem } from '../types';
import { BrowserDownloadsPanel } from './BrowserDownloadsPanel';
import { BrowserDownloadsPopover } from './BrowserDownloadsPopover';

afterEach(() => vi.unstubAllGlobals());

it('anchors the overlay across zoom levels and projects display data without staged paths or signed URLs', () => {
  vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 500 });
  const download: BrowserDownloadItem = {
    status: 'pending',
    download: {
      downloadId: 'first', fileName: 'example.mp4', state: 'completed', tempPath: '/private/example.bin',
      receivedBytes: 128, totalBytes: 128, url: 'https://example.test/file?signature=private-token',
    },
  };
  const props = buildBrowserDownloadsOverlayProps([download], { right: 920, bottom: 42 });
  expect(props.anchor).toEqual({ rightFraction: 0.92, bottomFraction: 0.084 });
  expect(props.items[0]).toMatchObject({ id: 'first', sourceHost: 'example.test' });
  expect(JSON.stringify(props)).not.toMatch(/private|tempPath|signature/i);
});

it('resolves row actions by id and treats only outside clicks as dismissal', () => {
  const onResolve = vi.fn(), onCancel = vi.fn();
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<BrowserDownloadsPopover onResolve={onResolve} onCancel={onCancel}
      props={{ anchor: { rightFraction: 0.9, bottomFraction: 0.1 }, items: [] }} />);
  });
  const backdrop = view.root.findByProps({ role: 'presentation' });
  backdrop.props.onClick({ target: {}, currentTarget: backdrop });
  expect(onCancel).not.toHaveBeenCalled();
  view.root.findByType(BrowserDownloadsPanel).props.onChooseDirectory('second');
  expect(onResolve).toHaveBeenCalledWith({ type: 'action', action: 'choose-directory', downloadId: 'second' });
  backdrop.props.onClick({ target: backdrop, currentTarget: backdrop });
  expect(onCancel).toHaveBeenCalledOnce();
  act(() => view.unmount());
});
