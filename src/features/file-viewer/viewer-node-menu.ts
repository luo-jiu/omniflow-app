import type { ViewerMenuAction, ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import type { Translate } from '@/shared/i18n';

type Handler = ViewerMenuAction['onClick'];

interface ViewerNodeMenu {
  primary?: ViewerMenuAction[];
  rename?: Handler;
  properties?: { key: 'props' | 'properties'; onClick: Handler };
  locate?: { key: 'locate-in-tree' | 'locate'; onClick: Handler };
  download?: Handler;
  downloadLabel?: string;
  labels?: ViewerMenuItem[];
  activity?: ViewerMenuItem[];
  delete?: Handler;
}

// Keep native action IDs and targets owned by each viewer. Only the layout is shared.
export function buildViewerNodeMenu(t: Translate, actions: ViewerNodeMenu): ViewerMenuItem[] {
  const { primary = [], rename, properties, locate, download, labels = [] } = actions;
  const files: ViewerMenuAction[] = [];
  if (rename) files.push({ key: 'rename', label: t('files.menu.rename'), actionIcon: 'rename', onClick: rename });
  if (properties) files.push({ ...properties, label: t('files.menu.properties'), actionIcon: 'props' });
  if (locate) files.push({ ...locate, label: t('media.menu.locate'), actionIcon: 'locate-in-tree' });
  if (download) files.push({ key: 'download', label: actions.downloadLabel ?? t('files.menu.download'), actionIcon: 'download', onClick: download });

  const items: ViewerMenuItem[] = [...primary];
  if (primary.length && files.length && primary.length + files.length > 3) {
    items.push({ type: 'divider', key: 'divider-file-actions' });
  }
  items.push(...files);
  if (labels.length) {
    if (items.length) items.push({ type: 'divider', key: 'divider-file-labels' });
    items.push(...labels);
  }
  if (actions.activity?.length) {
    if (items.length) items.push({ type: 'divider', key: 'divider-activity' });
    items.push(...actions.activity);
  }
  if (actions.delete) {
    if (items.length) items.push({ type: 'divider', key: 'divider-delete' });
    items.push({ key: 'delete', label: t('files.menu.delete'), actionIcon: 'delete', danger: true, onClick: actions.delete });
  }
  return items;
}
