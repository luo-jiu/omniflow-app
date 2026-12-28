import { useEffect, useState, type ComponentProps, type PropsWithChildren } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CompactActionSelect, CompactSelect } from '@/components/ui/compact-select';
import { I18nProvider } from '@/shared/i18n/react';
import type { AppLocale } from '@/shared/i18n/locale';
import LibraryNodePickerModal, { type LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal';
import { fetchNodeDetailById, getFileLink, getLibraryRootNodeId } from '@/features/file-explorer/services/file.api';
import { probeVideoTracks } from '@/features/file-viewer/services/video-tracks';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import { capturedInputs, useMediaProcessingQueue } from './media-processing-queue';
import { StorageProviderSelect } from '@/features/file-explorer/components/directory-tree/modals/StorageProviderSelect';
import { getRetainedToolWorkspaces, ToolSession, ToolSessionContext } from './retained-workspace-store';
import ToolWorkspaceMedia from './ToolWorkspaceMedia';
import type { ToolWorkspaceMediaHlsRequest, ToolWorkspaceMediaMode } from './types';
import ToolWorkspaceHls from './ToolWorkspaceHls';
import { parseHlsManifest } from '../../../electron/service/embedded-browser/cat-catch-port/hls/parser';
import { createHlsDownloadPlan } from '../../../electron/service/embedded-browser/cat-catch-port/hls/plan';

vi.mock('react-dom', async importOriginal => ({
  ...await importOriginal<typeof import('react-dom')>(), createPortal: (children: React.ReactNode) => children,
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ children, disabled, onClick }: ComponentProps<'button'>) =>
    <button disabled={disabled} onClick={onClick}>{children}</button>,
  Input: () => <input />,
  InputNumber: () => <input type="number" />,
  Select: () => null,
  Popover: ({ children }: PropsWithChildren) => <>{children}</>,
  Empty: ({ title }: { title: string }) => <h3>{title}</h3>,
  Toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/features/file-explorer/components/library-node-picker-modal', () => ({
  default: ({ visible, footerStart }: ComponentProps<typeof LibraryNodePickerModal>) =>
    visible ? <div role="dialog">{footerStart}</div> : null,
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: vi.fn(), getFileLink: vi.fn(), getLibraryRootNodeId: vi.fn(),
}));
vi.mock('@/features/file-viewer/services/video-tracks', () => ({ probeVideoTracks: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 31 } }) }));
vi.mock('@/features/media-tools/FfmpegStatus', () => ({
  default: function FfmpegStatus({ onAvailabilityChange }: { onAvailabilityChange?: (ready: boolean) => void }) {
    useEffect(() => onAvailabilityChange?.(true), [onAvailabilityChange]);
    return <span role="status">FFmpeg</span>;
  },
}));
const target = vi.hoisted(() => ({
  fetchProviders: vi.fn(), verify: vi.fn(), createTemp: vi.fn(), cleanup: vi.fn(), importOutput: vi.fn(),
}));
vi.mock('@/features/storage-config/services/storage-config.api', () => ({ fetchProviders: target.fetchProviders }));
vi.mock('@/features/resource-monitor/services/resource-monitor-runtime', () => ({
  resourceMonitorProbeRuntime: { start: vi.fn(), subscribe: () => () => {}, getState: () => ({ snapshot: null }) },
}));
vi.mock('@/features/resource-monitor/services/storage-provider-health', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/resource-monitor/services/storage-provider-health')>(),
  ensureStorageProviderAvailable: target.verify,
}));
vi.mock('@/features/embedded-browser/resources/hooks/useResourceImportToLibrary', () => ({
  useResourceImportToLibrary: () => ({
    createTaskTempImportDirectory: target.createTemp, cleanupTaskTempImportDirectory: target.cleanup, importOutputToLibrary: target.importOutput,
  }),
}));

const video: EmbeddedBrowserCapturedResource = {
  capturedAt: 1, id: 'video', kind: 'media', ext: 'm4s', source: 'network', tabId: 'tab', url: 'https://example.test/video.m4s',
};
const audio: EmbeddedBrowserCapturedResource = { ...video, id: 'audio', url: 'https://example.test/audio.m4s' };
const exportsFolder: LibraryNodePickerSelection = {
  node: { id: 42, libraryId: 7, name: 'Exports', parentId: 12, type: 'dir' },
  breadcrumb: [{ id: 12, name: 'root' }, { id: 42, name: 'Exports' }],
  pathLabel: '/Exports',
};

function CaptureWorkspace({ resources, libraryId = 7, playlists = [] }: {
  resources: EmbeddedBrowserCapturedResource[]; libraryId?: number; playlists?: readonly ToolWorkspaceMediaHlsRequest[];
}) {
  const [mode, setMode] = useState<ToolWorkspaceMediaMode>(playlists.length ? 'hls-download' : 'resources');
  const [activeHlsKey, onSelectHls] = useState<string | null>(null);
  const queue = useMediaProcessingQueue();
  const { dispatch } = queue;
  useEffect(() => dispatch({ type: 'add', inputs: capturedInputs(resources) }), [resources, dispatch]);
  return <ToolWorkspaceMedia activeMode={mode} hlsRequests={playlists} activeHlsKey={activeHlsKey} onSelectHls={onSelectHls} onRemoveHls={vi.fn()} mpdRequests={[]} activeMpdKey={null} onSelectMpd={vi.fn()} onRemoveMpd={vi.fn()}
    queue={queue} libraryId={libraryId} onModeChange={setMode} />;
}

let view: TestRenderer.ReactTestRenderer | undefined;

async function mountFiles(resources: EmbeddedBrowserCapturedResource[], bridge = {}, locale: AppLocale = 'en-US') {
  vi.stubGlobal('window', Object.assign(new EventTarget(), bridge));
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale={locale}><CaptureWorkspace resources={resources} /></I18nProvider>);
  });
  return view!.root;
}

function button(root: TestRenderer.ReactTestInstance, text: string) {
  return root.find(node => node.type === 'button' && node.children.includes(text));
}

beforeEach(() => {
  vi.clearAllMocks();
  target.fetchProviders.mockResolvedValue({
    defaultProvider: 'offline',
    providers: ['offline', 'selected'].map(alias => ({ alias, type: 'minio', label: alias, endpoint: 'server', bucket: 'media' })),
  });
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
});

it.each([
  ['en-US', 'Choose a media file', 'Compress video'], ['zh-CN', '选择媒体文件', '压缩视频'],
] as const)('adds a library video and compresses the selected queue entry in %s', async (locale, pick, compress) => {
  const processMediaSelection = vi.fn(async () => ({ ok: true, outputPath: '/downloads/clip-compressed.mp4' }));
  const reserveMediaStart = vi.fn().mockResolvedValue('compression-start');
  const releaseMediaStart = vi.fn().mockResolvedValue(undefined);
  const root = await mountFiles([], { electronAPI: { reserveMediaStart, releaseMediaStart },
    electronEmbeddedBrowser: { processMediaSelection } }, locale);
  const select = (id: number, name: string, ext: string) => {
    act(() => button(root, pick).props.onClick());
    const picker = root.findByType(LibraryNodePickerModal);
    const selection = { node: { id, libraryId: 7, parentId: 4, type: 'file', name, ext }, breadcrumb: [], pathLabel: '/' + name };
    expect(picker.props.displayMode).toBe('files');
    expect(picker.props.selectionDisabledReason(selection)).toBeUndefined();
    act(() => picker.props.onConfirm(selection));
  };
  expect(button(root, compress).props.disabled).toBe(true);
  select(8, 'clip', 'mp4');
  vi.mocked(getFileLink).mockResolvedValue('https://fixture.test/signed');
  await act(async () => button(root, compress).props.onClick());
  expect(reserveMediaStart).toHaveBeenCalledWith({ libraryId: 7, operation: 'compress', inputs: [JSON.stringify(['library', 'clip.mp4'])] });
  expect(processMediaSelection).toHaveBeenCalledWith(expect.objectContaining({
    operation: 'compress', startId: 'compression-start',
    file: { source: 'library', libraryId: 7, name: 'clip.mp4', url: 'https://fixture.test/signed' },
  }));
  expect(releaseMediaStart).toHaveBeenCalledWith('compression-start');
  select(9, 'sound', 'mp3');
  expect(button(root, compress).props.disabled).toBe(true);
  act(() => root.findByProps({ 'aria-label': 'clip.mp4' }).props.onChange());
  expect(button(root, compress).props.disabled).toBe(true);
});

it('checks the chosen bucket before merging and passes its alias together with the chosen library folder to the importer', async () => {
  const merge = vi.fn(async () => ({ ok: true, outputPath: '/staged/merged.mp4' }));
  const root = await mountFiles([video, audio], { electronEmbeddedBrowser: { mergeCapturedMseResources: merge } });
  expect(root.findAllByType(StorageProviderSelect)).toHaveLength(0);
  expect(target.fetchProviders).not.toHaveBeenCalled();
  await act(async () => button(root, 'Library').props.onClick());
  act(() => root.findByProps({ title: 'Choose a folder' }).props.onClick());
  act(() => root.findByType(LibraryNodePickerModal).props.onConfirm(exportsFolder));
  target.verify.mockResolvedValueOnce({ available: false, status: 'error' }).mockResolvedValueOnce({ available: true, status: 'ok' });
  target.createTemp.mockResolvedValue('/staged');
  await act(async () => { button(root, 'Merge').props.onClick(); });
  expect(target.verify).toHaveBeenCalledWith('offline', { forceRefresh: true });
  expect(target.createTemp).not.toHaveBeenCalled();
  expect(merge).not.toHaveBeenCalled();
  expect(root.findByProps({ role: 'alert' }).children.join('')).toContain('offline');
  const picker = root.findByType(StorageProviderSelect).findByType(CompactSelect);
  expect(picker.props.onChange).toBeUndefined();
  act(() => picker.props.onSelect('selected'));
  await act(async () => { button(root, 'Merge').props.onClick(); });
  expect(target.verify).toHaveBeenLastCalledWith('selected', { forceRefresh: true });
  expect(merge).toHaveBeenCalledOnce();
  expect(target.importOutput).toHaveBeenCalledWith('/staged/merged.mp4', {
    id: exportsFolder.node.id, pathLabel: exportsFolder.pathLabel, storageProvider: 'selected',
  }, '/staged');
});

it('commits the folder and bucket together on confirmation and switches only the bucket from the path', async () => {
  const root = await mountFiles([]);
  await act(async () => button(root, 'Library').props.onClick());
  const inline = () => root.findByProps({ className: 'path-field' }).findByType(StorageProviderSelect);
  const dialog = () => root.findByType(LibraryNodePickerModal);
  const chooseBucketInDialog = () => {
    act(() => root.findByProps({ title: 'Choose a folder' }).props.onClick());
    const select = dialog().findByType(StorageProviderSelect);
    expect(select.props.value).toBe('offline');
    act(() => select.props.onChange('selected'));
    expect(inline().props.value).toBe('offline');
  };
  chooseBucketInDialog();
  act(() => dialog().props.onCancel());
  expect(inline().props.value).toBe('offline');
  chooseBucketInDialog();
  act(() => dialog().props.onConfirm(exportsFolder));
  expect(inline().props.value).toBe('selected');
  act(() => inline().props.onChange('offline'));
  expect(root.findAllByType(LibraryNodePickerModal)).toHaveLength(0);
  expect(root.findByProps({ title: exportsFolder.pathLabel })).toBeTruthy();
  expect(inline().props.value).toBe('offline');
});

afterEach(() => {
  act(() => view?.unmount());
  view = undefined;
  vi.unstubAllGlobals();
});

it.each([
  { locale: 'zh-CN', resources: [video, audio], tabs: ['音视频文件', 'M3U8（HLS）', 'MPD（DASH）', '字幕'],
    save: '保存位置', library: '资料库', pick: '选择目录',
    columns: ['文件名（0）', '进度', '保存位置', '操作'], playlist: '播放清单' },
  { locale: 'en-US', resources: [], tabs: ['Audio & video files', 'M3U8 (HLS)', 'MPD (DASH)', 'Subtitles'],
    save: 'Save location', library: 'Library', pick: 'Choose a folder',
    columns: ['File name (0)', 'Progress', 'Save location', 'Actions'], playlist: 'Playlists' },
] as const)('shares one destination above the three processing pages in $locale', async ({
  locale, resources, tabs, save, library, pick, columns, playlist,
}) => {
  const root = await mountFiles([...resources], {}, locale);
  const tabList = root.find(node => node.type === 'div' && node.props.role === 'tablist');
  const controls = tabList.findAllByType('button');
  expect(controls.map(control => control.children.join(''))).toEqual(tabs);

  await act(async () => button(root, library).props.onClick());
  act(() => root.findByProps({ title: pick }).props.onClick());
  const picker = root.findByType(LibraryNodePickerModal);
  expect(picker.props.visible).toBe(true);
  act(() => picker.props.onConfirm(exportsFolder));

  for (const index of [0, 1, 2, 1, 0]) {
    const tab = controls[index];
    act(() => tab.props.onClick());
    const regions = root.findAll(node => typeof node.type === 'string' && (
      (node.props.role === 'group' && node.props['aria-label'] === save)
      || node.props.role === 'tablist' || node.props.role === 'tabpanel'
      || (node.props.role === 'status' && node.children.includes('FFmpeg'))
    ));
    expect(regions.map(node => node.props.role)).toEqual(['tablist', 'status', 'group', 'tabpanel']);
    const [, , destination, panel] = regions;
    expect(button(destination, library).props['aria-pressed']).toBe(true);
    expect(root.findByProps({ title: exportsFolder.pathLabel })).toBeTruthy();
    expect(tab.props['aria-selected']).toBe(true);
    expect(tab.props['aria-controls']).toBe(panel.props.id);
    expect(panel.props['aria-labelledby']).toBe(tab.props.id);
    expect(panel.findAll(node => node.type === 'button' && node.children.includes('M4A'))).toHaveLength(index === 0 ? 1 : 0);
    if (index === 1 || index === 2) {
      const overview = panel.findByType('table');
      expect(overview.props['aria-label']).toBe(playlist);
      expect(panel.findByType('h3').children).toEqual([playlist]);
      expect(overview.findByType('thead').findAllByType('th').map(cell => cell.children.join(''))).toEqual(columns);
      expect(overview.findAll(node => node.type === 'button' && node.props['aria-expanded'] !== undefined)).toHaveLength(0);
      expect(panel.findAllByType(ToolWorkspaceHls)).toHaveLength(0);
    }
  }
  for (const resource of resources) expect(JSON.stringify(view!.toJSON())).toContain(resource.url.split('/').pop());
});

it('restores the confirmed folder when reopening, including the current path and picker selection on every tab', async () => {
  const folder = exportsFolder.node;
  vi.mocked(getLibraryRootNodeId).mockResolvedValue(12);
  vi.mocked(fetchNodeDetailById).mockResolvedValue({ ...folder, name: 'Archive' });
  let root = await mountFiles([]);
  const picker = () => root.findByType(LibraryNodePickerModal);
  await act(async () => button(root, 'Library').props.onClick());
  act(() => root.findByProps({ title: 'Choose a folder' }).props.onClick());
  expect(picker().props.initialNodeId).toBeNull();
  act(() => picker().props.onConfirm(exportsFolder));
  expect(root.findByProps({ title: '/Exports' })).toBeTruthy();
  act(() => view!.unmount());

  root = await mountFiles([]);
  expect(button(root, 'Library').props['aria-pressed']).toBe(true);
  for (const name of ['M3U8 (HLS)', 'MPD (DASH)', 'Audio & video files']) {
    act(() => button(root, name).props.onClick());
    act(() => root.findByProps({ title: '/Archive' }).props.onClick());
    expect(picker().props.visible).toBe(true);
    expect(picker().props.initialNodeId).toBe(folder.id);
    act(() => picker().props.onCancel());
    expect(root.findAllByType(LibraryNodePickerModal)).toHaveLength(0);
  }

  const changeLibrary = async (libraryId: number) => {
    await act(async () => view!.update(
      <I18nProvider locale="en-US"><CaptureWorkspace resources={[]} libraryId={libraryId} /></I18nProvider>,
    ));
  };
  await changeLibrary(8);
  expect(button(root, 'Local').props['aria-pressed']).toBe(true);
  act(() => button(root, 'Library').props.onClick());
  act(() => root.findByProps({ title: 'Choose a folder' }).props.onClick());
  expect(picker().props.libraryId).toBe(8);
  expect(picker().props.initialNodeId).toBeNull();
  act(() => picker().props.onCancel());
  await changeLibrary(7);
  expect(button(root, 'Library').props['aria-pressed']).toBe(true);
  act(() => root.findByProps({ title: '/Archive' }).props.onClick());
  expect(picker().props.initialNodeId).toBe(folder.id);
});

it('waits for the remembered folder and asks for a destination if it has been deleted', async () => {
  let finishRootRead!: (id: number) => void;
  vi.mocked(getLibraryRootNodeId).mockImplementationOnce(() => new Promise(resolve => { finishRootRead = resolve; }));
  vi.mocked(fetchNodeDetailById).mockRejectedValueOnce(new Error('Folder was deleted'));
  let root = await mountFiles([video]);
  await act(async () => button(root, 'Library').props.onClick());
  act(() => root.findByProps({ title: 'Choose a folder' }).props.onClick());
  act(() => root.findByType(LibraryNodePickerModal).props.onConfirm(exportsFolder));
  act(() => view!.unmount());

  root = await mountFiles([video]);
  expect(button(root, 'Convert').props.disabled).toBe(true);
  await act(async () => finishRootRead(exportsFolder.node.parentId));
  expect(button(root, 'Convert').props.disabled).toBe(false);
  await act(async () => button(root, 'Convert').props.onClick());
  expect(root.findByProps({ title: 'Choose a folder' }).props['aria-invalid']).toBe(true);
});

it('starts two collapsed playlists, shows their separate progress and expands just one set of details', async () => {
  const playlists = ['alpha', 'beta'].map((name, id): ToolWorkspaceMediaHlsRequest => {
    const url = 'https://example.test/' + name + '/index.m3u8';
    const manifest = parseHlsManifest({ baseUrl: url, text: '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\n' + name + '.ts\n#EXT-X-ENDLIST' });
    return { id, kind: 'hls-download', resource: { ...video, id: name, kind: 'manifest', pageTitle: 'Concert',
      ext: 'm3u8', url }, manifest, plan: createHlsDownloadPlan({ manifest, manifestUrl: url }) };
  });
  type Host = Window['electronEmbeddedBrowser'];
  const stop = vi.fn();
  const subscribe = vi.fn<Host['onHlsTask']>(() => stop);
  const snapshots = vi.fn<Host['listHlsTaskSnapshots']>(async () => []);
  const finish: Array<() => void> = [];
  const download = vi.fn<Host['downloadHlsPlan']>(() => new Promise(resolve => finish.push(() => resolve({ ok: false, cancelled: true }))));
  vi.stubGlobal('window', Object.assign(new EventTarget(), { electronAPI: { getDownloadDirectory: async () => '/downloads' }, electronEmbeddedBrowser: {
    reserveTaskStart: async () => {}, releaseTaskStart: async () => {}, onHlsTask: subscribe, onHlsRetryReleased: () => () => undefined, listHlsTaskSnapshots: snapshots, downloadHlsPlan: download,
  } }));
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale="en-US"><CaptureWorkspace resources={[]} playlists={playlists} /></I18nProvider>,
      { createNodeMock: node => node.props.className?.includes('hls-playlist-detail-outlet') ? {} : null });
  });
  const root = view!.root;
  const disclosure = (name: string) => root.find(node => node.type === 'button' && node.props['aria-expanded'] !== undefined
    && node.props['aria-label']?.includes(name + '/index.m3u8'));
  const playlistRow = (name: string) => {
    let row: TestRenderer.ReactTestInstance | null = disclosure(name);
    while (row && row.type !== 'tr' && row.props.role !== 'row') row = row.parent;
    if (!row) throw new Error('Missing playlist row ' + name);
    return row;
  };
  const task = () => root.findByType(ToolWorkspaceHls).props.task;
  const toggle = (name: string) => act(() => disclosure(name).props.onClick());

  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(snapshots).toHaveBeenCalledTimes(1);
  expect(root.findAllByType(ToolWorkspaceHls)).toHaveLength(0);
  const location = (name: string) => playlistRow(name).findByProps({ className: 'playlist-destination-cell' });
  expect(location('alpha').children).toEqual(['This device']);
  expect(disclosure('alpha').props['aria-expanded']).toBe(false);
  await act(async () => { button(playlistRow('alpha'), 'Save').props.onClick(); });
  await act(async () => button(root, 'Library').props.onClick());
  act(() => root.findByProps({ title: 'Choose a folder' }).props.onClick());
  act(() => root.findByType(LibraryNodePickerModal).props.onConfirm(exportsFolder));
  expect(location('alpha').props.title).toContain('/downloads');
  expect(location('beta').children).toEqual(['Library']);
  target.createTemp.mockResolvedValueOnce('/staged/beta');
  target.verify.mockResolvedValueOnce({ available: true, status: 'ok' });
  await act(async () => { button(playlistRow('beta'), 'Save').props.onClick(); });
  await act(async () => button(root, 'Local').props.onClick());
  expect(location('alpha').children).toEqual(['This device']);
  expect(location('beta').props.title).toContain('/Exports');
  expect(location('beta').props.title).toContain('offline');
  expect(download.mock.calls.map(([, request]) => request.outputDirectoryPath)).toEqual(['/downloads', '/staged/beta']);
  expect(download.mock.calls.map(([, request]) => request.resourceId)).toEqual(['alpha', 'beta']);
  expect(root.findAllByType(ToolWorkspaceHls)).toHaveLength(0);
  act(() => button(root, 'Audio & video files').props.onClick());
  for (const [index, [, request]] of download.mock.calls.entries()) {
    act(() => subscribe.mock.calls[0][0]({
      requestId: request.requestId, manifestUrl: playlists[index].resource.url, mode: 'local-plan', revision: index + 1,
      stage: 'downloading-fragments', status: 'running', tabId: video.tabId, completedFragments: index + 1, totalFragments: 4,
    }));
  }
  act(() => button(root, 'M3U8 (HLS)').props.onClick());
  expect(download).toHaveBeenCalledTimes(2);
  expect(stop).not.toHaveBeenCalled();
  const progress = (name: string) => playlistRow(name).findByType('progress').props;
  expect(progress('alpha')).toMatchObject({ value: 1, max: 4 });
  expect(progress('beta')).toMatchObject({ value: 2, max: 4 });
  // End the two native requests before editing their settings.
  await act(async () => { finish.forEach(resolve => resolve()); });

  expect(location('beta').children).toEqual(['This device']);
  toggle('alpha');
  expect(root.findAllByType(ToolWorkspaceHls)).toHaveLength(1);
  expect(task().fragmentList.tracks[0].fragments[0].name).toContain('alpha.ts');
  act(() => task().handlers.onSetHlsSegmentQueryDraft('lang=fr'));
  toggle('beta');
  expect(disclosure('alpha').props['aria-expanded']).toBe(false);
  expect(task().hlsSegmentQueryDraft).toBe('');
  expect(task().fragmentList.tracks[0].fragments[0].name).toContain('beta.ts');
  act(() => task().handlers.onSetHlsSegmentQueryDraft('lang=en'));
  toggle('beta');
  expect(root.findAllByType(ToolWorkspaceHls)).toHaveLength(0);
  toggle('alpha');
  expect(task().hlsSegmentQueryDraft).toBe('lang=fr');
  act(() => button(root, 'MPD (DASH)').props.onClick());
  expect(root.findAllByType(ToolWorkspaceHls)).toHaveLength(0);
  act(() => button(root, 'M3U8 (HLS)').props.onClick());
  toggle('beta');
  expect(task().hlsSegmentQueryDraft).toBe('lang=en');
  act(() => view!.unmount());
  expect(stop).toHaveBeenCalledOnce();
});

it('places verification beside the AES-128 input when the playlist has an encrypted segment', async () => {
  const playlists = [true, false].map((encrypted, id): ToolWorkspaceMediaHlsRequest => {
    const name = encrypted ? 'encrypted.m3u8' : 'plain.m3u8';
    const url = 'https://example.test/' + name;
    const text = ['#EXTM3U', '#EXT-X-TARGETDURATION:4', '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      ...(encrypted ? [] : ['#EXT-X-KEY:METHOD=NONE']), '#EXTINF:4,', 'part.ts', '#EXT-X-ENDLIST'].join('\n');
    const manifest = parseHlsManifest({ baseUrl: url, text });
    return { id, kind: 'hls-download', resource: { ...video, id: name, name, url },
      manifest, plan: createHlsDownloadPlan({ manifest, manifestUrl: url }) };
  });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    atob, btoa, electronEmbeddedBrowser: { onHlsTask: () => () => {}, listHlsTaskSnapshots: async () => [] },
  }));
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale="en-US"><CaptureWorkspace resources={[]} playlists={playlists} /></I18nProvider>,
      { createNodeMock: node => node.props.className?.includes('hls-playlist-detail-outlet') ? {} : null });
  });
  const root = view!.root;
  const open = (name: string) => act(() => root.find(node => node.type === 'button' && node.props['aria-label'] === name).props.onClick());
  open('encrypted.m3u8');
  const controls = root.findByProps({ className: 'hls-key-controls' });
  const input = controls.findByType('input');
  const verify = () => button(controls, 'Verify key');
  expect(verify().props.disabled).toBe(false);
  act(() => input.props.onChange({ target: { value: 'abc' } }));
  expect(verify().props.disabled).toBe(true);
  expect(root.findByProps({ id: input.props['aria-describedby'] })).toBeTruthy();
  act(() => controls.find(node => node.type === 'button' && node.props['aria-label'] === 'Clear key').props.onClick());
  expect(input.props.value).toBe('');
  expect(verify().props.disabled).toBe(false);
  open('plain.m3u8');
  expect(root.findAll(node => node.type === 'button' && node.children.includes('Verify key'))).toHaveLength(0);
});

it('keeps keyboard focus and the active processing panel in sync', async () => {
  const root = await mountFiles([]);
  const tabs = root.findAll(node => node.type === 'button' && node.props.role === 'tab');
  const focus = vi.fn();
  const targets = tabs.map((_, index) => ({ focus: () => focus(index) }));
  const currentTarget = { parentElement: { querySelectorAll: () => targets } };

  for (const [key, index] of [['ArrowLeft', 3], ['Home', 0], ['ArrowRight', 1], ['End', 3]] as const) {
    const active = tabs.find(tab => tab.props.tabIndex === 0)!;
    const preventDefault = vi.fn();
    act(() => active.props.onKeyDown({ key, currentTarget, preventDefault }));
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenLastCalledWith(index);
    expect(tabs.filter(tab => tab.props.tabIndex === 0)).toEqual([tabs[index]]);
    const panel = root.find(node => typeof node.type === 'string' && node.props.role === 'tabpanel');
    expect(panel.props['aria-labelledby']).toBe(tabs[index].props.id);
  }
});

it('extracts the chosen text track with a fresh library link, preserving the shared output setting', async () => {
  const saveVideoSubtitle = vi.fn().mockResolvedValue({ status: 'saved', fileName: 'clip.srt' });
  const root = await mountFiles([], { electronAPI: { saveVideoSubtitle } }, 'zh-CN');
  act(() => button(root, '字幕').props.onClick());
  expect(root.findAllByProps({ role: 'group', 'aria-label': '保存位置' })).toHaveLength(0);
  expect(button(root, '另存为 SRT').props.disabled).toBe(true);
  act(() => button(root, '选择库内视频').props.onClick());
  const picker = root.findByType(LibraryNodePickerModal);
  const node = { libraryId: 7, id: 42, type: 'file', name: 'clip', ext: 'mkv' };
  expect(picker.props.selectionDisabledReason({ node: { ...node, ext: 'mp3' } })).toBe('media.subtitles.needVideo');
  vi.mocked(getFileLink).mockResolvedValueOnce('https://fixture.test/probe').mockResolvedValueOnce('https://fixture.test/export');
  const track = { codec: 'subrip', language: 'zho', title: '简体中文', supported: true, forced: false, isDefault: false };
  vi.mocked(probeVideoTracks).mockResolvedValueOnce({
    subtitles: [{ ...track, index: 1, codec: 'pgs', supported: false }, { ...track, index: 37 }, { ...track, index: 42 }],
    audio: null,
  });
  await act(async () => picker.props.onConfirm({ node }));
  expect(probeVideoTracks).toHaveBeenCalledWith('https://fixture.test/probe', 7, expect.any(AbortSignal));
  const select = root.findByType(CompactSelect);
  expect(select.props.value).toBe(37);
  expect(select.props.optionList[0].disabled).toBe(true);
  expect(select.props.optionList[1].label).not.toEqual(select.props.optionList[2].label);
  act(() => select.props.onChange(42));
  act(() => button(root, '音视频文件').props.onClick());
  expect(root.findAllByProps({ role: 'group', 'aria-label': '保存位置' }).length).toBeGreaterThan(0);
  act(() => button(root, '字幕').props.onClick());
  await act(async () => button(root, '另存为 SRT').props.onClick());
  expect(saveVideoSubtitle).toHaveBeenCalledWith({
    operation: 'extract', fileName: 'clip.mkv', streamIndex: 42, url: 'https://fixture.test/export',
    taskId: expect.any(String), libraryId: 7,
  });
  expect(JSON.stringify(view!.toJSON())).toContain('clip.srt');
});

it('cancels a local subtitle export on close and releases its preview grant', async () => {
  const url = 'omniflow-local-file://preview/export.mkv';
  let finish!: () => void;
  const saveVideoSubtitle = vi.fn<Window['electronAPI']['saveVideoSubtitle']>(() => new Promise(resolve => {
    finish = () => resolve({ status: 'cancelled' });
  }));
  const cancelVideoSubtitle = vi.fn().mockResolvedValue(undefined);
  const releaseLocalPreview = vi.fn().mockResolvedValue(undefined);
  const root = await mountFiles([], { electronAPI: {
    getDroppedFilePath: () => '/fixture/export.mkv',
    readLocalPreview: vi.fn().mockResolvedValue({ type: 'video', name: 'export.mkv', url }),
    saveVideoSubtitle, cancelVideoSubtitle, releaseLocalPreview,
  } });
  vi.mocked(probeVideoTracks).mockResolvedValueOnce({
    subtitles: [{ index: 8, language: 'eng', title: '', codec: 'ass', supported: true, forced: false, isDefault: true }],
    audio: null,
  });
  act(() => button(root, 'Subtitles').props.onClick());
  await act(async () => root.findByProps({ type: 'file' }).props.onChange({
    currentTarget: { files: [{ name: 'export.mkv' }] },
  }));
  expect(probeVideoTracks).toHaveBeenCalledWith(url, null, expect.any(AbortSignal));
  await act(async () => { void button(root, 'Save as SRT').props.onClick(); });
  expect(button(root, 'Save as SRT').props.disabled).toBe(true);
  act(() => view!.unmount());
  expect(cancelVideoSubtitle).toHaveBeenCalledWith(saveVideoSubtitle.mock.calls[0][0].taskId);
  expect(releaseLocalPreview).toHaveBeenCalledWith(url);
  await act(async () => finish());
});

it('uses only a preview grant to add a UTF-8 track, rejects oversized input, and releases the grant on clear', async () => {
  const url = 'omniflow-local-file://preview/sample.mkv';
  const saveVideoSubtitle = vi.fn().mockResolvedValue({ status: 'exists' });
  const releaseLocalPreview = vi.fn().mockResolvedValue(undefined);
  const root = await mountFiles([], { electronAPI: {
    getDroppedFilePath: () => '/fixture/video.mkv',
    readLocalPreview: vi.fn().mockResolvedValue({ type: 'video', name: 'video.mkv', url }),
    saveVideoSubtitle, releaseLocalPreview,
  } });
  act(() => button(root, 'Subtitles').props.onClick());
  act(() => button(root, 'Add subtitles').props.onClick());
  const [videoPicker, textPicker] = root.findAllByProps({ type: 'file' });
  await act(async () => videoPicker.props.onChange({ currentTarget: { files: [{ name: 'video.mkv' }] } }));
  expect(probeVideoTracks).not.toHaveBeenCalled();
  const text = '1\n00:00:00,000 --> 00:00:01,000\nSubtitle\n';
  const arrayBuffer = vi.fn().mockResolvedValue(new TextEncoder().encode(text).buffer);
  const choose = (size: number) => act(() => textPicker.props.onChange({
    currentTarget: { files: [{ name: 'test.SRT', size, arrayBuffer }] },
  }));
  choose(8 * 1024 * 1024 + 1);
  await act(async () => button(root, 'Save as MKV').props.onClick());
  expect(arrayBuffer).not.toHaveBeenCalled();
  expect(saveVideoSubtitle).not.toHaveBeenCalled();
  arrayBuffer.mockResolvedValueOnce(new TextEncoder().encode('Missing timing data').buffer);
  choose(19);
  await act(async () => button(root, 'Save as MKV').props.onClick());
  expect(saveVideoSubtitle).not.toHaveBeenCalled();
  choose(text.length);
  act(() => root.findByType(CompactSelect).props.onChange('eng'));
  await act(async () => button(root, 'Save as MKV').props.onClick());
  expect(saveVideoSubtitle).toHaveBeenCalledWith({
    operation: 'add', fileName: 'video.mkv', url, format: 'srt', text, language: 'eng', taskId: expect.any(String), libraryId: 7,
  });
  expect(JSON.stringify(view!.toJSON())).toContain('already exists');
  act(() => button(root, 'Clear').props.onClick());
  expect(releaseLocalPreview).toHaveBeenCalledWith(url);
  expect(button(root, 'Save as MKV').props.disabled).toBe(true);
});

it.each([
  { entry: 'empty selection', resources: [], merge: false, convert: false },
  { entry: 'one file', resources: [video], merge: false, convert: true },
  { entry: 'M4S pair', resources: [video, audio], merge: true, convert: false },
  { entry: 'unrelated tracks', resources: [video, { ...audio, tabId: 'other-tab' }], merge: false, convert: false },
])('keeps the same actions for either destination with $entry', async ({ resources, merge, convert }) => {
  const root = await mountFiles(resources);
  for (const target of ['Local', 'Library']) {
    act(() => button(root, target).props.onClick());
    expect(button(root, target).props['aria-pressed']).toBe(true);
    expect(button(root, 'Merge').props.disabled).toBe(!merge);
    expect(button(root, 'Convert').props.disabled).toBe(!convert);
    expect(root.findByType(CompactActionSelect).props.disabled).toBe(!convert);
  }
});

it('remembers the custom extension across presets and sends the selected format and local folder to the desktop', async () => {
  const directory = '/chosen/media';
  const transcode = vi.fn(async (_tabId: string, { suggestedFileName }: { suggestedFileName: string }) => ({
    ok: true, outputPath: `${directory}/${suggestedFileName}`,
  }));
  const root = await mountFiles([video], {
    electronAPI: {
      getDownloadDirectory: async () => '/default/downloads',
      pickDownloadDirectory: async () => ({ canceled: false, directoryPath: directory }),
    },
    electronEmbeddedBrowser: { transcodeCapturedResource: transcode },
  });
  const extensionFields = () => root.findAll(node => node.type === 'input' && node.props['aria-label'] === 'Custom file extension');
  expect(button(root, 'M4A').props['aria-pressed']).toBe(true);
  expect(extensionFields()).toHaveLength(0);
  act(() => button(root, 'Custom').props.onClick());
  act(() => extensionFields()[0].props.onChange({ target: { value: '.FLAC' } }));
  act(() => button(root, 'MP3').props.onClick());
  expect(extensionFields()).toHaveLength(0);
  await act(async () => root.findByProps({ title: '/default/downloads' }).props.onClick());
  await act(async () => button(root, 'Convert').props.onClick());
  expect(transcode).toHaveBeenLastCalledWith('tab', expect.objectContaining({
    outputFormat: 'mp3', outputDirectoryPath: directory, resourceId: video.id, useSystemSaveDialog: false,
  }));
  act(() => button(root, 'Custom').props.onClick());
  expect(extensionFields()[0].props.value).toBe('FLAC');
  await act(async () => button(root, 'Convert').props.onClick());
  expect(transcode).toHaveBeenLastCalledWith('tab', expect.objectContaining({
    outputFormat: 'flac', outputDirectoryPath: directory, suggestedFileName: 'video.flac',
  }));
  act(() => button(root, 'Library').props.onClick());
  await act(async () => button(root, 'Convert').props.onClick());
  expect(root.findByProps({ 'aria-invalid': true }).props['aria-describedby']).toBeTruthy();
  expect(transcode).toHaveBeenCalledTimes(2);
});

it('passes only the checked file to conversion and keeps the remaining records available', async () => {
  const transcode = vi.fn(async () => ({ ok: true, outputPath: '/tmp/checked.m4a' }));
  const root = await mountFiles([video, audio, { ...audio, id: 'extra', name: 'extra.m4s' }], {
    electronEmbeddedBrowser: { transcodeCapturedResource: transcode },
  });
  expect(button(root, 'Merge').props.disabled).toBe(true);
  act(() => root.findByProps({ 'aria-label': 'extra.m4s' }).props.onChange());
  expect(button(root, 'Merge').props.disabled).toBe(false);
  act(() => root.findByProps({ 'aria-label': 'video.m4s' }).props.onChange());
  await act(async () => button(root, 'Convert').props.onClick());
  expect(transcode).toHaveBeenCalledWith(audio.tabId, expect.objectContaining({ resourceId: audio.id }));
  act(() => root.findByProps({ 'aria-label': 'Remove audio.m4s from the list' }).props.onClick());
  expect(button(root, 'Convert').props.disabled).toBe(true);
  expect(root.findAll(node => node.type === 'input' && node.props.type === 'checkbox')).toHaveLength(3);
});

it('extracts only the requested track from the checked file independently of the conversion preset', async () => {
  const processMediaSelection = vi.fn(async () => ({ ok: true, outputPath: '/chosen/media/output' }));
  const root = await mountFiles([video, audio], {
    electronAPI: {
      getDownloadDirectory: async () => '/downloads',
      pickDownloadDirectory: async () => ({ canceled: false, directoryPath: '/chosen/media' }),
    },
    electronEmbeddedBrowser: { processMediaSelection },
  });
  act(() => root.findByProps({ 'aria-label': 'audio.m4s' }).props.onChange());
  act(() => button(root, 'Custom').props.onClick());
  await act(async () => root.findByProps({ title: '/downloads' }).props.onClick());
  const extractControl = () => root.findByType(CompactActionSelect).findByType(CompactSelect);
  expect(root.findByType(CompactActionSelect).props.options).toMatchObject([
    { label: 'Audio only (M4A)', value: 'audio', icon: { props: { alt: 'audio' } } },
    { label: 'Silent video (MP4)', value: 'video', icon: { props: { alt: 'video' } } },
  ]);
  for (const track of ['audio', 'audio', 'video']) {
    expect(extractControl().props.value).toBe('');
    await act(async () => extractControl().props.onChange(track));
    expect(processMediaSelection).toHaveBeenLastCalledWith({ operation: 'extract', track,
      file: { source: 'capture', tabId: video.tabId, resourceId: video.id }, outputDirectoryPath: '/chosen/media' });
  }
  act(() => button(root, 'Library').props.onClick());
  await act(async () => extractControl().props.onChange('audio'));
  expect(root.findByProps({ 'aria-invalid': true }).props['aria-describedby']).toBeTruthy();
  expect(processMediaSelection).toHaveBeenCalledTimes(3);
});


it('keeps an unfinished format draft on an otherwise empty resource page until the field is cleared', async () => {
  const session = new ToolSession('format-draft', 7);
  vi.stubGlobal('window', new EventTarget());
  await act(async () => {
    view = TestRenderer.create(<ToolSessionContext.Provider value={session}>
      <I18nProvider locale="en-US"><CaptureWorkspace resources={[]} /></I18nProvider>
    </ToolSessionContext.Provider>);
  });
  const root = view!.root;
  act(() => button(root, 'Custom').props.onClick());
  const input = root.findByProps({ 'aria-label': 'Custom file extension' });
  expect(getRetainedToolWorkspaces()).not.toContain(session);
  act(() => input.props.onChange({ target: { value: 'flac' } }));
  expect(getRetainedToolWorkspaces()).toContain(session);
  act(() => input.props.onChange({ target: { value: '' } }));
  expect(getRetainedToolWorkspaces()).not.toContain(session);
});
