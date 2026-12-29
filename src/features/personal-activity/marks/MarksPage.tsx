import { useId, useLayoutEffect, useRef, useState } from 'react';
import { openCompactConfirm } from '@/components/ui/compact-confirm';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useArchiveCoverThumbnails } from '@/features/archive-viewer/hooks/useArchiveCoverThumbnails';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import {
  deleteActivityMark, formatActivityAnchor, queryActivityMarks, requestActivityJump,
  type ActivityMark, type ActivityMarkGroup,
} from '@/features/personal-activity';
import { useI18n } from '@/shared/i18n/react';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { MarkEditor } from './MarkEditor';
import { markTime } from './mark-time';
import { MarkGroup, MarkViewport } from './marks.styles';
import { useMarkGroups } from './use-mark-groups';

interface MarksPageProps {
  active: boolean;
  libraryId: number;
  workId?: number;
  mode?: 'text' | 'sheet';
  revision: number;
  onOpen: (mark: ActivityMark, isCurrent: () => boolean, prepare: (tabId?: string) => () => void, builtInType?: string) => Promise<boolean>;
}

function WorkHeader({ group, covers, expanded, onToggle }: {
  group: ActivityMarkGroup;
  covers: ReturnType<typeof useArchiveCoverThumbnails>;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const directory = group.type === 'dir';
  const name = group.name ? (directory ? group.name : buildFileFullName(group.name, group.ext)) : t('marks.unavailable');
  const source = group.path || (directory ? group.builtInType : group.ext?.toUpperCase());
  const coverId = group.name && group.coverNodeId && group.coverNodeId > 0 && Number.isSafeInteger(group.coverNodeId)
    ? group.coverNodeId : undefined;
  const cover = covers.getCover(coverId);
  return <h2>
    <button type="button" className="mark-heading" aria-expanded={expanded} onClick={onToggle}>
      <span className="mark-cover" data-cover-node-id={coverId} aria-hidden="true">
        {cover ? <img key={cover.url} className="mark-thumbnail" src={cover.url} alt="" decoding="async"
          draggable={false} onError={() => covers.thumbnailLoadFailed(coverId, cover.url)} />
          : directory ? getDirectoryBuiltInIcon(group.builtInType) : getFileNodeIcon(group.ext, group.name)}
      </span>
      <span className="mark-meta">
        <span className="mark-title" title={name}>{name}</span>
        {source && <span className="mark-source" title={source}>{source}</span>}
      </span>
      <span className="mark-count">{t('marks.count', { count: group.marks.length })}</span>
      <OutlineIcon name="chevron-right" />
    </button>
  </h2>;
}

function MarkLink({ id, mark, busy, otherMode, onOpen }: {
  id: string; mark: ActivityMark; busy: boolean; otherMode: boolean; onOpen: () => void;
}) {
  const { t } = useI18n();
  const { anchor, itemName, note, invalid } = mark;
  const position = anchor.seconds === undefined ? formatActivityAnchor(anchor, t)
    : [markTime(anchor.seconds), markTime(anchor.endSeconds)].filter(Boolean).join('–');
  const sequence = anchor.index && anchor.seconds !== undefined
    ? t(anchor.kind === 'audio' ? 'activity.track' : 'activity.episode', { index: anchor.index }) : '';
  const child = mark.itemId !== mark.workId && !invalid && [sequence, itemName].filter(Boolean).join(' · ');
  return <button type="button" id={id} className="mark-link" disabled={invalid || busy || otherMode} onClick={onOpen} aria-busy={busy}>
    <span className="mark-position">{position}</span>
    <span>
      {invalid && <span className="mark-invalid">{t('marks.invalid')}</span>}
      {!invalid && otherMode && <span className="mark-invalid">{t('marks.otherMode')}</span>}
      {child && <span className="mark-item">{child}</span>}
      {anchor.excerpt && <span className="mark-quote">{anchor.excerpt}</span>}
      {note && <span className="mark-note">{note}</span>}
    </span>
  </button>;
}

export default function MarksPage({ active, libraryId, workId, mode, revision, onOpen }: MarksPageProps) {
  const { t } = useI18n();
  const { window: host } = useWorkspaceViewerInput();
  const { groups, status, refresh, hasMore, loadMore } = useMarkGroups(libraryId, active, revision, workId);
  const viewportRef = useRef<HTMLElement>(null);
  const accountScope = useViewerAccountScope();
  const covers = useArchiveCoverThumbnails({
    viewportRef, accountScope, libraryId, folderNodeId: workId ?? libraryId, reloadToken: revision,
    active: active && !!accountScope && (status === 'ready' || status === 'more'),
    retainPreviews: !!accountScope && status !== 'failed', cards: groups,
    variant: 'grid', onlyRenderNearby: true, allowOriginalFallback: false,
  });
  const instance = useId();
  const idPrefix = workId ? `${instance}-mark-` : 'activity-mark-';
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(() => new Set());
  const [editing, setEditing] = useState<number | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const [error, setError] = useState<{ id: number; key: 'marks.openFailed' | 'marks.changed' | 'marks.removeFailed' }>();
  const request = useRef<symbol>();
  const dialog = useRef<ReturnType<typeof openCompactConfirm>>();
  useLayoutEffect(() => {
    setOpening(null);
    return () => {
      request.current = undefined;
      dialog.current?.destroy();
      dialog.current = undefined;
    };
  }, [active, libraryId, workId, host, revision]);

  useLayoutEffect(() => {
    if (editing !== null && !groups.some(group => group.marks.some(mark => mark.id === editing))) setEditing(null);
  }, [editing, groups]);

  function cancelOpen() {
    request.current = undefined;
    setOpening(null);
  }

  function toggle(workId: number) {
    cancelOpen();
    setCollapsed(current => {
      const next = new Set(current);
      if (next.has(workId)) next.delete(workId);
      else next.add(workId);
      return next;
    });
  }

  async function open(mark: ActivityMark) {
    if (!active || mark.invalid) return;
    const token = request.current = Symbol();
    const isCurrent = () => token === request.current;
    setOpening(mark.id);
    setError(undefined);
    try {
      const result = await queryActivityMarks(libraryId, { workId: mark.workId });
      if (!isCurrent()) return;
      const work = result.groups.find(group => group.workId === mark.workId);
      const latest = work?.marks.find(item => item.id === mark.id);
      if (!latest || latest.invalid || latest.itemId !== mark.itemId || latest.version !== mark.version
        || latest.revision !== mark.revision || latest.workId !== mark.workId) {
        setError({ id: mark.id, key: 'marks.changed' });
        refresh();
        return;
      }
      const opened = await onOpen(latest, isCurrent, tabId => requestActivityJump(libraryId, latest, tabId), work?.builtInType);
      if (!opened && isCurrent()) {
        setError({ id: mark.id, key: 'marks.openFailed' });
        refresh();
      }
    } catch {
      if (isCurrent()) {
        setError({ id: mark.id, key: 'marks.openFailed' });
        refresh();
      }
    } finally {
      if (isCurrent()) setOpening(null);
    }
  }

  function remove(mark: ActivityMark) {
    if (!active || dialog.current) return;
    setError(undefined);
    cancelOpen();
    const modal = openCompactConfirm({
      title: t('marks.remove'), content: t('marks.confirmRemove'), centered: true,
      okText: t('marks.remove'), cancelText: t('common.cancel'),
      getPopupContainer: host ? () => host.document.body : undefined,
      okButtonProps: { theme: 'solid', type: 'danger' },
      onOk: async () => {
        if (dialog.current !== modal) return;
        try {
          await deleteActivityMark(libraryId, mark);
        } catch {
          if (dialog.current === modal) {
            setError({ id: mark.id, key: 'marks.removeFailed' });
            refresh();
          }
        }
      },
      afterClose: () => { if (dialog.current === modal) dialog.current = undefined; },
    });
    dialog.current = modal;
  }

  return <MarkViewport ref={viewportRef} $embedded={!!workId} aria-label={t(workId ? 'marks.inWork' : 'marks.title')}
    data-workspace-scroll={workId ? undefined : true} data-scroll-under-tabs={workId ? undefined : ''}>
    {status === 'failed' && <p className="mark-feedback" role="alert">
      {t('marks.readFailed')}<ThemeButton onClick={refresh}>{t('common.retry')}</ThemeButton>
    </p>}
    {status === 'loading' && !groups.length && <p className="mark-feedback" role="status">{t('marks.loading')}</p>}
    {status === 'ready' && !groups.length && <p className="mark-feedback" role="status">{t('marks.empty')}</p>}
    {status === 'ready' && error && !groups.some(group => group.marks.some(mark => mark.id === error.id))
      && <p className="mark-feedback" role="alert">{t(error.key)}</p>}
    <div className="mark-column" aria-hidden={!active || status === 'loading'} aria-busy={status === 'loading'}>
      {groups.map(group => <MarkGroup key={group.workId}>
        <WorkHeader group={group} covers={covers} expanded={!collapsed.has(group.workId)} onToggle={() => toggle(group.workId)} />
        <ul hidden={collapsed.has(group.workId)}>
          {group.marks.map(mark => <li key={mark.id}>
            {editing === mark.id ? <MarkEditor libraryId={libraryId} mark={mark}
              onRefresh={refresh} onClose={() => setEditing(null)} />
              : <div className="mark-row">
                <MarkLink id={idPrefix + mark.id} mark={mark} busy={opening === mark.id}
                  otherMode={!!mode && mode !== mark.anchor.kind} onOpen={() => void open(mark)} />
                <ThemeButton $variant="quiet" aria-describedby={idPrefix + mark.id} aria-label={t('marks.edit')} title={t('marks.edit')}
                  disabled={editing !== null}
                  onClick={() => { cancelOpen(); setError(undefined); setEditing(mark.id); }}>
                  <OutlineIcon name="edit" />
                </ThemeButton>
                <ThemeButton $variant="quiet" aria-describedby={idPrefix + mark.id} aria-label={t('marks.remove')} title={t('marks.remove')}
                  onClick={() => remove(mark)}>
                  <OutlineIcon name="trash" variant="rounded" />
                </ThemeButton>
              </div>}
            {error?.id === mark.id && <span role="alert">{t(error.key)}</span>}
          </li>)}
        </ul>
      </MarkGroup>)}
      {hasMore && <ThemeButton className="mark-more" disabled={status !== 'ready'} onClick={loadMore}>
        {t(status === 'more' ? 'marks.loading' : 'marks.loadMore')}
      </ThemeButton>}
    </div>
  </MarkViewport>;
}
