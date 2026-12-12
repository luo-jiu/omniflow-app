import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import type { DirectoryMenuActionIcon } from '@/shared/directory-menu-action-icons';
import { getFileLabelPaletteEntries } from '@/shared/directory-menu';
import { resolveFileLabelPresetAction, type FileLabelPresetKey } from '@/shared/file-label-presets';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { FileLabelMenuPaletteItem } from './file-label-menu-palette';

export { default as ViewerContextMenu } from './viewer-context-menu-fallback';

export type ViewerMenuAction = {
  key: string;
  label: string;
  actionIcon: DirectoryMenuActionIcon;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void | Promise<void>;
};

export type ViewerMenuItem = ViewerMenuAction | { type: 'divider'; key: string } | FileLabelMenuPaletteItem;

export interface ViewerMenuFallback {
  x: number;
  y: number;
  items: ViewerMenuItem[];
}

export function useViewerContextMenu(active: boolean, resourceKey: unknown, libraryId: number | null, reloadToken?: number) {
  const { windowId, window: host } = useWorkspaceViewerInput();
  const nativeRef = useRef<ReturnType<typeof openNativeMenu>>(null);
  const menuVersionRef = useRef(0);
  const [fallback, setFallback] = useState<ViewerMenuFallback | null>(null);

  const cancelPendingMenu = useCallback(() => {
    menuVersionRef.current += 1;
    const native = nativeRef.current;
    nativeRef.current = null;
    if (native) void native.cancel().catch(error => runtimeLogger.warn('关闭查看器系统菜单失败:', error));
  }, []);

  useLayoutEffect(() => {
    setFallback(null);
    return cancelPendingMenu;
  }, [active, cancelPendingMenu, libraryId, reloadToken, resourceKey, windowId]);

  const closeMenu = useCallback(() => {
    cancelPendingMenu();
    setFallback(null);
  }, [cancelPendingMenu]);

  const showMenu = useCallback((items: ViewerMenuItem[], version: number, { x, y }: { x: number; y: number }) => {
    if (version !== menuVersionRef.current || items.length === 0) return;
    const select = async (action: ViewerMenuAction['onClick']) => {
      if (menuVersionRef.current !== version) return;
      closeMenu();
      try {
        await action();
      } catch (error) {
        runtimeLogger.error('查看器菜单操作失败:', error);
        Toast.error(error instanceof Error ? error.message : '操作失败');
      }
    };
    const showFallback = () => {
      setFallback({
        x, y,
        items: items.map(item => {
          if (!('type' in item)) return { ...item, onClick: () => item.disabled ? undefined : select(item.onClick) };
          if (item.type === 'divider') return item;
          return 'entries' in item
            ? { ...item, onSelect: (key: string) => select(() => item.onSelect(key)) }
            : { ...item, onSelect: (presetKey: FileLabelPresetKey) => select(() => item.onSelect(presetKey)) };
        }),
      });
    };
    const native = openNativeMenu({
      x, y, iconTheme: 'material',
      ...(windowId === 'main' ? {} : { workspaceWindowId: windowId }),
      items: items.map(item => {
        if (!('type' in item)) return { key: item.key, label: item.label, actionIcon: item.actionIcon, disabled: item.disabled };
        if (item.type === 'divider') return item;
        return 'entries' in item
          ? { key: item.key, type: item.type, entries: item.entries }
          : { key: item.key, type: item.type, checkedPresets: item.checkedPresets };
      }),
    });
    if (!native) {
      showFallback();
      return;
    }

    nativeRef.current = native;
    void native.result.then(result => {
      if (nativeRef.current !== native || menuVersionRef.current !== version) return;
      nativeRef.current = null;
      if (result.type !== 'action') return;
      const item = items.find(candidate => candidate.key === result.key);
      if (item && !('type' in item) && !item.disabled) {
        void select(item.onClick);
        return;
      }
      const palette = items.find(candidate => 'type' in candidate && candidate.type === 'file-label-palette');
      if (palette && 'type' in palette && palette.type === 'file-label-palette' &&
        getFileLabelPaletteEntries(palette).some(entry => entry.key === result.key)) {
        if ('entries' in palette) void select(() => palette.onSelect(result.key));
        else {
          const presetKey = resolveFileLabelPresetAction(result.key);
          if (presetKey) void select(() => palette.onSelect(presetKey));
        }
      }
    }, error => {
      if (nativeRef.current !== native || menuVersionRef.current !== version) return;
      nativeRef.current = null;
      runtimeLogger.warn('打开查看器系统菜单失败:', error);
      showFallback();
    });
  }, [closeMenu, windowId]);

  const openMenu = useCallback((event: MouseEvent, items: ViewerMenuItem[] | Promise<ViewerMenuItem[]>, position?: { x: number; y: number }) => {
    event.preventDefault();
    event.stopPropagation();
    if (!active) return;
    closeMenu();
    const version = menuVersionRef.current;
    const point = position ?? { x: event.clientX, y: event.clientY };
    if (Array.isArray(items)) return showMenu(items, version, point);

    const cancel = () => {
      if (version === menuVersionRef.current) closeMenu();
    };
    host?.addEventListener('pointerdown', cancel, true);
    host?.addEventListener('keydown', cancel, true);
    host?.addEventListener('blur', cancel);
    void items.finally(() => {
      host?.removeEventListener('pointerdown', cancel, true);
      host?.removeEventListener('keydown', cancel, true);
      host?.removeEventListener('blur', cancel);
    }).then(ready => showMenu(ready, version, point), error => runtimeLogger.warn('准备查看器菜单失败:', error));
  }, [active, closeMenu, host, showMenu]);

  return { openMenu, closeMenu, fallback };
}
