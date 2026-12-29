import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { Toast } from '@douyinfe/semi-ui';
import type { Translate } from '@/shared/i18n';
import { activityScope } from './services/activity.api';
import { controlActivity } from './services/activity-store';
import { createActivityMark } from './services/marks';
import type { ActivityAnchor, ActivitySummary, ActivityTarget } from './types';

export async function saveActivityMark(target: ActivityTarget, anchor: ActivityAnchor | undefined, t: Translate, version?: string): Promise<void> {
  if (!anchor) { Toast.warning(t('activity.markFailed')); return; }
  try {
    await createActivityMark(target, anchor, version);
    Toast.success(t('activity.markSaved'));
  } catch {
    Toast.error(t('activity.markFailed'));
  }
}

type ArchiveScope = 'comicCollection' | 'galleryArchive';

export async function confirmActivityClear(libraryId: number, workId: number | undefined, t: Translate, done?: () => void,
  archive?: ArchiveScope) {
  const scope = activityScope(libraryId);
  const { openCompactConfirm } = await import('@/components/ui/compact-confirm');
  return openCompactConfirm({
    title: t(workId ? 'activity.clearOne' : 'activity.clearAll'),
    content: t(!workId ? 'activity.confirmAll' : archive === 'comicCollection' ? 'activity.confirmComicCollection'
      : archive === 'galleryArchive' ? 'activity.confirmGalleryArchive' : 'activity.confirmOne'),
    okText: t('activity.clear'), cancelText: t('common.cancel'), centered: true,
    okButtonProps: { type: 'danger', theme: 'solid' },
    onOk: async () => {
      if (!scope || scope !== activityScope(libraryId)) return;
      try {
        await controlActivity(libraryId, 'clear', workId);
        Toast.success(t('activity.cleared'));
        done?.();
      } catch { Toast.error(t('activity.changeFailed')); }
    },
  });
}

export function activityMenuItems(libraryId: number | null | undefined, workId: number, summary: ActivitySummary | undefined,
  t: Translate, archive?: ArchiveScope): ViewerMenuItem[] {
  if (!libraryId || !workId || !summary) return [];
  const scope = activityScope(libraryId);
  return [
    {
      key: 'activity-completion', actionIcon: summary.completed ? 'reset-view' : 'props',
      label: t(summary.completed ? 'activity.uncomplete' : 'activity.complete'),
      onClick: async () => {
        if (!scope || scope !== activityScope(libraryId)) return;
        try {
          await controlActivity(libraryId, summary.completed ? 'uncomplete' : 'complete', workId);
        } catch { Toast.error(t('activity.changeFailed')); }
      },
    },
    { key: 'activity-clear', actionIcon: 'reset-view', label: t('activity.clearOne'),
      onClick: () => { confirmActivityClear(libraryId, workId, t, undefined, archive); } },
  ];
}
