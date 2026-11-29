import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext, type WorkspaceFileLabelPicker } from '@/contexts/library-workspace-controls.context';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { getFileLabelPresetAction } from '@/shared/file-label-presets';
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

function mountMenu(fileLabelPicker?: WorkspaceFileLabelPicker) {
  let menu!: ReturnType<typeof useAudioCardMenu>;
  let view!: TestRenderer.ReactTestRenderer;
  const onPlaybackChange = vi.fn();
  const resourceScope = {};
  function Probe({ enabled = true }: { enabled?: boolean }) {
    menu = useAudioCardMenu({ enabled, resourceScope, libraryId: 3, isPlaying: () => true, onPlaybackChange });
    return null;
  }
  const render = (enabled = true) => <LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker }}>
    <Probe enabled={enabled} />
  </LibraryWorkspaceControlsContext.Provider>;
  act(() => { view = TestRenderer.create(render()); });
  return {
    get fallback() { return menu.fallback; },
    onPlaybackChange,
    open: (trigger = event) => act(() => menu.open(trigger, card)),
    deactivate: () => act(() => view.update(render(false))),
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

  it('labels the song row in native and fallback menus and ignores a late reply', async () => {
    const openPicker = vi.fn();
    const menu = mountMenu({ libraryId: 3, open: openPicker });
    const native = nextNativeSelection();
    menu.open();
    expect(mocks.openNativeMenu).toHaveBeenLastCalledWith(expect.objectContaining({
      items: expect.arrayContaining([expect.objectContaining({ key: 'file-labels', label: '标签…', actionIcon: 'file-labels' })]),
    }));
    expect(openPicker).not.toHaveBeenCalled();
    await native.select('file-labels');
    expect(openPicker).toHaveBeenLastCalledWith(card.id, card.title);
    expect(mocks.fetchNodeDetailById).not.toHaveBeenCalled();

    menu.open();
    const action = menu.fallback?.items.find(item => item.key === 'file-labels');
    if (!action || !('onClick' in action)) throw new Error('Missing fallback file label action');
    await act(async () => { action.onClick?.(); });
    expect(openPicker).toHaveBeenCalledTimes(2);
    expect(openPicker).toHaveBeenLastCalledWith(card.id, card.title);

    const stale = nextNativeSelection();
    menu.open();
    menu.deactivate();
    await stale.select('file-labels');
    expect(stale.cancel).toHaveBeenCalledOnce();
    expect(openPicker).toHaveBeenCalledTimes(2);
    menu.unmount();
  });

  it('anchors More at its button and applies native palette colors to the song row', async () => {
    const togglePreset = vi.fn();
    const menu = mountMenu({
      libraryId: 3,
      open: vi.fn(),
      getCheckedPresets: () => ['red'],
      togglePreset,
    });
    const session = nextNativeSelection();
    menu.open({
      ...event,
      type: 'click',
      currentTarget: { getBoundingClientRect: () => ({ left: 62, bottom: 86 }) },
    } as unknown as React.MouseEvent);
    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      x: 62,
      y: 86,
      items: expect.arrayContaining([
        { key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: ['red'] },
      ]),
    }));
    await session.select(getFileLabelPresetAction('blue'));
    expect(togglePreset).toHaveBeenCalledWith(card.id, 'blue');
    menu.unmount();
  });
});
