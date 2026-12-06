import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { MouseEvent } from 'react';
import { expect, it, vi } from 'vitest';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { useBookmarkContextMenu } from './useBookmarkContextMenu';

vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
const folder: BrowserBookmarkItem = { id: 51, kind: 'folder', title: 'Fixture', ownerUserId: 2, sortOrder: 0 };
const event = { preventDefault: vi.fn(), stopPropagation: vi.fn(), clientX: 22, clientY: 33 } as unknown as MouseEvent;

it('routes bookmark actions to the initiating window and ignores native results after replacement or unmount', async () => {
  let open!: ReturnType<typeof useBookmarkContextMenu>;
  let view!: ReactTestRenderer;
  function Fixture() {
    open = useBookmarkContextMenu('window-2');
    return null;
  }
  act(() => { view = create(<Fixture />); });
  function request(item: BrowserBookmarkItem | null, inManager = false) {
    let resolve!: (value: NativeDirectoryMenuResult) => void;
    const result = new Promise<NativeDirectoryMenuResult>(done => { resolve = done; });
    const cancel = vi.fn().mockResolvedValue(true);
    vi.mocked(openNativeMenu).mockReturnValueOnce({ result, cancel });
    const outcome = open(event, item, inManager);
    const options = vi.mocked(openNativeMenu).mock.lastCall![0];
    expect(options).toMatchObject({ workspaceWindowId: 'window-2', x: 22, y: 33 });
    const keys = options.items.map(entry => entry.key);
    return { outcome, cancel, keys, resolve };
  }

  const background = request(null);
  expect(background.keys).toEqual(['add-bookmark', 'add-folder', 'manage']);
  const nested = request(folder);
  expect(nested.keys).toEqual(['edit', 'add-bookmark', 'add-folder', 'manage', 'delete']);
  expect(background.cancel).toHaveBeenCalledOnce();
  background.resolve({ type: 'action', key: 'manage' });
  nested.resolve({ type: 'action', key: 'edit' });
  await expect(background.outcome).resolves.toBeNull();
  await expect(nested.outcome).resolves.toBe('edit');

  const link = { ...folder, kind: 'url' as const };
  const bar = request(link);
  expect(bar.keys).toEqual(['edit', 'manage', 'delete']);
  bar.resolve({ type: 'cancel' });
  await expect(bar.outcome).resolves.toBeNull();

  const url = request(link, true);
  expect(url.keys).toEqual(['edit', 'delete']);
  act(() => view.unmount());
  expect(url.cancel).toHaveBeenCalledOnce();
  url.resolve({ type: 'action', key: 'delete' });
  await expect(url.outcome).resolves.toBeNull();
});
