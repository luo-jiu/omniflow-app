import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext, type WorkspaceFileLabelPicker } from '@/contexts/library-workspace-controls.context';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { getFileLabelPresetAction } from '@/shared/file-label-presets';
import type { AppLocale } from '@/shared/i18n/locale';
import { I18nProvider } from '@/shared/i18n/react';
import * as activityApi from '@/features/personal-activity/services/activity.api';
import * as activityStore from '@/features/personal-activity/services/activity-store';
import type { ActivitySummary } from '@/features/personal-activity/types';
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
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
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
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { success: mocks.toastSuccess, error: mocks.toastError } }));

const card: AudioArchiveCard = {
  id: 10, mediaNodeId: 12, title: '歌曲目录', sortOrder: 0, coverNodeId: null, coverUrl: null, subtitleCount: 1,
};
const event = {
  type: 'contextmenu', clientX: 21, clientY: 34, preventDefault: vi.fn(), stopPropagation: vi.fn(),
} as unknown as React.MouseEvent;

function mountMenu(fileLabelPicker?: WorkspaceFileLabelPicker, summaries?: ReadonlyMap<number, ActivitySummary>) {
  let menu!: ReturnType<typeof useAudioCardMenu>;
  let view!: TestRenderer.ReactTestRenderer;
  let locale: AppLocale = 'zh-CN';
  let playing = true;
  const onPlaybackChange = vi.fn();
  const resourceScope = {};
  function Probe({ enabled = true }: { enabled?: boolean }) {
    menu = useAudioCardMenu({ enabled, resourceScope, summaries, libraryId: 3, isPlaying: () => playing, onPlaybackChange });
    return null;
  }
  const render = (enabled = true) => <I18nProvider locale={locale}>
    <LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker }}>
      <Probe enabled={enabled} />
    </LibraryWorkspaceControlsContext.Provider>
  </I18nProvider>;
  act(() => { view = TestRenderer.create(render()); });
  return {
    get fallback() { return menu.fallback; },
    onPlaybackChange,
    open: () => act(() => menu.open(event, card)),
    setPlaying: (next: boolean) => { playing = next; },
    setLocale: (next: AppLocale) => act(() => { locale = next; view.update(render()); }),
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
  it('corrects the work, independent of the audio file used for playback and download', async () => {
    const scope = vi.spyOn(activityApi, 'activityScope').mockReturnValue('fixture');
    const control = vi.spyOn(activityStore, 'controlActivity').mockResolvedValue({ enabled: true, generation: 0 });
    const summaries = new Map([[card.id, { workId: card.id, itemId: card.mediaNodeId, version: 'v', clearVersion: 0, completed: true }]]);
    const menu = mountMenu(undefined, summaries);
    try {
      const session = nextNativeSelection();
      menu.open();
      expect(mocks.openNativeMenu.mock.lastCall?.[0].items).toEqual(expect.arrayContaining([
        expect.objectContaining({ key: 'activity-completion', label: '取消完成' }),
        expect.objectContaining({ key: 'activity-clear', label: '清除我的使用记录' }),
      ]));
      await session.select('activity-completion');
      expect(control).toHaveBeenCalledWith(3, 'uncomplete', card.id);
      expect(menu.onPlaybackChange).not.toHaveBeenCalled();
    } finally {
      menu.unmount();
      control.mockRestore();
      scope.mockRestore();
    }
  });

  it('reopens with the current language and dispatches native playback by id', async () => {
    const menu = mountMenu({ libraryId: 3, open: vi.fn() });
    const chinese = nextNativeSelection();
    menu.open();
    expect(mocks.openNativeMenu).toHaveBeenLastCalledWith(expect.objectContaining({ items: expect.arrayContaining([
      { key: 'pause', label: '暂停', actionIcon: 'pause' }, { key: 'download', label: '下载', actionIcon: 'download' },
    ]) }));
    await chinese.select('pause');
    expect(menu.onPlaybackChange).toHaveBeenLastCalledWith(card, false);

    menu.setPlaying(false);
    menu.setLocale('en-US');
    const english = nextNativeSelection();
    menu.open();
    expect(mocks.openNativeMenu.mock.lastCall?.[0].items).toMatchObject([
      { key: 'play', label: 'Play', actionIcon: 'play' },
      { type: 'divider' },
      { key: 'properties', label: 'Properties', actionIcon: 'props' },
      { key: 'locate', label: 'Show in file tree', actionIcon: 'locate-in-tree' },
      { key: 'download', label: 'Download', actionIcon: 'download' },
      { type: 'divider' },
      { key: 'file-labels', label: 'Tags…', actionIcon: 'file-labels' },
    ]);
    await english.select('play');
    expect(menu.onPlaybackChange).toHaveBeenLastCalledWith(card, true);

    menu.setPlaying(true);
    menu.open();
    const pause = menu.fallback?.items.find(item => item.key === 'pause');
    if (!pause || !('onClick' in pause)) throw new Error('Missing fallback pause action');
    expect(pause.label).toBe('Pause');
    await act(async () => { await pause.onClick(); });
    expect(menu.onPlaybackChange).toHaveBeenLastCalledWith(card, false);
    menu.unmount();
  });

  it('uses the current language after a fallback download finishes and passes the original filename', async () => {
    const menu = mountMenu();
    let finish!: (path: string) => void;
    mocks.fetchNodeDetailById.mockResolvedValue({ id: 12, libraryId: 3, type: 'file', name: '原始音轨', ext: 'flac' });
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ directoryPath: '/原样目录' });
    mocks.getFileLink.mockResolvedValue('https://test.invalid/song');
    mocks.downloadUrlToDesktopPath.mockReturnValue(new Promise<string>(resolve => { finish = resolve; }));
    menu.open();
    const download = menu.fallback?.items.find(item => item.key === 'download');
    if (!download || !('onClick' in download)) throw new Error('Missing fallback download action');
    expect(download.label).toBe('下载');
    await act(async () => { void download.onClick(); });
    expect(mocks.downloadUrlToDesktopPath).toHaveBeenCalledWith('https://test.invalid/song', '/原样目录', '原始音轨.flac');

    menu.setLocale('en-US');
    await act(async () => { finish('/原样目录/原始音轨.flac'); });
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Finished downloading 原始音轨.flac');
    menu.open();
    expect(menu.fallback?.items).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'download', label: 'Download', actionIcon: 'download' })]));
    menu.unmount();
  });

  it('downloads the actual audio file and locates the corresponding archive row', async () => {
    const menu = mountMenu();
    const download = nextNativeSelection();
    mocks.fetchNodeDetailById.mockResolvedValue({ id: 12, libraryId: 3, type: 'file', name: '原始音轨', ext: 'flac' });
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ directoryPath: '/downloads' });
    mocks.getFileLink.mockResolvedValue('https://test.invalid/song');
    menu.open();
    await download.select('download');
    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      x: 21, y: 34, items: expect.arrayContaining([{ key: 'pause', label: '暂停', actionIcon: 'pause' }]),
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

  it('opens at the pointer and applies native palette colors to the song row', async () => {
    const togglePreset = vi.fn();
    const menu = mountMenu({
      libraryId: 3,
      open: vi.fn(),
      getCheckedPresets: () => ['red'],
      togglePreset,
    });
    const session = nextNativeSelection();
    menu.open();
    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      x: event.clientX,
      y: event.clientY,
      items: expect.arrayContaining([
        { key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: ['red'] },
      ]),
    }));
    await session.select(getFileLabelPresetAction('blue'));
    expect(togglePreset).toHaveBeenCalledWith(card.id, 'blue');
    menu.unmount();
  });
});
