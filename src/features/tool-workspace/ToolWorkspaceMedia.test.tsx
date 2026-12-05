import { useEffect, useState, type ComponentProps, type PropsWithChildren } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CompactActionSelect, CompactSelect } from '@/components/ui/compact-select';
import { I18nProvider } from '@/shared/i18n/react';
import type { AppLocale } from '@/shared/i18n/locale';
import { LibraryNodePickerModal, type LibraryNodePickerSelection } from '@/features/file-explorer';
import { fetchNodeDetailById, getLibraryRootNodeId } from '@/features/file-explorer/services/file.api';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import { capturedInputs, useMediaProcessingQueue } from './media-processing-queue';
import { StorageProviderSelect } from '@/features/file-explorer/components/directory-tree/modals/StorageProviderSelect';
import ToolWorkspaceMedia from './ToolWorkspaceMedia';
import type { ToolWorkspaceMediaMode } from './types';

vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ children, disabled, onClick }: ComponentProps<'button'>) =>
    <button disabled={disabled} onClick={onClick}>{children}</button>,
  Input: () => <input />,
  Select: () => null,
  Popover: ({ children }: PropsWithChildren) => <>{children}</>,
  Empty: ({ title }: { title: string }) => <h3>{title}</h3>,
  Toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/features/file-explorer', () => ({
  LibraryNodePickerModal: ({ visible, footerStart }: ComponentProps<typeof LibraryNodePickerModal>) =>
    visible ? <div role="dialog">{footerStart}</div> : null,
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: vi.fn(), getLibraryRootNodeId: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 31 } }) }));
vi.mock('@/features/media-tools/FfmpegStatus', () => ({ default: () => <span role="status">FFmpeg</span> }));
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

function CaptureWorkspace({ resources, libraryId = 7 }: { resources: EmbeddedBrowserCapturedResource[]; libraryId?: number }) {
  const [mode, setMode] = useState<ToolWorkspaceMediaMode>('resources');
  const queue = useMediaProcessingQueue();
  const { dispatch } = queue;
  useEffect(() => dispatch({ type: 'add', inputs: capturedInputs(resources) }), [resources, dispatch]);
  return <ToolWorkspaceMedia activeMode={mode} hlsRequest={null} mpdRequest={null}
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
  { locale: 'zh-CN', resources: [video, audio], tabs: ['音视频文件', 'M3U8（HLS）', 'MPD（DASH）'],
    save: '保存位置', library: '资料库', pick: '选择目录',
    listTitle: '分片清单', columns: ['序号', '文件名（0）', '时长', '状态'],
    retry: '重试全部失败分片', download: '下载并导入' },
  { locale: 'en-US', resources: [], tabs: ['Audio & video files', 'M3U8 (HLS)', 'MPD (DASH)'],
    save: 'Save location', library: 'Library', pick: 'Choose a folder',
    listTitle: 'Segment list', columns: ['No.', 'File name (0)', 'Duration', 'Status'],
    retry: 'Retry all failed segments', download: 'Download and import' },
] as const)('shares one destination above the three processing pages in $locale', async ({
  locale, resources, tabs, save, library, pick, listTitle, columns, retry, download,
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
    if (index === 1) {
      const heading = panel.findByType('h3');
      const table = panel.findByType('table');
      const header = table.findByType('thead');
      expect(heading.children.join('')).toBe(listTitle);
      expect(table.props['aria-labelledby']).toBe(heading.props.id);
      expect(table.props['aria-rowcount']).toBe(1);
      expect(header.findAllByType('th').slice(0, 4).map(column => column.children.join(''))).toEqual(columns);
      expect(header.findByProps({ 'aria-label': retry }).props.disabled).toBe(true);
      expect(button(panel, download).props.disabled).toBe(true);
    } else if (index === 2) {
      const table = panel.findByType('table');
      expect(panel.findByType('h3').children).toEqual([listTitle]);
      expect(table.props['aria-rowcount']).toBe(1);
      expect(table.findByType('thead').findAllByType('th').map(cell => cell.children.join(''))).toContain(columns[1]);
      expect(button(panel, download).props.disabled).toBe(true);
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

it('keeps keyboard focus and the active processing panel in sync', async () => {
  const root = await mountFiles([]);
  const tabs = root.findAll(node => node.type === 'button' && node.props.role === 'tab');
  const focus = vi.fn();
  const targets = tabs.map((_, index) => ({ focus: () => focus(index) }));
  const currentTarget = { parentElement: { querySelectorAll: () => targets } };

  for (const [key, index] of [['ArrowLeft', 2], ['Home', 0], ['ArrowRight', 1], ['End', 2]] as const) {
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
