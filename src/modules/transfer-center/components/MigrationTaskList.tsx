import { useEffect, useRef, useState } from 'react';
import { Button, Empty, Progress, Spin, Tag, Toast } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { libraryAccessApi } from '@/service/library-access.api';
import { localizeApiError } from '@/service/request/localize-api-error';
import { getNumberFormatter, type MessageKey } from '@/shared/i18n';
import { useLiveI18n } from '@/shared/i18n/react';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { formatMigrationBytes } from '../format-migration-bytes';
import { cancelMigrationTask, listMigrationTasks, type MigrationTask } from '../services/migration.api';

const TaskList = styled.div`
  ${stripedListStyles}
  --striped-list-row-height: auto;
  color: var(--app-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;

  article { ${stripedListRowStyles} display: grid; gap: 4px; padding: 6px 12px; }
  header, .metrics { display: flex; align-items: center; gap: 8px; }
  header strong { flex: 1; min-width: 0; font-size: 13px; color: var(--app-text); }
  header strong, .object-key { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .metrics { flex-wrap: wrap; }
  .progress { flex: 0 0 clamp(45px, 15%, 132px); }
  .cancel { height: 24px; padding: 0 7px; margin-inline-start: auto; font-size: 12px; border-radius: var(--app-radius-medium); }
  .error { color: var(--app-danger-text); overflow-wrap: anywhere; }
`;

const statusPresentation = new Map<string, { color: 'amber' | 'blue' | 'green' | 'red' | 'grey'; label: MessageKey }>([
  ['pending', { color: 'amber', label: 'transfer.pending' }],
  ['running', { color: 'blue', label: 'transfer.running' }],
  ['completed', { color: 'green', label: 'transfer.completed' }],
  ['failed', { color: 'red', label: 'transfer.failed' }],
  ['canceled', { color: 'grey', label: 'transfer.canceled' }],
]);
const POLL_INTERVAL_MS = 5000;
type ListState = { kind: 'loading' } | { kind: 'error'; cause: unknown } | { kind: 'ready'; tasks: MigrationTask[] };

function LibraryTasks({ libraryId }: { libraryId: number }) {
  const { locale, t, translate } = useLiveI18n();
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const access = useRef<{ refresh: () => Promise<void> } | null>(null);
  const [canceling, setCanceling] = useState<string | null>(null);
  const pendingCancel = useRef<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let revision = 0;

    async function refresh() {
      clearTimeout(timer);
      const request = ++revision;
      try {
        const tasks = await listMigrationTasks({ libraryId });
        if (request === revision) setList({ kind: 'ready', tasks });
      } catch (cause) {
        if (request === revision) setList({ kind: 'error', cause });
      } finally {
        if (request === revision) timer = setTimeout(refresh, POLL_INTERVAL_MS);
      }
    }

    function recheck() {
      ++revision;
      access.current = { refresh };
      clearTimeout(timer);
      pendingCancel.current = null;
      setCanceling(null);
      setList({ kind: 'loading' });
      // A locked response can itself announce a recheck. Wait one interval before querying again.
      timer = setTimeout(refresh, POLL_INTERVAL_MS);
    }

    access.current = { refresh };
    void refresh();
    const unsubscribe = libraryAccessApi.onRelock(ids => { if (ids.includes(libraryId)) recheck(); });
    window.addEventListener(LIBRARY_ACCESS_RECHECK_EVENT, recheck);
    return () => {
      access.current = null;
      ++revision;
      clearTimeout(timer);
      unsubscribe?.();
      window.removeEventListener(LIBRARY_ACCESS_RECHECK_EVENT, recheck);
    };
  }, [libraryId]);

  async function cancel(taskId: string) {
    const binding = access.current;
    if (!binding || pendingCancel.current !== null) return;
    pendingCancel.current = taskId;
    setCanceling(taskId);
    try {
      await cancelMigrationTask(taskId);
      if (binding !== access.current) return;
      Toast.success(translate('transfer.canceled'));
      await binding.refresh();
    } catch (cause) {
      if (binding === access.current) Toast.error(localizeApiError(cause, translate, translate('transfer.cancelFailed')));
    } finally {
      if (binding === access.current) {
        pendingCancel.current = null;
        setCanceling(null);
      }
    }
  }

  if (list.kind === 'loading') return <Spin aria-label={t('transfer.migrationTasksLoading')} />;
  if (list.kind === 'error') return <Empty description={localizeApiError(list.cause, t, t('transfer.migrationTasksFailed'))} />;
  if (!list.tasks.length) return <Empty description={t('transfer.migrationEmpty')} />;

  const percentages = getNumberFormatter(locale, { style: 'percent', maximumFractionDigits: 0 });
  return <TaskList>{list.tasks.map(task => {
    const status = statusPresentation.get(task.status);
    const canCancel = task.status === 'pending' || task.status === 'running';
    const fraction = task.totalBytes > 0
      ? task.transferredBytes / task.totalBytes
      : task.completedObjects / Math.max(1, task.totalObjects);
    const percent = Math.min(task.status === 'completed' ? 100 : 99, Math.floor(100 * fraction));
    const userRequestedCancel = task.errorMessage === 'canceled by user';
    const name = t('transfer.migrationTarget', { nodeId: task.rootNodeId, provider: task.targetProvider });
    return <article key={task.id}>
      <header>
        <OutlineIcon name="hard-drive" /><strong title={name}>{name}</strong>
        <Tag size="small" color={status?.color ?? 'grey'}>{status ? t(status.label) : task.status}</Tag>
      </header>
      <div className="metrics">
        <Progress className="progress" percent={percent} aria-label={t('transfer.migrationProgress', { name })}
          size="small" orbitStroke="var(--app-border-strong)" showInfo={false} />
        <span>{percentages.format(percent / 100)}</span>
        <span>{t('transfer.objectCount', { completed: task.completedObjects, total: task.totalObjects })}</span>
        <span>{t('transfer.bytesCount', { transferred: formatMigrationBytes(task.transferredBytes, locale), total: formatMigrationBytes(task.totalBytes, locale) })}</span>
        {task.failedObjects > 0 && <span>{t('transfer.failedCount', { count: task.failedObjects })}</span>}
        {task.skippedObjects > 0 && <span>{t('transfer.skippedCount', { count: task.skippedObjects })}</span>}
        {userRequestedCancel && task.status !== 'canceled' && <span>{t('transfer.cancellationRequested')}</span>}
        {canCancel && <Button className="cancel" size="small" type="danger" theme="borderless" disabled={canceling !== null}
          loading={canceling === task.id} onClick={() => void cancel(task.id)}>{t('transfer.cancel')}</Button>}
      </div>
      {task.currentObjectKey && <div className="object-key" title={task.currentObjectKey}>{t('transfer.currentObject', { key: task.currentObjectKey })}</div>}
      {task.errorMessage && !userRequestedCancel && <div className="error">{t('transfer.errorDetail', { error: task.errorMessage })}</div>}
    </article>;
  })}</TaskList>;
}

export default function MigrationTaskList({ libraryId }: { libraryId: number }) {
  const account = useViewerAccountScope();
  if (!account || !Number.isSafeInteger(libraryId) || libraryId <= 0) return null;
  return <LibraryTasks key={`${account}/${libraryId}`} libraryId={libraryId} />;
}
