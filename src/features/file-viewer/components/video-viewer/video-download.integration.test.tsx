import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { extendVideoCollectionPlaylist } from '@/features/file-viewer/services/video-collection-playlist';
import VideoViewer from './index';

const mocks = vi.hoisted(() => ({
  openNativeMenu: vi.fn(),
  setFileUrl: vi.fn(),
  getFileLink: vi.fn(async (id: number) => `https://test.invalid/${id}`),
  save: vi.fn(),
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchArchiveCardsPage: async () => ({
    items: [
      { id: 81, name: '嵌套合集', cardKind: 'collection' },
      { id: 82, mediaNodeId: 23, name: '下一集', cardKind: 'media' },
    ],
    offset: 1, total: 3, hasMore: false,
  }),
  fetchNodeDetailById: async (id: number) => ({ id, libraryId: 3, type: 'file', name: `source-${id}`, ext: 'mp4' }),
  getFileLink: mocks.getFileLink,
}));
vi.mock('@/features/file-explorer/services/desktop-download.api', () => ({
  pickDownloadDirectoryFromDesktop: async () => ({ directoryPath: '/downloads' }),
  downloadUrlToDesktopPath: mocks.save,
}));
vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ setFileUrl: mocks.setFileUrl }) }));
vi.mock('@/features/file-viewer/services/global-video-elements', () => ({
  getGlobalVideoElement: () => Object.assign(new EventTarget(), {
    paused: true, getAttribute: () => 'https://test.invalid/video', duration: 0,
  }),
}));
vi.mock('@/features/file-viewer/services/floating-video.service', () => {
  const idle = { key: null };
  return { floatingVideoService: {
    subscribe: () => () => undefined, getState: () => idle, retainsPlaybackSource: () => false,
    updatePresentation: vi.fn(), detachTrackActions: vi.fn(),
  } };
});
vi.mock('@/features/file-viewer/session', () => {
  const session = { capture: vi.fn(), notifyRetentionChanged: vi.fn(), waitForInitialRestore: async () => 'none' };
  return { useViewerSession: () => session };
});
vi.mock('@douyinfe/semi-ui', () => ({
  Button: () => null, Popover: () => null, Spin: () => null, Toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('./VideoSubtitlePanel', () => ({ default: () => null }));

let viewer: TestRenderer.ReactTestRenderer;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('HTMLMediaElement', { HAVE_METADATA: 1 });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, requestAnimationFrame: () => 1, cancelAnimationFrame: vi.fn(),
  }));
  mocks.openNativeMenu.mockReturnValue({
    result: Promise.resolve({ type: 'action', key: 'download' }), cancel: vi.fn(),
  });
});
afterEach(() => {
  act(() => viewer?.unmount());
  vi.unstubAllGlobals();
});

it('downloads the file behind the video frame and an unplayed episode, never their enclosing folders', async () => {
  const playlist = await extendVideoCollectionPlaylist({
    id: 'collection', title: '合集', source: { kind: 'video_archive_collection', nodeId: 80, libraryId: 3 },
    items: [{ nodeId: 22, libraryId: 3, title: '首集' }], hasMore: true,
  }, () => true);
  await act(async () => {
    viewer = TestRenderer.create(
      <VideoViewer tabId="download" active libraryId={3} accountScope={null} contentRevision={null}
        nodeId={83} mediaNodeId={22} url="https://test.invalid/video" playlist={playlist} />,
    );
  });
  const event = { clientX: 16, clientY: 36, preventDefault: vi.fn(), stopPropagation: vi.fn() };
  const frame = viewer.root.find(node => node.type === 'div' && node.props.className?.trim() === 'video-element-host');
  await act(async () => frame.props.onContextMenu(event));
  act(() => viewer.root.findByProps({ 'aria-label': '播放列表' }).props.onClick());
  const episode = viewer.root.findByProps({ title: '下一集' });
  await act(async () => episode.props.onContextMenu(event));
  expect(mocks.getFileLink.mock.calls).toEqual([[22, 3], [23, 3]]);
  expect(mocks.save.mock.calls).toEqual([
    ['https://test.invalid/22', '/downloads', 'source-22.mp4'],
    ['https://test.invalid/23', '/downloads', 'source-23.mp4'],
  ]);
  expect(mocks.setFileUrl).not.toHaveBeenCalled();
});
