import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryContextMenuOverlayProps } from '@/service/overlay/types';
import type { NativeDirectoryMenuRequest, NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { openDirectoryContextMenu } from './directory-menu-presenter';

const props: DirectoryContextMenuOverlayProps = {
  x: 12, y: 34, position: 'rightBottom',
  boundaryRect: null, deleteCount: 1, isFolder: true, node: null, submenuPreferredHorizontal: 'right',
};

function setup() {
  const open = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>();
  const cancel = vi.fn().mockResolvedValue(true);
  const overlay = { open: vi.fn().mockResolvedValue({ type: 'cancel' }), cancel: vi.fn().mockResolvedValue(true) };
  vi.stubGlobal('window', { electronDirectoryMenu: { open, cancel }, electronOverlay: overlay });
  return { open, cancel, overlay };
}

afterEach(() => vi.unstubAllGlobals());

describe('directory menu session', () => {
  it('sends display data and resolves a selection through the captured commands', async () => {
    const { open, overlay } = setup();
    open.mockResolvedValue({ type: 'action', key: 'new-folder' });
    const session = openDirectoryContextMenu(props, 'outline');
    expect(open.mock.calls[0][0]).toMatchObject({
      x: 12,
      y: 34,
      iconTheme: 'outline',
      items: expect.arrayContaining([{ key: 'new-folder', label: '新建文件夹', actionIcon: 'new-folder' }]),
    });
    await expect(session.result).resolves.toEqual({ type: 'action', action: 'omniflow.node.new-folder' });
    expect(overlay.open).not.toHaveBeenCalled();
  });

  it('falls back on a rejected native menu without losing the original props', async () => {
    const { open, overlay } = setup();
    open.mockRejectedValue(new Error('invalid directory menu request'));
    await expect(openDirectoryContextMenu(props, 'material').result).resolves.toEqual({ type: 'cancel' });
    expect(overlay.open).toHaveBeenCalledWith('directory-context-menu', props, expect.any(String));
  });

  it('does not bring back a dismissed menu when the native request fails', async () => {
    const { open, cancel, overlay } = setup();
    open.mockRejectedValue(new Error('invalid directory menu request'));
    const session = openDirectoryContextMenu(props, 'material');
    await session.cancel();
    await expect(session.result).resolves.toEqual({ type: 'cancel' });
    expect(cancel).toHaveBeenCalledWith(open.mock.calls[0][0].requestId);
    expect(overlay.open).not.toHaveBeenCalled();
  });
});
