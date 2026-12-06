import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import type { DirectoryMenuActionIcon } from '@/shared/directory-menu-action-icons';
import type { Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

export type BookmarkContextAction = 'edit' | 'add-bookmark' | 'add-folder' | 'delete' | 'manage';

type BookmarkActionItem = { key: BookmarkContextAction; label: string; actionIcon: DirectoryMenuActionIcon };

function buildBookmarkMenu(item: BrowserBookmarkItem | null, inManager: boolean, t: Translate) {
  const items: BookmarkActionItem[] = [];
  if (item) items.push({ key: 'edit', label: t('browser.bookmark.edit'), actionIcon: 'rename' });
  if (!item || item.kind === 'folder') {
    items.push({ key: 'add-bookmark', label: t('browser.bookmark.add'), actionIcon: 'link' });
    items.push({ key: 'add-folder', label: t('browser.bookmark.addFolder'), actionIcon: 'new-folder' });
  }
  if (!inManager) {
    items.push({ key: 'manage', label: t('browser.bookmark.manage'), actionIcon: 'open-raw-folder' });
  }
  if (item) items.push({ key: 'delete', label: t('browser.bookmark.delete'), actionIcon: 'delete' });
  return items;
}

export function useBookmarkContextMenu(workspaceWindowId?: string) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const currentMenu = useRef<ReturnType<typeof openNativeMenu>>(null);
  const dismiss = useCallback(() => {
    const menu = currentMenu.current;
    currentMenu.current = null;
    void menu?.cancel().catch(() => {});
  }, []);
  useLayoutEffect(() => dismiss, [dismiss, workspaceWindowId]);

  return useCallback(async (event: MouseEvent, item: BrowserBookmarkItem | null, inManager = false): Promise<BookmarkContextAction | null> => {
    event.preventDefault();
    event.stopPropagation();
    dismiss();
    const items = buildBookmarkMenu(item, inManager, t);
    const menu = openNativeMenu({ x: event.clientX, y: event.clientY, workspaceWindowId, iconTheme: 'material', items });
    if (!menu) {
      toast.error(t('browser.toolbar.menuFailed'));
      return null;
    }
    currentMenu.current = menu;
    try {
      const result = await menu.result;
      if (currentMenu.current !== menu || result.type !== 'action') return null;
      const action = items.find(entry => entry.key === result.key);
      return action?.key ?? null;
    } catch {
      if (currentMenu.current === menu) toast.error(t('browser.toolbar.menuFailed'));
      return null;
    } finally {
      if (currentMenu.current === menu) currentMenu.current = null;
    }
  }, [dismiss, t, toast, workspaceWindowId]);
}
