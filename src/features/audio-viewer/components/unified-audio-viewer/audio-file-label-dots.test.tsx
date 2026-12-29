import type { ReactNode } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterAll, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { I18nProvider } from '@/shared/i18n/react';
import { AppearanceControlContext } from '@/features/appearance/appearance.context';
import { defaultSelection } from '@/features/appearance/appearance-storage';
import { normalizeBackdrop } from '@/shells/backdrop';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { createFileLabelBadgeStore } from '@/features/file-labels/services/file-label-badge-store';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import * as audioMetadata from '../../services/audio-metadata';
import { AudioDockProgress } from './audio-dock-progress';
import { AudioBackdrop, AudioLighting } from './audio-theme-styles';
import { UnifiedAudioViewerWrapper } from './style';
import UnifiedAudioViewer from './index';

const mocks = vi.hoisted(() => {
  vi.stubGlobal('Audio', class extends EventTarget {});
  return {
    activities: new Map(),
    getFileLink: vi.fn(async (id: number) => `https://test.invalid/${id}`),
    getChildrenByNodeId: vi.fn(async () => [{ id: 22, name: '歌曲', ext: 'mp3', type: 'file' }]),
    fileLabels: vi.fn(),
    download: vi.fn(),
    openNativeMenu: vi.fn(),
    setViewport: vi.fn(),
    session: { capture: vi.fn(), notifyRetentionChanged: vi.fn() },
  };
});

vi.mock('@/features/personal-activity/use-visible-activity', () => ({ useVisibleActivity: () => mocks.activities }));
vi.mock('react-dom', async importOriginal => ({
  ...await importOriginal<typeof import('react-dom')>(),
  createPortal: (children: ReactNode, host: Element) => <div data-portal-host={host}>{children}</div>,
}));
vi.mock('@/features/file-explorer/services/desktop-download.api', () => ({
  pickDownloadDirectoryFromDesktop: async () => ({ directoryPath: '/downloads' }),
  downloadUrlToDesktopPath: mocks.download,
}));
vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({
  useViewerFileLabelBadges: mocks.fileLabels.mockImplementation(() => ({
    containerRef: mocks.setViewport,
    badgesByNode: new Map<number, FileLabelBadge[]>([[12, [{ id: 1, name: '待整理', color: '#FF6566' }]]]),
  })),
}));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => mocks.session }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchArchiveCardsPage: async () => ({
    items: [{ id: 12, mediaNodeId: 22, name: '这是一首名称很长的归档歌曲', mediaFileName: '林溪 - 这是一首名称很长的归档歌曲.wav', durationSeconds: 120 }],
    total: 1, offset: 0, hasMore: false,
  }),
  getChildrenByNodeId: mocks.getChildrenByNodeId,
  fetchNodeDetailById: async (id: number) => ({ id, libraryId: 3, type: 'file', name: `track-${id}`, ext: 'mp3' }),
  getFileLink: mocks.getFileLink,
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: () => null, Popover: () => null, Spin: () => null, Toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@douyinfe/semi-icons', () => ({
  IconMusic: () => null,
  IconPause: () => null,
  IconPlay: () => null,
  IconSort: () => null,
}));

afterAll(() => vi.unstubAllGlobals());

it('switches all three themes from the workspace toolbar without replacing the dock or disturbing playback', async () => {
  const toolbar = {} as HTMLDivElement;
  const src = 'https://test.invalid/song.mp3';
  const tabId = 'audio-theme';
  const playing = {
    ...globalAudioPlayer.getState(), src, tabId, libraryId: 3, ownerKey: 'audio:node:12',
    sourceNodeId: 12, isPlaying: true, hasStarted: true, currentTime: 37, duration: 120,
  };
  const state = vi.spyOn(globalAudioPlayer, 'getState').mockReturnValue(playing);
  const actions = (['play', 'pause', 'seekTo', 'ensureSource'] as const).map(key => vi.spyOn(globalAudioPlayer, key));
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    await act(async () => {
      viewer = TestRenderer.create(
        <LibraryWorkspaceControlsContext.Provider value={{ archiveViewToolbarHost: toolbar }}>
          <UnifiedAudioViewer accountScope={null} active contentRevision={null} folderNodeId={12}
            libraryId={3} fileUrl={src} tabId={tabId} />
        </LibraryWorkspaceControlsContext.Provider>,
      );
    });
    actions.forEach(action => action.mockClear());
    const menu = viewer.root.findByProps({ 'data-portal-host': toolbar }).findByProps({ role: 'menu' });
    const progress = viewer.root.findByType(AudioDockProgress);
    for (const theme of ['vinyl', 'lyrics', 'cover']) {
      const option = menu.findByProps({ 'data-theme-option': theme });
      await act(async () => option.props.onClick());
      expect(option.props['aria-checked']).toBe(true);
      expect(viewer.root.findByProps({ 'data-audio-theme': theme }).findByType(AudioDockProgress)).toBe(progress);
      expect(progress.props).toMatchObject({ value: 37, duration: 120, visible: true, disabled: false });
      actions.forEach(action => expect(action).not.toHaveBeenCalled());
    }
  } finally {
    act(() => viewer?.unmount());
    actions.forEach(action => action.mockRestore());
    state.mockRestore();
  }
});

it('portals only the active expanded backdrop and renders the lyrics disc once across host changes', async () => {
  const toolbar = {} as HTMLDivElement;
  const frameStyles = new Map<string, string>();
  const backdrop = { parentElement: { style: {
    setProperty: (name: string, value: string) => frameStyles.set(name, value),
    removeProperty: (name: string) => frameStyles.delete(name),
  } } } as unknown as HTMLDivElement;
  const child = {} as HTMLDivElement;
  const mainLight = vi.fn();
  const childLight = vi.fn();
  const render = (active: boolean, workspaceBackdropHost?: HTMLDivElement) => (
    <LibraryWorkspaceControlsContext.Provider value={{
      archiveViewToolbarHost: toolbar, workspaceBackdropHost,
      setWorkspaceBackground: workspaceBackdropHost && (workspaceBackdropHost === child ? childLight : mainLight),
    }}>
      <UnifiedAudioViewer accountScope={null} active={active} contentRevision={null} folderNodeId={12}
        libraryId={3} fileUrl="audio-archive://library/3/node/12" tabId="audio-backdrop" />
    </LibraryWorkspaceControlsContext.Provider>
  );
  let viewer!: TestRenderer.ReactTestRenderer;
  const portals = () => viewer.root.findAllByProps({ 'data-portal-host': backdrop });
  const windowPlayer = () => viewer.root.findByType(UnifiedAudioViewerWrapper).props['data-window-player'];
  const toggle = () => viewer.root.findByProps({ className: 'player-cover-trigger' }).props.onClick();
  const selectTheme = (theme: string) => viewer.root.findByProps({ 'data-portal-host': toolbar })
    .findByProps({ 'data-theme-option': theme }).props.onClick();
  const disc = { className: 'audio-disc' };
  try {
    await act(async () => { viewer = TestRenderer.create(render(true, backdrop)); });
    expect(portals()).toHaveLength(0);
    expect(frameStyles.has('--workspace-media-accent')).toBe(false);
    await act(async () => toggle());
    await act(async () => selectTheme('lyrics'));
    expect(portals()).toHaveLength(1);
    const projected = portals()[0].findByType(AudioBackdrop);
    expect(windowPlayer()).toBe('lyrics');
    expect(projected.findAllByProps(disc)).toHaveLength(1);
    expect(mainLight).toHaveBeenLastCalledWith(expect.objectContaining({ type: AudioLighting }));
    expect(projected.findAllByType(AudioLighting)).toHaveLength(0);
    expect(frameStyles.get('--workspace-media-accent')).toBe(projected.props.style['--audio-primary']);
    expect(viewer.root.findAllByProps(disc)).toHaveLength(1);

    await act(async () => { viewer.update(render(true, child)); });
    expect(windowPlayer()).toBe('lyrics');
    expect(portals()).toHaveLength(0);
    expect(mainLight).toHaveBeenLastCalledWith(null);
    expect(childLight).toHaveBeenLastCalledWith(expect.objectContaining({ type: AudioLighting }));
    expect(viewer.root.findByProps({ 'data-portal-host': child }).findAllByProps(disc)).toHaveLength(1);
    expect(frameStyles.has('--workspace-media-accent')).toBe(false);
    await act(async () => { viewer.update(render(false, backdrop)); });
    expect(windowPlayer()).toBeUndefined();
    expect(childLight).toHaveBeenLastCalledWith(null);
    expect(portals()).toHaveLength(0);
    expect(frameStyles.has('--workspace-media-accent')).toBe(false);
    await act(async () => { viewer.update(render(true)); });
    expect(windowPlayer()).toBeUndefined();
    expect(portals()).toHaveLength(0);
    expect(viewer.root.findAllByType(AudioBackdrop)).toHaveLength(1);
    expect(viewer.root.findAllByType(AudioLighting)).toHaveLength(1);
    expect(viewer.root.findByProps({ className: 'expanded-player' }).findAllByProps(disc)).toHaveLength(1);
    expect(viewer.root.findAllByProps(disc)).toHaveLength(1);

    await act(async () => { viewer.update(render(true, backdrop)); });
    expect(portals()).toHaveLength(1);
    expect(frameStyles.has('--workspace-media-accent')).toBe(true);
    await act(async () => selectTheme('vinyl'));
    expect(windowPlayer()).toBe('vinyl');
    await act(async () => selectTheme('cover'));
    expect(windowPlayer()).toBe('cover');
    await act(async () => toggle());
    expect(portals()).toHaveLength(0);
    expect(frameStyles.has('--workspace-media-accent')).toBe(false);
    expect(viewer.root.findAllByType(AudioBackdrop)).toHaveLength(0);
    expect(viewer.root.findByProps({ role: 'listitem' })).toBeDefined();
  } finally {
    act(() => viewer?.unmount());
  }
});

it('changes cover lighting independently of the immersive artwork host and preserves local lighting in split panes', async () => {
  const paint = vi.fn();
  const host = {} as HTMLDivElement;
  const render = (layout: 'classic' | 'immersive' | 'split', followCover: boolean) => (
    <AppearanceControlContext.Provider value={{
      accountScope: 'anonymous', phase: 'preview', committedMode: 'system',
      selection: { ...defaultSelection(), immersiveBackdrop: normalizeBackdrop({ followCover }) },
      preview: vi.fn(), cancel: vi.fn(), confirm: vi.fn(), bindAccount: vi.fn(),
    }}>
      <LibraryWorkspaceControlsContext.Provider value={{
        setWorkspaceBackground: layout === 'split' ? undefined : paint,
        workspaceBackdropHost: layout === 'immersive' ? host : undefined,
      }}>
        <UnifiedAudioViewer accountScope={null} active contentRevision={null} folderNodeId={12}
          libraryId={3} fileUrl="audio-archive://library/3/node/12" tabId="lighting" />
      </LibraryWorkspaceControlsContext.Provider>
    </AppearanceControlContext.Provider>
  );
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    await act(async () => { viewer = TestRenderer.create(render('immersive', true)); });
    await act(async () => viewer.root.findByProps({ className: 'player-cover-trigger' }).props.onClick());
    const dock = viewer.root.findByType(AudioDockProgress);
    const projected = viewer.root.findByProps({ 'data-portal-host': host }).findByType(AudioBackdrop);
    expect(paint).toHaveBeenLastCalledWith(expect.objectContaining({ type: AudioLighting }));
    await act(async () => { viewer.update(render('immersive', false)); });
    expect(paint).toHaveBeenLastCalledWith(null);
    expect(viewer.root.findByType(AudioBackdrop)).toBe(projected);
    expect(viewer.root.findAllByType(AudioLighting)).toHaveLength(0);

    await act(async () => { viewer.update(render('classic', false)); });
    expect(viewer.root.findByType(UnifiedAudioViewerWrapper).props['data-window-player']).toBeUndefined();
    expect(viewer.root.findAllByType(AudioLighting)).toHaveLength(0);
    await act(async () => { viewer.update(render('classic', true)); });
    expect(paint).toHaveBeenLastCalledWith(expect.objectContaining({ type: AudioLighting }));
    expect(viewer.root.findAllByType(AudioLighting)).toHaveLength(0);
    await act(async () => { viewer.update(render('split', true)); });
    expect(paint).toHaveBeenLastCalledWith(null);
    expect(viewer.root.findAllByType(AudioLighting)).toHaveLength(1);
    await act(async () => { viewer.update(render('split', false)); });
    expect(viewer.root.findAllByType(AudioLighting)).toHaveLength(0);
    expect(viewer.root.findByType(AudioDockProgress)).toBe(dock);
  } finally {
    act(() => viewer?.unmount());
  }
});

it.each(['zh-CN', 'en-US'] as const)('shows only album metadata in %s cells and tooltips, even if it matches the folder', async locale => {
  const render = (fileName?: string) => <I18nProvider locale={locale}>
    <UnifiedAudioViewer accountScope={null} active contentRevision={null} folderNodeId={12} libraryId={3}
      fileName={fileName} fileUrl="audio-archive://library/3/node/12" tabId="audio-album" />
  </I18nProvider>;
  const folder = locale === 'zh-CN' ? '音乐' : 'Music';
  const metadata = vi.spyOn(audioMetadata, 'readAudioMetadata').mockResolvedValue({ album: folder });
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    await act(async () => { viewer = TestRenderer.create(render()); });
    const album = () => viewer.root.findByProps({ className: 'song-album' });
    const label = locale === 'zh-CN' ? '音乐归档' : 'Music archive';
    expect(viewer.root.findByProps({ role: 'list' }).props['aria-label']).toBe(label);
    expect(album().children).toEqual([]);
    expect(album().props.title).toBeUndefined();
    for (const name of ['旅行随笔', folder]) {
      await act(async () => { viewer.update(render(name)); });
      expect(viewer.root.findByProps({ role: 'list' }).props['aria-label']).toBe(name);
      expect(album().children).toEqual([]);
      expect(album().props.title).toBeUndefined();
    }
    expect(metadata).not.toHaveBeenCalled();
    const toggle = () => viewer.root.findByProps({ className: 'player-cover-trigger' }).props.onClick();
    await act(async () => toggle());
    await act(async () => toggle());
    expect(album().children).toEqual([folder]);
    expect(album().props.title).toBe(folder);
    expect(viewer.root.findByProps({ className: 'song-title' }).props.title).toBe('这是一首名称很长的归档歌曲');
  } finally {
    act(() => viewer?.unmount());
    metadata.mockRestore();
  }
});

it('places file labels between name and album only for archive song rows', async () => {
  const fileLabelBadges = { libraryId: 3, store: createFileLabelBadgeStore(3) };
  const ensure = vi.spyOn(fileLabelBadges.store, 'ensure').mockImplementation(() => {});
  const render = (kind: 'archive' | 'folder', active = true) => (
    <LibraryWorkspaceControlsContext.Provider value={{ fileLabelBadges }}>
      <UnifiedAudioViewer
        accountScope={null}
        active={active}
        contentRevision={null}
        folderNodeId={12}
        libraryId={3}
        fileUrl={`audio-${kind}://library/3/node/12`}
        tabId="audio-label-dots"
      />
    </LibraryWorkspaceControlsContext.Provider>
  );
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    mocks.getFileLink.mockClear();
    mocks.getChildrenByNodeId.mockClear();
    mocks.activities.set(12, { workId: 12, completed: true, plays: 6, totalItems: 1 });
    await act(async () => { viewer = TestRenderer.create(render('archive')); });
    expect(mocks.fileLabels).toHaveBeenLastCalledWith(3, true);
    const row = viewer.root.findByProps({ role: 'listitem' });
    expect(row.props['data-file-label-node-id']).toBe(12);
    expect(ensure).toHaveBeenCalledWith([12]);
    expect(row.findByProps({ className: 'song-artist' }).children).toEqual(['林溪']);
    await act(async () => row.props.onClick());
    expect(mocks.getFileLink).not.toHaveBeenCalled();
    expect(mocks.getChildrenByNodeId).not.toHaveBeenCalled();
    const dotColumn = row.findByProps({ className: 'song-labels' });
    const children = row.children;
    expect(children[children.indexOf(dotColumn) - 1]).toMatchObject({ props: { className: 'song-primary' } });
    expect(children.slice(children.indexOf(dotColumn) + 1)).toMatchObject([
      { props: { className: 'song-album' } },
      { props: { className: 'song-position' } },
      { props: { className: 'song-duration' } },
    ]);
    expect(dotColumn.findAllByProps({ title: '待整理' })).not.toHaveLength(0);
    const header = viewer.root.findByProps({ className: 'song-list-header' });
    expect(header.findByProps({ className: 'song-position' }).children).toEqual(['进度']);
    expect(row.findByProps({ className: 'song-position' }).children).toEqual(['已听完']);
    expect(row.findByProps({ className: 'song-position-narrow' }).children).toEqual(['已听完']);
    expect(header.children[0]).toMatchObject({ props: { role: 'status' }, children: ['共 1 首'] });
    expect(header.children[1]).toMatchObject({ props: { className: 'song-header-title' } });
    expect(header.children[2]).toMatchObject({ children: [] });
    expect(header.children.slice(3)).toMatchObject([
      { props: { className: 'song-header-album' } },
      { props: { className: 'song-position' } },
      { props: { className: 'song-header-duration' } },
    ]);
    expect(viewer.root.findAllByProps({ className: 'archive-header' })).toHaveLength(0);

    const searchControl = viewer.root.findByProps({ role: 'search', 'aria-label': '搜索歌曲' });
    act(() => searchControl.findByType('button').props.onClick());
    const search = searchControl.findByType('input');
    act(() => search.props.onChange({ target: { value: '其他歌曲' } }));
    expect(header.findByProps({ role: 'status' }).children).toEqual(['匹配 0 首']);
    expect(viewer.root.findAllByProps({ role: 'listitem' })).toHaveLength(0);

    await act(async () => { viewer.update(render('archive', false)); });
    expect(viewer.root.findAllByProps({ role: 'search' })).toHaveLength(0);
    await act(async () => { viewer.update(render('archive')); });
    const restoredSearch = viewer.root.findByProps({ role: 'search' }).findByType('input');
    expect(restoredSearch.props.value).toBe('其他歌曲');
    act(() => restoredSearch.props.onKeyDown({
      key: 'Escape', nativeEvent: { isComposing: false }, preventDefault: vi.fn(), stopPropagation: vi.fn(),
    }));
    expect(header.findByProps({ role: 'status' }).children).toEqual(['共 1 首']);

    await act(async () => { viewer.update(render('folder')); });
    expect(mocks.fileLabels).toHaveBeenLastCalledWith(3, false);
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(viewer.root.findAllByProps({ className: 'song-labels' })).toHaveLength(0);
    expect(viewer.root.findByProps({ role: 'listitem' }).props['data-file-label-node-id']).toBeUndefined();
  } finally {
    mocks.activities.clear();
    act(() => viewer?.unmount());
  }
});

it.each([
  { fileUrl: 'audio-archive://library/3/node/12', expectedId: 22 },
  { fileUrl: 'audio-folder://library/3/node/12', expectedId: 22 },
  { fileUrl: 'https://test.invalid/song.mp3', expectedId: 12 },
])('downloads the actual track from the current view and brief for $fileUrl', async ({ fileUrl, expectedId }) => {
  let viewer!: TestRenderer.ReactTestRenderer;
  const event = { clientX: 24, clientY: 48, preventDefault: vi.fn(), stopPropagation: vi.fn() };
  mocks.openNativeMenu.mockReturnValue({
    result: Promise.resolve({ type: 'action', key: 'download' }), cancel: vi.fn(),
  });
  try {
    await act(async () => {
      viewer = TestRenderer.create(
        <UnifiedAudioViewer accountScope={null} active contentRevision={null} folderNodeId={12}
          libraryId={3} fileUrl={fileUrl} tabId="audio-download" />,
      );
    });
    const content = fileUrl.startsWith('audio-archive:')
      ? viewer.root.findByProps({ role: 'listitem' })
      : viewer.root.findByProps({ className: 'expanded-player' });
    for (const target of [content, viewer.root.findByProps({ className: 'player-brief' })]) {
      mocks.download.mockClear();
      await act(async () => target.props.onContextMenu(event));
      expect(mocks.openNativeMenu).toHaveBeenLastCalledWith(expect.objectContaining({
        items: expect.arrayContaining([{ key: 'download', label: '下载', actionIcon: 'download' }]),
      }));
      expect(mocks.download).toHaveBeenCalledTimes(1);
      expect(mocks.download).toHaveBeenCalledWith(`https://test.invalid/${expectedId}`, '/downloads', `track-${expectedId}.mp3`);
    }
  } finally {
    act(() => viewer?.unmount());
  }
});
