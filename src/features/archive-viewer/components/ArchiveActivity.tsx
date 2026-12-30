import type { ReactNode } from 'react';
import OutlineIcon, { type OutlineIconName } from '@/components/ui/outline-icon';
import type { ActivityKind } from '@/features/personal-activity';
import { useI18n } from '@/shared/i18n/react';
import type { ArchiveSummary } from './format-archive-activity';

function statusIcon(status: ArchiveSummary['status'], kind: ActivityKind): OutlineIconName {
  if (status === 'completed') return 'check';
  if (kind === 'image') return 'file-image';
  if (kind === 'comic') return 'book';
  return kind === 'audio' ? 'headphones' : 'play';
}

export function ArchiveActivity({ activity, kind, detail, facts }: {
  activity: ArchiveSummary; kind: ActivityKind; detail?: ReactNode; facts?: string;
}) {
  const icon = statusIcon(activity.status, kind);
  return <>
    <span className="card-activity" data-status={activity.status} title={activity.primary || undefined}>
      {activity.primary && <>
        {icon === 'play' ? <OutlineIcon variant="rounded" name="play" inheritColor />
          : <OutlineIcon name={icon} inheritColor />}
        {activity.source && <span className="card-source">{activity.source}</span>}
        <span className="card-position">{activity.position ?? activity.primary}</span>
      </>}
    </span>
    <span className="card-detail">
      {detail}
      {facts && <span className="card-facts" title={facts}>{facts}</span>}
      {activity.secondary && <span className="card-activity-secondary" title={activity.secondary}>{activity.secondary}</span>}
    </span>
  </>;
}

export function ArchiveListHeader({ tail }: { tail?: string }) {
  const { t } = useI18n();
  return <div className="archive-list-head" aria-hidden="true">
    <span>{t('activity-cards.name')}</span>
    <span className="archive-position-head">{t('activity-cards.progress')}</span>
    <span>{tail}</span>
  </div>;
}
