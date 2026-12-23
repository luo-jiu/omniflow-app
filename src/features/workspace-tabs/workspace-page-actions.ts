import type { MouseEvent } from 'react';
import type { ViewerMenuAction } from '@/components/ui/context-menu/viewer-context-menu';
import type { Translate } from '@/shared/i18n';

const INTERACTIVE_CONTENT = [
  'button', 'a', 'input', 'textarea', 'select', 'label', '[contenteditable]', '[role="textbox"]',
  '[role="menu"]', '[role="dialog"]', '[role="button"]', '[role="slider"]', '[role="treeitem"]',
  'video', 'audio', 'canvas', 'img', 'iframe', '.cm-editor', '[data-result-key]',
].join(',');

// Item menus handle the event first. Portals (toolbar, dialogs) are React
// descendants too, but only an actual click inside this pane belongs to it.
export function isPageBackground(event: MouseEvent<HTMLElement>) {
  const target = event.target as Element;
  if (event.defaultPrevented || !event.currentTarget.contains(target)) return false;
  if (target.closest(INTERACTIVE_CONTENT)) return false;
  const selection = target.ownerDocument.getSelection();
  return !selection || selection.isCollapsed || !selection.containsNode(target, true);
}

export function workspacePageActions(t: Translate, onOpenLocal: () => void, onRefresh?: () => void): ViewerMenuAction[] {
  const items: ViewerMenuAction[] = [
    { key: 'open-local-files', actionIcon: 'open-raw-folder', label: t('desktop.menu.openLocal'), onClick: onOpenLocal },
  ];
  if (onRefresh) items.push({ key: 'refresh-tab', actionIcon: 'refresh', label: t('files.menu.refresh'), onClick: onRefresh });
  return items;
}
