import { openOverlaySession, type OverlaySession } from '@/service/overlay/overlay.api';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import type { DirectoryContextMenuOverlayProps, DirectoryContextMenuResult } from '@/service/overlay/types';
import type { DirectoryMenuIconTheme, NativeDirectoryMenuItem } from '@/shared/directory-menu';
import { DEFAULT_LOCALE, type AppLocale } from '@/shared/i18n/locale';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { buildDirectoryMenuItems, resolveDirectoryMenuAction, type DirectoryMenuItem } from './directory-menu-items';

const cancelledResult = { type: 'cancel' } as const;
type OverlayPlacement = Pick<DirectoryContextMenuOverlayProps, 'boundaryRect' | 'position' | 'submenuPreferredHorizontal'>;

function toNativeMenuItem(item: DirectoryMenuItem): NativeDirectoryMenuItem {
  if ('type' in item) return item;
  const actionIcon = item.actionIcon ? { actionIcon: item.actionIcon } : {};
  if ('children' in item) {
    return { key: item.key, label: item.label, children: item.children.map(toNativeMenuItem), ...actionIcon };
  }
  return {
    key: item.key,
    label: item.label,
    ...actionIcon,
    ...(item.checked !== undefined && { checked: item.checked }),
    ...(item.disabled !== undefined && { disabled: item.disabled }),
    ...(item.icon && { icon: item.icon }),
    ...(item.archiveIconType && { archiveIconType: item.archiveIconType }),
  };
}

export function openDirectoryContextMenu(
  props: Omit<DirectoryContextMenuOverlayProps, keyof OverlayPlacement> & { workspaceWindowId?: string },
  iconTheme: DirectoryMenuIconTheme,
  getOverlayPlacement: () => OverlayPlacement,
  locale: AppLocale = DEFAULT_LOCALE,
): {
  result: Promise<DirectoryContextMenuResult>;
  cancel: () => Promise<boolean>;
} {
  const items = buildDirectoryMenuItems(props, locale);
  const openFallback = () => openOverlaySession('directory-context-menu', { ...props, ...getOverlayPlacement() });
  const nativeMenu = openNativeMenu({ x: props.x, y: props.y, ...(props.workspaceWindowId && { workspaceWindowId: props.workspaceWindowId }), iconTheme, items: items.map(toNativeMenuItem) });
  if (!nativeMenu) return openFallback();
  let cancelled = false;
  let fallback: OverlaySession<'directory-context-menu'> | undefined;
  return {
    result: nativeMenu.result
      .then((result): DirectoryContextMenuResult => {
        if (!cancelled && result.type === 'action') {
          const action = resolveDirectoryMenuAction(items, result.key);
          if (action) return { type: 'action', action };
        }
        return cancelledResult;
      }, (error: unknown) => {
        if (cancelled) return cancelledResult;
        runtimeLogger.warn('原生目录菜单打开失败，使用浮层菜单:', error);
        fallback = openFallback();
        return fallback.result;
      }),
    cancel: () => {
      cancelled = true;
      return fallback ? fallback.cancel() : nativeMenu.cancel();
    },
  };
}
