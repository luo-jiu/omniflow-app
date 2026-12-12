import type { MouseEvent } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext, type WorkspaceFileLabelPicker } from '@/contexts/library-workspace-controls.context';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { getFileLabelPresetAction } from '@/shared/file-label-presets';
import type { AppLocale } from '@/shared/i18n/locale';
import { I18nProvider } from '@/shared/i18n/react';
import { useAsmrFileMenu } from './use-asmr-file-menu';

const mocks = vi.hoisted(() => ({
  openNativeMenu: vi.fn(),
  pickDownloadDirectoryFromDesktop: vi.fn(),
  downloadUrlToDesktopPath: vi.fn(),
  ensureDesktopDirectory: vi.fn(),
  getAllDescendantsByNodeId: vi.fn(),
  getFileLink: vi.fn(),
  locateNodeInDirectoryTree: vi.fn(),
  showNodeProperties: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/features/file-explorer/services/desktop-download.api', () => ({
  pickDownloadDirectoryFromDesktop: mocks.pickDownloadDirectoryFromDesktop,
  downloadUrlToDesktopPath: mocks.downloadUrlToDesktopPath,
  ensureDesktopDirectory: mocks.ensureDesktopDirectory,
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  getFileLink: mocks.getFileLink,
  getAllDescendantsByNodeId: mocks.getAllDescendantsByNodeId,
}));
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ locateNodeInDirectoryTree: mocks.locateNodeInDirectoryTree }));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: mocks.showNodeProperties }),
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { success: mocks.toastSuccess, error: mocks.toastError } }));

const file = { id: 12, label: 'sample.unsupported' };
const event = {
  clientX: 21, clientY: 34, preventDefault: vi.fn(), stopPropagation: vi.fn(),
} as unknown as MouseEvent;

function mountMenu(fileLabelPicker?: WorkspaceFileLabelPicker) {
  let menu!: ReturnType<typeof useAsmrFileMenu>;
  let view!: TestRenderer.ReactTestRenderer;
  let locale: AppLocale = 'zh-CN';
  function Probe({ enabled = true, resourceScope = 3 }: { enabled?: boolean; resourceScope?: number }) {
    menu = useAsmrFileMenu({ enabled, libraryId: 7, resourceScope });
    return null;
  }
  const render = (enabled = true, resourceScope = 3) => <I18nProvider locale={locale}>
    <LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker }}>
      <Probe enabled={enabled} resourceScope={resourceScope} />
    </LibraryWorkspaceControlsContext.Provider>
  </I18nProvider>;
  act(() => { view = TestRenderer.create(render()); });
  return {
    get fallback() { return menu.fallback; },
    open: (target: Parameters<typeof menu.open>[1] = file) => act(() => menu.open(event, target)),
    setLocale: (next: AppLocale) => act(() => { locale = next; view.update(render()); }),
    changeDirectory: () => act(() => view.update(render(true, 8))),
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

describe('ASMR file row context menu', () => {
  it('reopens in English, preserving folder and file action ids in native and fallback paths', async () => {
    const openPicker = vi.fn();
    const menu = mountMenu({ libraryId: 7, open: openPicker });
    const folder = { id: 14, label: '合集子目录', openFolder: vi.fn() };
    const chinese = nextNativeSelection();
    menu.open(folder);
    expect(mocks.openNativeMenu).toHaveBeenLastCalledWith(expect.objectContaining({ items: expect.arrayContaining([
      { key: 'open', label: '打开', actionIcon: 'open' },
    ]) }));
    await chinese.select('open');
    expect(folder.openFolder).toHaveBeenCalledOnce();

    menu.setLocale('en-US');
    const english = nextNativeSelection();
    menu.open(folder);
    expect(mocks.openNativeMenu).toHaveBeenLastCalledWith(expect.objectContaining({ items: expect.arrayContaining([
      { key: 'open', label: 'Open', actionIcon: 'open' },
      { key: 'download', label: 'Download', actionIcon: 'download' },
      { key: 'locate', label: 'Show in file tree', actionIcon: 'locate-in-tree' },
      { key: 'properties', label: 'Properties', actionIcon: 'props' },
      { key: 'file-labels', label: 'Tags…', actionIcon: 'file-labels' },
    ]) }));
    await english.select('locate');
    expect(mocks.locateNodeInDirectoryTree).toHaveBeenLastCalledWith({ libraryId: 7, nodeId: folder.id });

    const original = { id: file.id, label: '原样文件.txt' };
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ directoryPath: '/原样目录' });
    mocks.getFileLink.mockResolvedValue('https://test.invalid/file');
    menu.open(original);
    const download = menu.fallback?.items.find(item => item.key === 'download');
    if (!download || !('onClick' in download)) throw new Error('Missing fallback download action');
    expect(download.label).toBe('Download');
    await act(async () => { await download.onClick(); });
    expect(mocks.getFileLink).toHaveBeenCalledWith(original.id, 7);
    expect(mocks.downloadUrlToDesktopPath).toHaveBeenCalledWith('https://test.invalid/file', '/原样目录', original.label);
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Finished downloading 原样文件.txt');
    menu.unmount();
  });

  it('localizes a missing download link and keeps canceled destination dialogs silent', async () => {
    const menu = mountMenu();
    menu.setLocale('en-US');
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValueOnce({ canceled: true, directoryPath: '' })
      .mockResolvedValueOnce({ canceled: false, directoryPath: '/downloads' });
    mocks.getFileLink.mockResolvedValue('');
    const cancel = nextNativeSelection();
    menu.open();
    await cancel.select('download');
    expect(mocks.getFileLink).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();

    const missing = nextNativeSelection();
    menu.open();
    await missing.select('download');
    expect(mocks.toastError).toHaveBeenCalledWith("Couldn't get a link to this file");
    expect(mocks.downloadUrlToDesktopPath).not.toHaveBeenCalled();
    menu.unmount();
  });

  it.each(['COMIC', 'VIDEO'])('only allows opening, locating and inspecting a %s collection', (builtInType) => {
    const menu = mountMenu();
    menu.open({ id: 14, label: '合集', openFolder: vi.fn(), builtInType, archiveMode: 1 });
    expect(menu.fallback?.items.map(item => item.key)).toEqual(['open', 'properties', 'locate']);
    menu.unmount();
  });

  it('downloads a subdirectory with its original name and children without opening it', async () => {
    const menu = mountMenu();
    const session = nextNativeSelection();
    const folder = { id: 14, label: '合集子目录', openFolder: vi.fn() };
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ directoryPath: '/downloads' });
    mocks.getAllDescendantsByNodeId.mockResolvedValue([
      { id: 14, libraryId: 7, type: 'dir', name: '合集子目录', parentId: 9 },
      { id: 15, libraryId: 7, type: 'file', name: '第一首', ext: 'flac', parentId: 14 },
    ]);
    mocks.getFileLink.mockResolvedValue('https://test.invalid/song');
    menu.open(folder);
    await session.select('download');
    expect(folder.openFolder).not.toHaveBeenCalled();
    expect(mocks.getAllDescendantsByNodeId).toHaveBeenCalledWith(14, 7);
    expect(mocks.ensureDesktopDirectory).toHaveBeenCalledWith('/downloads', '合集子目录');
    expect(mocks.downloadUrlToDesktopPath).toHaveBeenCalledWith('https://test.invalid/song', '/downloads', '合集子目录/第一首.flac');
    menu.unmount();
  });

  it('downloads a right-clicked file even when it has no preview', async () => {
    const menu = mountMenu();
    const session = nextNativeSelection();
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ directoryPath: '/downloads' });
    mocks.getFileLink.mockResolvedValue('https://test.invalid/file');
    menu.open();
    await session.select('download');
    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      x: 21, y: 34,
      items: [
        { key: 'properties', label: '属性', actionIcon: 'props' },
        { key: 'locate', label: '在目录树中定位', actionIcon: 'locate-in-tree' },
        { key: 'download', label: '下载', actionIcon: 'download' },
      ],
    }));
    expect(mocks.getFileLink).toHaveBeenCalledWith(file.id, 7);
    expect(mocks.downloadUrlToDesktopPath).toHaveBeenCalledWith('https://test.invalid/file', '/downloads', file.label);
    menu.unmount();
  });

  it('dismisses the native menu on path change and ignores its late response', async () => {
    const menu = mountMenu();
    const session = nextNativeSelection();
    menu.open();
    menu.changeDirectory();
    await session.select('locate');
    expect(session.cancel).toHaveBeenCalledOnce();
    expect(mocks.locateNodeInDirectoryTree).not.toHaveBeenCalled();
    menu.unmount();
  });

  it('runs a fallback menu action against the same file row and closes the menu', async () => {
    const menu = mountMenu();
    menu.open();
    const properties = menu.fallback?.items.find(item => item.key === 'properties');
    expect(properties && 'onClick' in properties).toBe(true);
    if (properties && 'onClick' in properties) {
      await act(async () => { properties.onClick?.(); });
    }
    expect(mocks.showNodeProperties).toHaveBeenCalledWith(file);
    expect(menu.fallback).toBeNull();
    menu.unmount();
  });

  it('keeps the same file actions when opening the native menu fails', async () => {
    const menu = mountMenu();
    mocks.openNativeMenu.mockReturnValueOnce({
      result: Promise.reject(new Error('native menu unavailable')),
      cancel: vi.fn(),
    });
    menu.open();
    await act(async () => {});
    expect(menu.fallback?.items.map(item => item.key)).toEqual(['properties', 'locate', 'download']);
    menu.unmount();
  });

  it('does not begin writing if the tab is hidden while waiting for the download URL', async () => {
    const menu = mountMenu();
    const session = nextNativeSelection();
    let resolveUrl!: (url: string) => void;
    mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ directoryPath: '/downloads' });
    mocks.getFileLink.mockReturnValue(new Promise<string>(resolve => { resolveUrl = resolve; }));
    menu.open();
    await session.select('download');
    menu.deactivate();
    await act(async () => { resolveUrl('https://test.invalid/file'); });
    expect(mocks.downloadUrlToDesktopPath).not.toHaveBeenCalled();
    menu.unmount();
  });

  it('labels the actual folder or file row and ignores the previous path’s native color reply', async () => {
    const openPicker = vi.fn();
    const togglePreset = vi.fn();
    const menu = mountMenu({ libraryId: 7, open: openPicker, togglePreset });
    const session = nextNativeSelection();
    const folder = { id: 14, label: '合集子目录', openFolder: vi.fn() };
    menu.open(folder);
    expect(mocks.openNativeMenu).toHaveBeenCalledWith(expect.objectContaining({
      items: expect.arrayContaining([expect.objectContaining({ key: 'file-labels', label: '标签…', actionIcon: 'file-labels' })]),
    }));
    await session.select('file-labels');
    expect(openPicker).toHaveBeenLastCalledWith(folder.id, folder.label);
    expect(folder.openFolder).not.toHaveBeenCalled();

    const nativeColor = nextNativeSelection();
    menu.open(file);
    await nativeColor.select(getFileLabelPresetAction('green'));
    expect(togglePreset).toHaveBeenLastCalledWith(file.id, 'green');

    menu.open(file);
    const action = menu.fallback?.items.find(item => item.key === 'file-labels');
    if (!action || !('onClick' in action)) throw new Error('Missing fallback file label action');
    await act(async () => { action.onClick?.(); });
    expect(openPicker).toHaveBeenLastCalledWith(file.id, file.label);

    const stale = nextNativeSelection();
    menu.open(folder);
    menu.changeDirectory();
    await stale.select(getFileLabelPresetAction('red'));
    expect(stale.cancel).toHaveBeenCalledOnce();
    expect(openPicker).toHaveBeenCalledTimes(2);
    expect(togglePreset).toHaveBeenCalledOnce();
    menu.unmount();
  });
});
