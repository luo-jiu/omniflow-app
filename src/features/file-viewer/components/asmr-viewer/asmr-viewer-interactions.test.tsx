import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { resolveAppearanceTheme } from '@/features/appearance/appearance-theme';
import type { ThemeView } from '@/features/appearance/theme-view';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { mediaRegistry } from '@/contexts/media-registry.singleton';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { getMinimalNodeIconSvg, MINIMAL_ICON_THEME_ID } from '@/shared/minimal-node-icons';
import AsmrViewer from './index';

const mocks = vi.hoisted(() => {
  class TestAudio extends EventTarget {
    src = '';
    currentTime = 0;
    duration = 120;
    volume = 1;
    muted = false;
    paused = true;

    load() {
      this.currentTime = 0;
      this.paused = true;
    }

    async play() {
      this.paused = false;
    }

    pause() {
      this.paused = true;
    }

    removeAttribute(name: string) {
      if (name === 'src') this.src = '';
    }
  }

  vi.stubGlobal('Audio', TestAudio);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  return {
    getFileLink: vi.fn(async (id: number) => `https://files.example.test/${id}`),
    resolveCover: vi.fn(async () => 'data:image/png;base64,AA=='),
    openNativeMenu: vi.fn(),
    download: vi.fn(),
    setFileUrl: vi.fn(),
    toastError: vi.fn(),
  };
});

vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ children, ...props }: ComponentProps<'button'>) => <button aria-label={props['aria-label']}>{children}</button>,
  Input: () => null,
  Modal: () => null,
  Spin: () => null,
  Toast: { error: mocks.toastError },
}));

vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: async (id: number) => ({
    id, name: '测试音频集合', libraryId: 3,
    builtInType: id === 100 ? 'ASMR' : id === 106 ? 'AUDIO' : 'DEF',
    archiveMode: id === 106 ? 1 : 0,
  }),
  getChildrenByNodeId: async (id: number) => {
    if (id === 100) return [
      { id: 101, name: '第一首', type: 'file', ext: 'mp3' },
      { id: 102, name: '第二首', type: 'file', ext: 'mp3' },
      { id: 103, name: '资料', type: 'dir', builtInType: 'DEF' },
      { id: 104, name: '未知文件', type: 'file', ext: 'unknownformat', mimeType: 'application/octet-stream' },
      { id: 109, name: '封面', type: 'file', ext: 'png', mimeType: 'image/png' },
      { id: 106, name: '音频归档', type: 'dir', builtInType: 'AUDIO', archiveMode: 1 },
    ];
    if (id === 103) return [{ id: 105, name: '说明', type: 'file', ext: 'txt', mimeType: 'text/plain' }];
    if (id === 106) return [
      { id: 107, name: '访谈', type: 'file', ext: 'mp3', mimeType: 'audio/mpeg' },
      { id: 108, name: '访谈', type: 'file', ext: 'lrc' },
    ];
    return [];
  },
  getFileLink: mocks.getFileLink,
}));

vi.mock('@/features/tag-management/services/tag.api', () => ({
  readNodeTags: async () => ({ tagIds: [] }),
}));
vi.mock('@/features/file-viewer/services/library-media-cover', () => ({
  resolveLibraryMediaCover: mocks.resolveCover, MEDIA_COVER_LINK_MINUTES: 120,
}));
vi.mock('@/features/tag-management/components/LibraryTagPicker', () => ({ LibraryTagPicker: () => null }));
vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({
  useViewerFileLabelBadges: () => ({
    containerRef: () => undefined,
    badgesByNode: new Map<number, FileLabelBadge[]>([[101, [{ id: 1, name: '待整理', color: '#FF6566' }]]]),
  }),
}));
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({ useLibraryDownload: () => mocks.download }));
vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ setFileUrl: mocks.setFileUrl }) }));
vi.mock('@/features/file-viewer/session', () => {
  const session = {
    capture: () => undefined,
    notifyRetentionChanged: () => undefined,
    waitForInitialRestore: async () => 'none',
  };
  return { useViewerSession: () => session };
});
vi.mock('@/features/audio-viewer/components/unified-audio-viewer/audio-dock-progress', () => ({
  AudioDockProgress: () => null,
}));

let renderer: TestRenderer.ReactTestRenderer;
// Match the application's createRoot batching for async player updates.
const rendererOptions = { unstable_isConcurrent: true, createNodeMock: () => null };

function renderViewer(appearance: ThemeView | null = null) {
  return <AppearanceViewContext.Provider value={appearance}>
    <AsmrViewer
      accountScope={null}
      contentRevision={null}
      folderNodeId={100}
      fileUrl="asmr://library/3/node/100"
      libraryId={3}
      tabId="asmr-test"
    />
  </AppearanceViewContext.Provider>;
}

beforeEach(async () => {
  vi.clearAllMocks();
  await act(async () => {
    renderer = TestRenderer.create(renderViewer(), rendererOptions);
  });
  mocks.getFileLink.mockClear();
});

afterEach(() => {
  act(() => renderer?.unmount());
  globalAudioPlayer.clear();
});

afterAll(() => vi.unstubAllGlobals());

function row(name: string) {
  return renderer.root.findAllByType('div').find(element => (
    element.props.title === name && element.props.onDoubleClick
  ))!;
}

async function doubleClickRow(name: string) {
  await act(async () => row(name).props.onDoubleClick());
}

function findInlineButton(label: string) {
  return row('第一首.mp3').findAllByType('button').find(button => button.props['aria-label'] === label);
}

describe('ASMR directory interactions', () => {
  it('reserves a label column between filenames and file types', () => {
    const labeled = row('第一首.mp3');
    const unlabeled = row('第二首.mp3');
    expect(labeled.props['data-file-label-node-id']).toBe(101);
    expect(unlabeled.props['data-file-label-node-id']).toBe(102);
    const labels = labeled.findByProps({ className: 'row-file-labels' });
    expect(labeled.children[0]).toMatchObject({ props: { className: 'row-main' } });
    expect(labeled.children[1]).toBe(labels);
    expect(labeled.children[2]).toMatchObject({ props: { className: 'row-type' } });
    expect(labels.findAllByProps({ title: '待整理' })).not.toHaveLength(0);
    expect(unlabeled.findByProps({ className: 'row-file-labels' }).findAllByType('span')).toHaveLength(0);
  });

  it('pauses and resumes the current audio on a double-click without reloading the source', async () => {
    await doubleClickRow('第一首.mp3');
    act(() => globalAudioPlayer.seekTo(42));
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, isPlaying: true, currentTime: 42 });

    await doubleClickRow('第一首.mp3');
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, isPlaying: false, currentTime: 42 });
    await doubleClickRow('第一首.mp3');
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, isPlaying: true, currentTime: 42 });
    expect(mocks.getFileLink.mock.calls).toEqual([[101, 3, 60]]);

    await doubleClickRow('第二首.mp3');
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 102, isPlaying: true, currentTime: 0 });
  });

  it('downloads the visible cover and playing track separately without changing playback', async () => {
    const event = { clientX: 12, clientY: 42, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    await doubleClickRow('第一首.mp3');
    for (const [className, id] of [['cover-panel', 109], ['player-brief', 101]] as const) {
      mocks.openNativeMenu.mockReturnValueOnce({
        result: Promise.resolve({ type: 'action', key: 'download' }), cancel: vi.fn(),
      });
      await act(async () => renderer.root.findByProps({ className }).props.onContextMenu(event));
      expect(mocks.download).toHaveBeenLastCalledWith({ id, type: 'file' });
    }
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, isPlaying: true });
  });

  it('publishes the collection cover and keeps track controls functional outside the viewer', async () => {
    await doubleClickRow('第二首.mp3');
    const cover = renderer.root.findByProps({ className: 'cover-image' }).props.src;
    expect(cover).toBe('https://files.example.test/109');
    expect(mocks.resolveCover).toHaveBeenCalledWith(3, 109);
    const artwork = 'data:image/png;base64,AA==';
    const [first] = mediaRegistry.getEntries();
    expect(first).toMatchObject({
      title: '第二首.mp3', album: '测试音频集合', artist: 'ASMR', thumbnailUrl: artwork,
      hasPreviousTrack: false, hasNextTrack: true,
    });
    await act(async () => { await mediaRegistry.nextTrack(first.entryId); });
    expect(globalAudioPlayer.getState().sourceNodeId).toBe(101);
    expect(renderer.root.findByProps({ className: 'player-title' }).children).toEqual(['第一首.mp3']);
    act(() => renderer.unmount());
    const [second] = mediaRegistry.getEntries();
    expect(second).toMatchObject({ title: '第一首.mp3', thumbnailUrl: artwork, hasPreviousTrack: true, hasNextTrack: false });
    await mediaRegistry.previousTrack(second.entryId);
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 102, isPlaying: true });
    globalAudioPlayer.releaseForTab('asmr-test');
    expect(mediaRegistry.getEntries()).toEqual([]);
  });

  it('ignores a late next-track link after its library releases the player', async () => {
    await doubleClickRow('第二首.mp3');
    const [entry] = mediaRegistry.getEntries();
    let resolveLink!: (url: string) => void;
    mocks.getFileLink.mockImplementationOnce(() => new Promise(resolve => { resolveLink = resolve; }));
    const switching = mediaRegistry.nextTrack(entry.entryId);
    await act(async () => {
      globalAudioPlayer.releaseForLibrary(3);
      resolveLink('https://files.example.test/101');
      await switching;
    });
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: null, isPlaying: false });
    expect(mediaRegistry.getEntries()).toEqual([]);
  });

  it('lets the inline button toggle the current audio and stops its events at the button', async () => {
    await doubleClickRow('第一首.mp3');
    act(() => row('第二首.mp3').props.onClick());
    const pause = findInlineButton('暂停当前音轨')!;
    const stopPropagation = vi.fn();
    await act(async () => pause.props.onClick({ stopPropagation, detail: 1 }));
    expect(stopPropagation).toHaveBeenCalledOnce();
    expect(globalAudioPlayer.getState().isPlaying).toBe(false);
    expect(row('第二首.mp3').props.className).toContain('is-selected');

    const resume = findInlineButton('播放当前音轨')!;
    stopPropagation.mockClear();
    const stopDoubleClick = vi.fn();
    await act(async () => resume.props.onClick({ stopPropagation, detail: 2 }));
    act(() => resume.props.onDoubleClick({ stopPropagation: stopDoubleClick, detail: 2 }));
    expect(stopPropagation).toHaveBeenCalledOnce();
    expect(stopDoubleClick).toHaveBeenCalledOnce();
    expect(globalAudioPlayer.getState().isPlaying).toBe(false);
    await act(async () => resume.props.onClick({ stopPropagation, detail: 0 }));
    expect(globalAudioPlayer.getState().isPlaying).toBe(true);
  });

  it('ignores a stale inline click after a different tab takes ownership of the same source', async () => {
    await doubleClickRow('第一首.mp3');
    const staleClick = findInlineButton('暂停当前音轨')!.props.onClick;
    await act(async () => {
      globalAudioPlayer.ensureSource('https://files.example.test/101', '第一首.mp3', {
        ownerType: 'asmr',
        ownerKey: 'asmr::lib:3::node:100',
        libraryId: 3,
        tabId: 'different-tab',
        sourceNodeId: 101,
      });
      await globalAudioPlayer.play();
      staleClick({ stopPropagation: vi.fn(), detail: 1 });
    });

    expect(globalAudioPlayer.getState()).toMatchObject({ tabId: 'different-tab', isPlaying: true });
    expect(findInlineButton('暂停当前音轨')).toBeUndefined();
  });

  it('ignores unsupported files and enters folders before opening a document preview', async () => {
    await doubleClickRow('未知文件.unknownformat');
    expect(mocks.getFileLink).not.toHaveBeenCalled();
    expect(mocks.setFileUrl).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();

    await doubleClickRow('资料');
    expect(renderer.root.findAllByType('span').find(node => node.props['aria-current'] === 'location')?.children).toEqual(['资料']);
    expect(mocks.setFileUrl).not.toHaveBeenCalled();

    await doubleClickRow('说明.txt');
    expect(mocks.setFileUrl).toHaveBeenCalledOnce();
    const call = mocks.setFileUrl.mock.calls[0];
    expect(call.slice(0, 4)).toEqual(['https://files.example.test/105', '说明.txt', 'text', 105]);
    expect(call[4]?.replaceTabId).toBeUndefined();
  });

  it('opens an ASMR subdirectory from its native menu using the normal directory navigation', async () => {
    mocks.openNativeMenu.mockReturnValueOnce({
      result: Promise.resolve({ type: 'action', key: 'open' }),
      cancel: vi.fn(),
    });

    const event = { clientX: 21, clientY: 34, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    await act(async () => row('资料').props.onContextMenu(event));

    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      x: 21,
      y: 34,
      items: [
        { key: 'open', label: '打开', actionIcon: 'open' },
        { key: 'divider-file-actions', type: 'divider' },
        { key: 'properties', label: '属性', actionIcon: 'props' },
        { key: 'locate', label: '在目录树中定位', actionIcon: 'locate-in-tree' },
        { key: 'download', label: '下载', actionIcon: 'download' },
      ],
    }));
    expect(renderer.root.findAllByType('span').find(node => node.props['aria-current'] === 'location')?.children).toEqual(['资料']);
    expect(row('说明.txt')).toBeDefined();
    expect(mocks.setFileUrl).not.toHaveBeenCalled();
  });

  it('uses the active tree icon theme and the current folder’s icon rules', async () => {
    const iconSource = (name: string) => row(name).findByType('img').props.src;
    const minimalSource = (name: string) => `data:image/svg+xml,${encodeURIComponent(getMinimalNodeIconSvg(name, 'dark')!)}`;
    expect(iconSource('资料')).toContain('folder-base.svg');
    expect(iconSource('音频归档')).toContain('folder-audio.svg');
    expect(iconSource('第一首.mp3')).toContain('audio.svg');

    act(() => renderer.update(renderViewer({
      ...resolveAppearanceTheme({ mode: 'dark' }),
      schemaVersion: 1,
      ownerEpoch: 'asmr-test',
      shellId: 'omniflow.immersive',
      revision: 1,
      source: 'dark',
      iconThemeId: MINIMAL_ICON_THEME_ID,
    })));
    expect(iconSource('资料')).toBe(minimalSource('folder-base'));
    expect(iconSource('音频归档')).toBe(minimalSource('folder-audio'));
    expect(iconSource('第一首.mp3')).toBe(minimalSource('file-audio'));

    await doubleClickRow('资料');
    expect(iconSource('说明.txt')).toBe(minimalSource('file-text'));
    const root = renderer.root.findAllByType('button').find(button => button.props.title === '测试音频集合')!;
    await act(async () => root.props.onClick());
    await doubleClickRow('音频归档');
    expect(row('访谈.mp3').findAllByType('img').map(icon => icon.props.alt)).toEqual(['audio', 'subtitles']);
    expect(row('访谈.lrc').findByType('img').props.alt).toBe('subtitles');
  });
});
