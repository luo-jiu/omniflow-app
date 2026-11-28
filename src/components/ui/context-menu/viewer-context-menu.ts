import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import type { DirectoryMenuActionIcon } from '@/shared/directory-menu-action-icons';
import { runtimeLogger } from '@/utils/runtimeLogger';

export { default as ViewerContextMenu } from './viewer-context-menu-fallback';

type ViewerMenuAction = {
  key: string;
  label: string;
  actionIcon?: DirectoryMenuActionIcon;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void | Promise<void>;
};

export type ViewerMenuItem = ViewerMenuAction | { type: 'divider'; key: string };

export interface ViewerMenuFallback {
  x: number;
  y: number;
  items: ViewerMenuItem[];
}

export function useViewerContextMenu(active: boolean, resourceKey: number | string | null, libraryId: number | null, reloadToken?: number) {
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
  }, [active, cancelPendingMenu, libraryId, reloadToken, resourceKey]);

  const closeMenu = useCallback(() => {
    cancelPendingMenu();
    setFallback(null);
  }, [cancelPendingMenu]);

  const openMenu = useCallback((event: MouseEvent, items: ViewerMenuItem[]) => {
    event.preventDefault();
    event.stopPropagation();
    if (!active || items.length === 0) return;

    closeMenu();
    const version = menuVersionRef.current;
    const { clientX: x, clientY: y } = event;
    const select = async (item: ViewerMenuAction) => {
      if (menuVersionRef.current !== version || item.disabled) return;
      closeMenu();
      try {
        await item.onClick();
      } catch (error) {
        runtimeLogger.error('查看器菜单操作失败:', error);
        Toast.error(error instanceof Error ? error.message : '操作失败');
      }
    };
    const showFallback = () => {
      setFallback({
        x, y,
        items: items.map(item => 'type' in item ? item : { ...item, onClick: () => select(item) }),
      });
    };
    const native = openNativeMenu({
      x, y, iconTheme: 'material',
      items: items.map(item => 'type' in item ? item : {
        key: item.key, label: item.label, actionIcon: item.actionIcon, disabled: item.disabled,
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
      if (item && !('type' in item)) void select(item);
    }, error => {
      if (nativeRef.current !== native || menuVersionRef.current !== version) return;
      nativeRef.current = null;
      runtimeLogger.warn('打开查看器系统菜单失败:', error);
      showFallback();
    });
  }, [active, closeMenu]);

  return { openMenu, closeMenu, fallback };
}
