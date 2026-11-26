import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import type { AudioArchiveCard } from './audio-viewer-content';
import { useAudioCardMenu } from './use-audio-card-menu';

const mocks = vi.hoisted(() => ({
  openNativeMenu: vi.fn(),
  fetchNodeDetailById: vi.fn(),
  getFileLink: vi.fn(),
  pickDownloadDirectoryFromDesktop: vi.fn(),
  downloadUrlToDesktopPath: vi.fn(),
  showNodeProperties: vi.fn(),
  locateNodeInDirectoryTree: vi.fn(),
}));

vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: mocks.fetchNodeDetailById,
  getFileLink: mocks.getFileLink,
}));
vi.mock('@/features/file-explorer/services/desktop-download.api', () => ({
  pickDownloadDirectoryFromDesktop: mocks.pickDownloadDirectoryFromDesktop,
  downloadUrlToDesktopPath: mocks.downloadUrlToDesktopPath,
}));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: mocks.showNodeProperties }),
}));
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ locateNodeInDirectoryTree: mocks.locateNodeInDirectoryTree }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { success: vi.fn(), error: vi.fn() } }));

const card: AudioArchiveCard = {
  id: 10, mediaNodeId: 12, title: '歌曲目录', sortOrder: 0, coverNodeId: null, coverUrl: null, subtitleCount: 1,
};
const event = {
  type: 'contextmenu', clientX: 21, clientY: 34, preventDefault: vi.fn(), stopPropagation: vi.fn(),
} as unknown as React.MouseEvent;

function mountMenu() {
  let menu!: ReturnType<typeof useAudioCardMenu>;
  let view!: TestRenderer.ReactTestRenderer;
  const onPlaybackChange = vi.fn();
  const resourceScope = {};
  function Probe({ enabled = true }: { enabled?: boolean }) {
    menu = useAudioCardMenu({ enabled, resourceScope, libraryId: 3, isPlaying: () => true, onPlaybackChange });
    return null;
  }
  act(() => { view = TestRenderer.create(<Probe />); });
  return {
    onPlaybackChange,
    open: () => act(() => menu.open(event, card)),
    deactivate: () => act(() => view.update(<Probe enabled={false} />)),
    unmount: () => act(() => view.unmount()),
  };
}

function nextNativeSelection() {
  let resolve!: (result: NativeDirectoryMenuResult) => void;
  const result = new Promise<NativeDirectoryMenuResult>(finish => { resolve = finish; });
  const cancel = vi.fn().mockResolvedValue(true);
  mocks.openNativeMenu.mockReturnValueOnce({ result, cancel });
  return { cancel, select: (key: string) => act(async () => { resolve({ type: 'action', key }); }) };
}

beforeEach(() => vi.resetAllMocks());

describe('music row context menu', () => {
  it('downloads the actual audio file and locates the corresponding archive row', async () => {
    const menu = mountMenu();
    const download = nextNativeSelection();
    mocks.fetchNodeDetailById.mockResolvedValue({ id: 12, libraryId: 3, type: 'file', name: '原始音轨', ext: 'flac' });
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ directoryPath: '/downloads' });
    mocks.getFileLink.mockResolvedValue('https://test.invalid/song');
    menu.open();
    await download.select('download');
    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      x: 21, y: 34, items: expect.arrayContaining([{ key: 'pause', label: '暂停' }]),
    }));
    expect(mocks.getFileLink).toHaveBeenCalledWith(12, 3);
    expect(mocks.downloadUrlToDesktopPath).toHaveBeenCalledWith('https://test.invalid/song', '/downloads', '原始音轨.flac');

    const locate = nextNativeSelection();
    menu.open();
    await locate.select('locate');
    expect(mocks.locateNodeInDirectoryTree).toHaveBeenCalledWith({ libraryId: 3, nodeId: 10 });
    menu.unmount();
  });

  it('cancels and ignores a pending playback action when the tab is hidden', async () => {
    const menu = mountMenu();
    const session = nextNativeSelection();
    menu.open();
    menu.deactivate();
    await session.select('pause');
    expect(session.cancel).toHaveBeenCalledOnce();
    expect(menu.onPlaybackChange).not.toHaveBeenCalled();
    menu.unmount();
  });
});
