import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import type { ContextMenuItem } from '@/components/ui/context-menu';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { downloadUrlToDesktopPath, pickDownloadDirectoryFromDesktop } from '@/features/file-explorer/services/desktop-download.api';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import type { NativeDirectoryMenuItem } from '@/shared/directory-menu';
import { runtimeLogger } from '@/utils/runtimeLogger';

const nodeMenuItems = [
  { key: 'locate', label: '在目录树中定位', actionIcon: 'locate-in-tree' },
  { key: 'properties', label: '属性', actionIcon: 'props' },
] as const satisfies readonly NativeDirectoryMenuItem[];

const fileMenuItems = [
  { key: 'download', label: '下载', actionIcon: 'download' },
  ...nodeMenuItems,
] as const satisfies readonly NativeDirectoryMenuItem[];

const folderMenuItems = [
  { key: 'open', label: '打开', actionIcon: 'open' },
  ...nodeMenuItems,
] as const satisfies readonly NativeDirectoryMenuItem[];

interface AsmrNodeMenuTarget {
  id: number;
  label: string;
  openFolder?: () => Promise<void>;
}

export interface AsmrFileMenuFallback {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

export function useAsmrFileMenu({
  enabled,
  libraryId,
  resourceScope,
}: {
  enabled: boolean;
  libraryId: number | null;
  resourceScope: unknown;
}) {
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const generation = useRef(0);
  const nativeMenu = useRef<ReturnType<typeof openNativeMenu>>(null);
  const [fallback, setFallback] = useState<AsmrFileMenuFallback | null>(null);

  const cancelNativeMenu = useCallback(() => {
    const session = nativeMenu.current;
    nativeMenu.current = null;
    if (session) void session.cancel().catch(error => runtimeLogger.warn('关闭 ASMR 文件菜单失败:', error));
  }, []);

  useLayoutEffect(() => {
    setFallback(null);
    return () => {
      generation.current += 1;
      cancelNativeMenu();
    };
  }, [cancelNativeMenu, enabled, libraryId, resourceScope]);

  const close = useCallback(() => {
    generation.current += 1;
    cancelNativeMenu();
    setFallback(null);
  }, [cancelNativeMenu]);

  const open = useCallback((event: MouseEvent, target: AsmrNodeMenuTarget) => {
    event.preventDefault();
    event.stopPropagation();
    if (!enabled || !libraryId || !Number.isSafeInteger(target.id) || target.id <= 0) return;

    close();
    const openedGeneration = generation.current;
    const isCurrent = () => generation.current === openedGeneration;
    const { clientX: x, clientY: y } = event;
    const menuItems = target.openFolder ? folderMenuItems : fileMenuItems;
    const select = async (key: string) => {
      if (!isCurrent() || !menuItems.some(item => item.key === key)) return;
      setFallback(null);
      try {
        switch (key) {
          case 'open':
            await target.openFolder?.();
            break;
          case 'download': {
            const directory = await pickDownloadDirectoryFromDesktop();
            if (directory.canceled || !directory.directoryPath || !isCurrent()) return;
            const url = await getFileLink(target.id, libraryId);
            if (!isCurrent()) return;
            if (!url) throw new Error('无法获取文件访问地址');
            await downloadUrlToDesktopPath(url, directory.directoryPath, target.label);
            if (isCurrent()) Toast.success(`下载完成：${target.label}`);
            break;
          }
          case 'locate':
            locateNodeInDirectoryTree({ libraryId, nodeId: target.id });
            break;
          case 'properties':
            await showNodeProperties({ id: target.id, label: target.label });
            break;
        }
      } catch (error) {
        runtimeLogger.error('ASMR 文件菜单操作失败:', error);
        if (isCurrent()) Toast.error(error instanceof Error ? error.message : '文件操作失败');
      }
    };

    const showFallback = () => setFallback({
      x,
      y,
      items: menuItems.map(({ key, label }) => ({ key, label, onClick: () => { void select(key); } })),
    });
    const session = openNativeMenu({ x, y, items: [...menuItems], iconTheme: 'material' });
    if (!session) {
      showFallback();
      return;
    }
    nativeMenu.current = session;
    void session.result.then(result => {
      if (!isCurrent() || nativeMenu.current !== session) return;
      nativeMenu.current = null;
      if (result.type === 'action') void select(result.key);
    }, error => {
      if (!isCurrent() || nativeMenu.current !== session) return;
      nativeMenu.current = null;
      runtimeLogger.warn('打开 ASMR 文件系统菜单失败:', error);
      showFallback();
    });
  }, [close, enabled, libraryId, showNodeProperties]);

  return { open, close, fallback };
}
