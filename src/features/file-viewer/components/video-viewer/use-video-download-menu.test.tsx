import type { MouseEvent } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { useVideoDownloadMenu } from './use-video-download-menu';

const mocks = vi.hoisted(() => ({ openNativeMenu: vi.fn(), download: vi.fn() }));
vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({ useLibraryDownload: () => mocks.download }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));

const event = { clientX: 10, clientY: 36, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as MouseEvent;
const item = { nodeId: 23, libraryId: 3, title: '下一集' };

function mount(mediaNodeId?: number) {
  let menu!: ReturnType<typeof useVideoDownloadMenu>;
  function Probe({ mediaId }: { mediaId?: number }) {
    menu = useVideoDownloadMenu({
      active: true, libraryId: 3, tabId: 'video-test', nodeId: 11, mediaNodeId: mediaId,
      contentRevision: null, reloadToken: 0,
    });
    return null;
  }
  const render = (id?: number) => <I18nProvider locale="en-US"><Probe mediaId={id} /></I18nProvider>;
  let viewer!: TestRenderer.ReactTestRenderer;
  act(() => { viewer = TestRenderer.create(render(mediaNodeId)); });
  return {
    get fallback() { return menu.fallback; },
    open: (target?: typeof item) => act(async () => menu.open(event, target)),
    switchVideo: () => act(() => viewer.update(render(24))),
    unmount: () => act(() => viewer.unmount()),
  };
}

beforeEach(() => vi.resetAllMocks());

describe('video download menu', () => {
  it.each([[22, 22], [undefined, 11]])('targets the playable video for media id %s', async (mediaId, expected) => {
    const menu = mount(mediaId);
    mocks.openNativeMenu.mockReturnValueOnce({
      result: Promise.resolve({ type: 'action', key: 'download' }), cancel: vi.fn(),
    });
    await menu.open();
    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ key: 'download', label: 'Download', actionIcon: 'download' }],
    }));
    expect(mocks.download).toHaveBeenCalledWith({ id: expected, type: 'file' });
    menu.unmount();
  });

  it('downloads only the selected episode and ignores foreign library entries', async () => {
    const menu = mount(22);
    await menu.open({ ...item, libraryId: 4 });
    expect(mocks.openNativeMenu).not.toHaveBeenCalled();
    await menu.open(item);
    const action = menu.fallback?.items[0];
    if (!action || !('onClick' in action)) throw new Error('Missing download action');
    await act(async () => { await action.onClick(); });
    expect(mocks.download).toHaveBeenCalledWith({ id: item.nodeId, type: 'file' });
    expect(mocks.download).toHaveBeenCalledTimes(1);
    menu.unmount();
  });

  it('discards a menu if playback switched to a different video', async () => {
    const menu = mount(22);
    await menu.open();
    const action = menu.fallback?.items[0];
    if (!action || !('onClick' in action)) throw new Error('Missing download action');
    menu.switchVideo();
    expect(menu.fallback).toBeNull();
    await act(async () => { await action.onClick(); });
    expect(mocks.download).not.toHaveBeenCalled();
    menu.unmount();
  });
});
