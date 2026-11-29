import type { MouseEvent } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext, type WorkspaceFileLabelPicker } from '@/contexts/library-workspace-controls.context';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { getFileLabelPresetAction } from '@/shared/file-label-presets';
import { useAsmrFileMenu } from './use-asmr-file-menu';

const mocks = vi.hoisted(() => ({
  openNativeMenu: vi.fn(),
  pickDownloadDirectoryFromDesktop: vi.fn(),
  downloadUrlToDesktopPath: vi.fn(),
  getFileLink: vi.fn(),
  locateNodeInDirectoryTree: vi.fn(),
  showNodeProperties: vi.fn(),
}));

vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/features/file-explorer/services/desktop-download.api', () => ({
  pickDownloadDirectoryFromDesktop: mocks.pickDownloadDirectoryFromDesktop,
  downloadUrlToDesktopPath: mocks.downloadUrlToDesktopPath,
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: mocks.getFileLink }));
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ locateNodeInDirectoryTree: mocks.locateNodeInDirectoryTree }));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: mocks.showNodeProperties }),
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { success: vi.fn(), error: vi.fn() } }));

const file = { id: 12, label: 'sample.unsupported' };
const event = {
  clientX: 21, clientY: 34, preventDefault: vi.fn(), stopPropagation: vi.fn(),
} as unknown as MouseEvent;

function mountMenu(fileLabelPicker?: WorkspaceFileLabelPicker) {
  let menu!: ReturnType<typeof useAsmrFileMenu>;
  let view!: TestRenderer.ReactTestRenderer;
  function Probe({ enabled = true, resourceScope = 3 }: { enabled?: boolean; resourceScope?: number }) {
    menu = useAsmrFileMenu({ enabled, libraryId: 7, resourceScope });
    return null;
  }
  const render = (enabled = true, resourceScope = 3) => <LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker }}>
    <Probe enabled={enabled} resourceScope={resourceScope} />
  </LibraryWorkspaceControlsContext.Provider>;
  act(() => { view = TestRenderer.create(render()); });
  return {
    get fallback() { return menu.fallback; },
    open: (target: Parameters<typeof menu.open>[1] = file) => act(() => menu.open(event, target)),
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
        { key: 'download', label: '下载', actionIcon: 'download' },
        { key: 'locate', label: '在目录树中定位', actionIcon: 'locate-in-tree' },
        { key: 'properties', label: '属性', actionIcon: 'props' },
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
    expect(menu.fallback?.items.map(item => item.key)).toEqual(['download', 'locate', 'properties']);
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
