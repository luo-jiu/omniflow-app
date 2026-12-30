import type { ActivityMark, ActivitySummary } from '@/features/personal-activity';
import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { resolveAppearanceTheme } from '@/features/appearance/appearance-theme';
import type { ThemeView } from '@/features/appearance/theme-view';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { mediaRegistry } from '@/contexts/media-registry.singleton';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { loadMediaResume } from '@/features/file-viewer/services/media-resume';
import { MediaPlaybackControls } from '../media-playback-controls';
import { getMinimalNodeIconSvg, MINIMAL_ICON_THEME_ID } from '@/shared/minimal-node-icons';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { AsmrViewerSessionSnapshot } from './asmr-viewer-session';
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
    capture: (): AsmrViewerSessionSnapshot | null => null,
    jump: vi.fn<() => ActivityMark | undefined>(),
    consume: vi.fn(),
    summaries: vi.fn<() => ReadonlyMap<number, ActivitySummary>>(),
    toastError: vi.fn(),
    viewMeta: '{}',
    updateConfig: vi.fn<(input: { viewMeta: string }) => Promise<void>>(),
    rename: vi.fn(),
  };
});

vi.mock('@/features/personal-activity', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/personal-activity')>(),
  useActivitySummaries: mocks.summaries, useActivityJump: mocks.jump, consumeActivityJump: mocks.consume,
}));
vi.mock('../../services/media-resume', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/media-resume')>(),
  loadMediaResume: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ children, onClick, ...props }: ComponentProps<'button'>) =>
    <button aria-label={props['aria-label']} onClick={onClick}>{children}</button>,
  Input: ({ value, onChange }: ComponentProps<'input'>) => <input value={value} onChange={onChange} />,
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? <section role="dialog">{children}</section> : null,
  Spin: () => null,
  Toast: { error: mocks.toastError, success: vi.fn() },
}));

vi.mock('@/features/file-explorer/services/file.api', () => ({
  renameNode: mocks.rename,
  updateNodeConfig: mocks.updateConfig,
  fetchNodeDetailById: async (id: number) => ({
    id, name: '测试音频集合', libraryId: 3,
    viewMeta: mocks.viewMeta, updatedAt: '2026-12-29T00:00:00.123456Z',
    type: [101, 102, 107, 110, 111].includes(id) ? 'file' : 'dir', ext: 'mp3',
    parentId: id === 111 ? 113 : id === 113 ? 0 : id === 107 || id === 110 ? 106 : id === 106 ? 103 : 100,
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
      { id: 110, name: '01-Intro', type: 'file', ext: 'mp3', mimeType: 'audio/mpeg' },
      { id: 108, name: '访谈', type: 'file', ext: 'lrc' },
    ];
    return [];
  },
  getFileLink: mocks.getFileLink,
}));

vi.mock('@/features/file-viewer/services/library-media-cover', () => ({
  resolveLibraryMediaCover: mocks.resolveCover, MEDIA_COVER_LINK_MINUTES: 120,
}));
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
  return { useViewerSession: ({ adapter }: { adapter: { capture: typeof mocks.capture } }) => {
    mocks.capture = adapter.capture;
    return session;
  } };
});
vi.mock('@/features/audio-viewer/components/unified-audio-viewer/audio-dock-progress', () => ({
  AudioDockProgress: () => null,
}));

let renderer: TestRenderer.ReactTestRenderer;
// Match the application's createRoot batching for async player updates.
const rendererOptions = { unstable_isConcurrent: true, createNodeMock: () => null };

function renderViewer(appearance: ThemeView | null = null, active = true) {
  return <AppearanceViewContext.Provider value={appearance}>
    <AsmrViewer
      accountScope={null}
      active={active}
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
  mocks.viewMeta = '{}';
  mocks.updateConfig.mockImplementation(async ({ viewMeta }) => { mocks.viewMeta = viewMeta; });
  mocks.jump.mockReturnValue(undefined);
  mocks.summaries.mockReturnValue(new Map());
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

describe('ASMR list session', () => {
  async function mountScrolledList() {
    const viewport = Object.assign(new EventTarget(), { scrollTop: 85, clientHeight: 68, scrollHeight: 204 });
    const ids: number[] = [];
    act(() => renderer.unmount());
    await act(async () => {
      renderer = TestRenderer.create(renderViewer(), {
        ...rendererOptions,
        createNodeMock({ props }) {
          if (props.className === 'list-shell') return viewport;
          const id = props['data-file-label-node-id'];
          if (!id) return null;
          if (!ids.includes(id)) ids.push(id);
          return {
            get offsetHeight() { return viewport.clientHeight ? 34 : 0; },
            get offsetTop() { return this.offsetHeight * ids.indexOf(id); },
          };
        },
      });
    });
    return { viewport, position: {
      listAnchorItemId: ids[2], listAnchorOffsetRatio: 0.5, listScrollTop: 85, listScrollRatio: 85 / 136,
    } };
  }

  it('keeps the measured row through parking and cleanup while background playback changes', async () => {
    const { viewport, position } = await mountScrolledList();
    await doubleClickRow('第二首.mp3');
    expect(mocks.capture()).toMatchObject({ ...position, currentAudioId: 102 });
    Object.assign(viewport, { clientHeight: 0, scrollTop: 0, scrollHeight: 0 });
    await act(async () => renderer.update(renderViewer(null, false)));
    const [entry] = mediaRegistry.getEntries();
    await act(async () => { await mediaRegistry.nextTrack(entry.entryId); });
    expect(mocks.capture()).toMatchObject({ ...position, currentAudioId: 101, currentAudioParentNodeId: 100, selectedId: 101 });
    act(() => globalAudioPlayer.clear());
    act(() => renderer.unmount());
    expect(mocks.capture()).toMatchObject({ ...position, currentAudioId: null, currentAudioParentNodeId: null });
  });

  it('does not reuse an old row when the new directory has no layout yet', async () => {
    const { viewport, position } = await mountScrolledList();
    expect(mocks.capture()).toMatchObject(position);
    Object.assign(viewport, { clientHeight: 0, scrollTop: 0, scrollHeight: 0 });
    await doubleClickRow('资料');
    expect(mocks.capture()).toMatchObject({
      pathStack: [{ id: 100 }, { id: 103 }], listAnchorItemId: null, listScrollTop: 0, listScrollRatio: null,
    });
  });
});

describe('ASMR metadata editor', () => {
  const modal = () => renderer.root.findByProps({ okText: '保存' });
  const input = (index: number) => modal().findAllByType('input')[index];
  const button = (text: string) => modal().findAllByType('button').find(item => item.children[0] === text)!;
  const open = () => act(async () => renderer.root.findByProps({ 'aria-label': '编辑 ASMR' }).props.onClick());

  it('retains a conflicting serial draft until the user accepts the peer value, without losing their name edit', async () => {
    await open();
    act(() => {
      input(0).props.onChange('未保存名称');
      input(1).props.onChange('本窗编号');
    });
    mocks.viewMeta = JSON.stringify({ sn: '另一窗编号' });
    await act(async () => modal().props.onOk());
    expect(modal().findByProps({ role: 'alert' }).children.join('')).toContain('另一窗编号');
    expect(input(1).props.value).toBe('本窗编号');
    expect(mocks.updateConfig).not.toHaveBeenCalled();
    expect(mocks.rename).not.toHaveBeenCalled();
    act(() => button('采用最新值').props.onClick());
    expect(input(1).props.value).toBe('另一窗编号');
    expect(input(0).props.value).toBe('未保存名称');
    act(() => input(1).props.onChange('确认后修改'));
    await act(async () => modal().props.onOk());
    expect(mocks.updateConfig).toHaveBeenCalledOnce();
    expect(JSON.parse(mocks.viewMeta)).toEqual({ sn: '确认后修改' });
    expect(mocks.rename).toHaveBeenCalledOnce();
  });

  it('displays the confirmed fallback cover after rename fails and the draft is canceled', async () => {
    act(() => renderer.unmount());
    mocks.viewMeta = JSON.stringify({ coverNodeId: 209 });
    mocks.rename.mockRejectedValueOnce(new IpcRequestError('Duplicate name', 409));
    await act(async () => { renderer = TestRenderer.create(renderViewer(), rendererOptions); });
    const cover = () => renderer.root.findByProps({ className: 'cover-image' }).props.src;
    expect(cover()).toBe('https://files.example.test/209');
    await open();
    act(() => {
      input(0).props.onChange('重名');
      button('清除自定义封面').props.onClick();
    });
    const warning = vi.spyOn(runtimeLogger, 'warn').mockImplementationOnce(() => undefined);
    try { await act(async () => modal().props.onOk()); } finally { warning.mockRestore(); }
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('已保存 封面'));
    expect(input(0).props.value).toBe('重名');
    act(() => modal().props.onCancel());
    expect(modal().props.visible).toBe(false);
    expect(cover()).toBe('https://files.example.test/109');
    expect(mocks.updateConfig).toHaveBeenCalledOnce();
  });
});

describe('ASMR directory interactions', () => {
  it('reserves a label column between filenames and file types', () => {
    const labeled = row('第一首.mp3');
    const unlabeled = row('第二首.mp3');
    expect(labeled.props['data-file-label-node-id']).toBe(101);
    expect(unlabeled.props['data-file-label-node-id']).toBe(102);
    const labels = labeled.findByProps({ className: 'row-file-labels' });
    expect(labeled.children[0]).toMatchObject({ props: { className: 'row-main' } });
    expect(labeled.children[1]).toBe(labels);
    expect(labeled.children[2]).toMatchObject({ props: { className: 'track-position wide' } });
    expect(labeled.children[3]).toMatchObject({ props: { className: 'row-type' } });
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

  it('resumes by track ID and locates a manual mark without changing playback history or auto-playing', async () => {
    const summary: ActivitySummary = { workId: 100, itemId: 101, version: 'v1', clearVersion: 0,
      anchor: { kind: 'audio', index: 2, seconds: 75.25 }, touched: 2, totalItems: 2 };
    mocks.summaries.mockReturnValue(new Map([[100, summary]]));
    await act(async () => renderer.update(renderViewer()));
    const resume = renderer.root.findByProps({ className: 'work-resume' });
    expect(resume.children.join('')).toContain('01:15');
    await act(async () => resume.props.onClick());
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, currentTime: 75.25, isPlaying: true });

    const mark: ActivityMark = { workId: 100, itemId: 102, version: 'v2', id: 3, revision: 1,
      anchor: { kind: 'audio', index: 2, seconds: 5.125, endSeconds: 12.3 } };
    mocks.jump.mockReturnValue(mark);
    mocks.consume.mockImplementation(() => mocks.jump.mockReturnValue(undefined));
    await act(async () => renderer.update(renderViewer()));
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 102, currentTime: 5.125, isPlaying: false });
    expect(mocks.consume).toHaveBeenCalledWith(mark);
    expect(renderer.root.findByProps({ className: 'work-resume' }).children.join('')).toContain('01:15');
  });

  it('uses the same track position from the row, manual next and media controls outside the viewer', async () => {
    // The fixture sort order is 第二首, 第一首.
    await doubleClickRow('第二首.mp3');
    vi.mocked(loadMediaResume).mockResolvedValueOnce({ kind: 'audio', seconds: 90 });
    await act(async () => renderer.root.findByType(MediaPlaybackControls).props.onForward());
    expect(loadMediaResume).toHaveBeenLastCalledWith(expect.objectContaining({ workId: 100, itemId: 101 }), 'item', expect.any(AbortController));
    expect(vi.mocked(loadMediaResume).mock.lastCall?.[2]?.signal.aborted).toBe(true);
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, currentTime: 90, isPlaying: true });
    await act(async () => renderer.root.findByType(MediaPlaybackControls).props.onBack());
    vi.mocked(loadMediaResume).mockResolvedValueOnce({ kind: 'audio', seconds: 90 });
    await doubleClickRow('第一首.mp3');
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, currentTime: 90, isPlaying: true });
    await act(async () => renderer.root.findByType(MediaPlaybackControls).props.onBack());
    const [entry] = mediaRegistry.getEntries();
    act(() => renderer.unmount());
    vi.mocked(loadMediaResume).mockResolvedValueOnce({ kind: 'audio', seconds: 90 });
    await mediaRegistry.nextTrack(entry.entryId);
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, currentTime: 90, isPlaying: true });
  });

  it.each([{ seconds: 120 }, { seconds: 10, endSeconds: 120.01 }])(
    'refreshes the temporary link and refuses an out-of-range mark %j', async position => {
      await doubleClickRow('第一首.mp3');
      await doubleClickRow('第二首.mp3');
      mocks.getFileLink.mockResolvedValueOnce('https://files.example.test/101-renewed');
      const mark: ActivityMark = { workId: 100, itemId: 101, version: 'v1', id: 3, revision: 1,
        anchor: { kind: 'audio', ...position } };
      mocks.jump.mockReturnValue(mark);
      mocks.consume.mockImplementation(() => mocks.jump.mockReturnValue(undefined));
      await act(async () => renderer.update(renderViewer()));
      expect(mocks.getFileLink).toHaveBeenLastCalledWith(101, 3, 60);
      expect(globalAudioPlayer.getState()).toMatchObject({
        src: 'https://files.example.test/101-renewed', currentTime: 0, isPlaying: false,
      });
      expect(mocks.toastError).toHaveBeenCalledOnce();
      expect(mocks.consume).toHaveBeenCalledWith(mark);
    },
  );

  it('rebuilds a nested queue by file ID for resume and marks even after track reordering', async () => {
    const summary: ActivitySummary = { workId: 100, itemId: 107, version: 'v1', clearVersion: 0,
      anchor: { kind: 'audio', index: 1, seconds: 75.25 }, touched: 2, totalItems: 4 };
    mocks.summaries.mockReturnValue(new Map([[100, summary]]));
    await act(async () => renderer.update(renderViewer()));
    await act(async () => renderer.root.findByProps({ className: 'work-resume' }).props.onClick());
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 107, currentTime: 75.25, isPlaying: true });
    expect(row('第一首.mp3')).toBeDefined();
    expect(row('访谈.mp3')).toBeUndefined();

    const mark: ActivityMark = { workId: 100, itemId: 110, version: 'v2', id: 3, revision: 1,
      anchor: { kind: 'audio', index: 2, seconds: 5.125, endSeconds: 12.3 } };
    mocks.jump.mockReturnValue(mark);
    mocks.consume.mockImplementation(() => mocks.jump.mockReturnValue(undefined));
    await act(async () => renderer.update(renderViewer()));
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 110, currentTime: 5.125, isPlaying: false });
    expect(mocks.consume).toHaveBeenCalledWith(mark);
    expect(row('第一首.mp3')).toBeDefined();
    expect(mocks.getFileLink.mock.calls).toEqual([[107, 3, 60], [110, 3, 60]]);
  });

  it('keeps the current player when the marked track has moved outside the work', async () => {
    await doubleClickRow('第一首.mp3');
    const mark: ActivityMark = { workId: 100, itemId: 111, version: 'v2', id: 3, revision: 1,
      anchor: { kind: 'audio', index: 1, seconds: 5.125 } };
    mocks.jump.mockReturnValue(mark);
    mocks.consume.mockImplementation(() => mocks.jump.mockReturnValue(undefined));
    await act(async () => renderer.update(renderViewer()));
    expect(globalAudioPlayer.getState()).toMatchObject({ sourceNodeId: 101, currentTime: 0, isPlaying: true });
    expect(mocks.toastError).toHaveBeenCalledOnce();
    expect(mocks.getFileLink.mock.calls).toEqual([[101, 3, 60]]);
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
