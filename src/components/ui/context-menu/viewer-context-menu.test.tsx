import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { useViewerContextMenu, type ViewerMenuItem } from './viewer-context-menu';

const mocks = vi.hoisted(() => ({ openNativeMenu: vi.fn(), warn: vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: mocks.warn } }));
vi.mock('./viewer-context-menu-fallback', () => ({ default: () => null }));

const event = {
  clientX: 23, clientY: 42, preventDefault: vi.fn(), stopPropagation: vi.fn(),
} as unknown as React.MouseEvent;

function mountMenu() {
  let menu!: ReturnType<typeof useViewerContextMenu>;
  let renderer!: TestRenderer.ReactTestRenderer;
  function Probe({ active = true, reloadToken = 0 }: { active?: boolean; reloadToken?: number }) {
    menu = useViewerContextMenu(active, 16, 3, reloadToken);
    return null;
  }
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return {
    open: (items: ViewerMenuItem[] | Promise<ViewerMenuItem[]>) => act(() => menu.openMenu(event, items)),
    fallback: () => menu.fallback,
    reload: () => act(() => renderer.update(<Probe reloadToken={1} />)),
    unmount: () => act(() => renderer.unmount()),
  };
}

function nextNativeMenu() {
  let resolve!: (result: NativeDirectoryMenuResult) => void;
  let reject!: (error: Error) => void;
  const result = new Promise<NativeDirectoryMenuResult>((finish, fail) => { resolve = finish; reject = fail; });
  const cancel = vi.fn().mockResolvedValue(true);
  mocks.openNativeMenu.mockReturnValueOnce({ result, cancel });
  return {
    cancel,
    select: (key: string) => act(async () => { resolve({ type: 'action', key }); }),
    dismiss: () => act(async () => { resolve({ type: 'cancel' }); }),
    fail: () => act(async () => { reject(new Error('native menu unavailable')); }),
  };
}

beforeEach(() => vi.resetAllMocks());

describe('viewer context menu', () => {
  it('discards pending items after a different click, a newer menu, or a reload', async () => {
    const host = new EventTarget();
    vi.stubGlobal('window', host);
    const menu = mountMenu();
    const items: ViewerMenuItem[] = [{ key: 'props', label: '属性', actionIcon: 'props', onClick: vi.fn() }];
    try {
      menu.open(Promise.resolve(items));
      act(() => { host.dispatchEvent(new Event('pointerdown')); });
      await act(async () => {});
      expect(mocks.openNativeMenu).not.toHaveBeenCalled();
      menu.open(Promise.resolve(items));
      menu.reload();
      await act(async () => {});
      expect(mocks.openNativeMenu).not.toHaveBeenCalled();
      menu.open(Promise.resolve(items));
      menu.open(items);
      await act(async () => {});
      expect(mocks.openNativeMenu).toHaveBeenCalledOnce();
      expect(menu.fallback()?.items[0].key).toBe('props');
    } finally {
      menu.unmount();
      vi.unstubAllGlobals();
    }
  });

  it('passes only native item data and runs the action for the latest target', async () => {
    const menu = mountMenu();
    const oldTarget = vi.fn();
    const currentTarget = vi.fn();
    const oldSession = nextNativeMenu();
    menu.open([{ key: 'props', label: '属性', actionIcon: 'props', onClick: oldTarget }]);
    const currentSession = nextNativeMenu();
    menu.open([{ key: 'props', label: '属性', actionIcon: 'props', onClick: currentTarget }]);

    expect(oldSession.cancel).toHaveBeenCalledOnce();
    expect(mocks.openNativeMenu).toHaveBeenLastCalledWith({
      x: 23, y: 42, iconTheme: 'material',
      items: [{ key: 'props', label: '属性', actionIcon: 'props', disabled: undefined }],
    });
    await oldSession.select('props');
    await currentSession.select('props');
    expect(oldTarget).not.toHaveBeenCalled();
    expect(currentTarget).toHaveBeenCalledOnce();
    expect(menu.fallback()).toBeNull();
    menu.unmount();
  });

  it('falls back when native opening fails, and never falls back for a dismissal or after reload', async () => {
    const menu = mountMenu();
    const apply = vi.fn();
    const items: ViewerMenuItem[] = [{ key: 'props', label: '属性', actionIcon: 'props', onClick: apply }];
    const dismissed = nextNativeMenu();
    menu.open(items);
    await dismissed.dismiss();
    expect(menu.fallback()).toBeNull();

    const unavailable = nextNativeMenu();
    menu.open(items);
    await unavailable.fail();
    const action = menu.fallback()?.items[0];
    expect(action?.key).toBe('props');
    if (action && !('type' in action)) await act(async () => { await action.onClick(); });
    expect(apply).toHaveBeenCalledOnce();
    expect(menu.fallback()).toBeNull();

    const oldSession = nextNativeMenu();
    menu.open(items);
    menu.reload();
    await oldSession.fail();
    expect(oldSession.cancel).toHaveBeenCalledOnce();
    expect(menu.fallback()).toBeNull();
    menu.unmount();
  });
});
