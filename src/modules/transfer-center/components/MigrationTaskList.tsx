import { useEffect, useRef, useState } from 'react';
import { Button, Toast } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { TransferList, TransferPlaceholder, TransferRow, type TaskTone } from './TransferList';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { libraryAccessApi } from '@/service/library-access.api';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { MessageKey } from '@/shared/i18n';
import { useLiveI18n } from '@/shared/i18n/react';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { formatMigrationBytes } from '../format-migration-bytes';
import { cancelMigrationTask, listMigrationTasks, type MigrationTask } from '../services/migration.api';

const statusPresentation = new Map<string, { tone: TaskTone; label: MessageKey }>([
  ['pending', { tone: 'paused', label: 'transfer.pending' }],
  ['running', { tone: 'running', label: 'transfer.running' }],
  ['completed', { tone: 'completed', label: 'transfer.completed' }],
  ['failed', { tone: 'failed', label: 'transfer.failed' }],
  ['canceled', { tone: 'quiet', label: 'transfer.canceled' }],
]);
const POLL_INTERVAL_MS = 5000;
type ListState = { kind: 'loading' } | { kind: 'error'; cause: unknown } | { kind: 'ready'; tasks: MigrationTask[] };

function LibraryTasks({ libraryId }: { libraryId: number }) {
  const { t, translate, locale } = useLiveI18n();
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

  if (list.kind === 'loading') return <TransferPlaceholder text={t('transfer.migrationTasksLoading')} />;
  if (list.kind === 'error') return <TransferPlaceholder icon="alert" text={localizeApiError(list.cause, t, t('transfer.migrationTasksFailed'))} />;
  if (!list.tasks.length) return <TransferPlaceholder icon="hard-drive" text={t('transfer.migrationEmpty')} />;

  const counts = new Map<string, number>();
  for (const task of list.tasks) counts.set(task.status, (counts.get(task.status) ?? 0) + 1);
  return <TransferList total={list.tasks.length}
    counts={Array.from(statusPresentation, ([key, status]) => [status.tone, t(status.label), counts.get(key) ?? 0])}>
    {list.tasks.map(task => {
      const status = statusPresentation.get(task.status);
      const canCancel = task.status === 'pending' || task.status === 'running';
      const fraction = task.totalBytes > 0
        ? task.transferredBytes / task.totalBytes
        : task.completedObjects / Math.max(1, task.totalObjects);
      const percent = Math.min(task.status === 'completed' ? 100 : 99, Math.floor(100 * fraction));
      const userRequestedCancel = task.errorMessage === 'canceled by user';
      const name = t('transfer.migrationTarget', { nodeId: task.rootNodeId, provider: task.targetProvider });
      return <TransferRow key={task.id} name={name} icon={<OutlineIcon name="hard-drive" inheritColor />}
        tone={status?.tone ?? 'quiet'} label={status ? t(status.label) : task.status}
        progress={{ value: percent, label: t('transfer.migrationProgress', { name }) }}
        metrics={<>
          <span>{t('transfer.objectCount', { completed: task.completedObjects, total: task.totalObjects })}</span>
          <span>{t('transfer.bytesCount', { transferred: formatMigrationBytes(task.transferredBytes, locale), total: formatMigrationBytes(task.totalBytes, locale) })}</span>
          {task.failedObjects > 0 && <span className="error-count">{t('transfer.failedCount', { count: task.failedObjects })}</span>}
          {task.skippedObjects > 0 && <span>{t('transfer.skippedCount', { count: task.skippedObjects })}</span>}
          {userRequestedCancel && task.status !== 'canceled' && <span>{t('transfer.cancellationRequested')}</span>}
          {task.currentObjectKey && <span className="object-key" title={task.currentObjectKey}>{t('transfer.currentObject', { key: task.currentObjectKey })}</span>}
        </>}
        actions={canCancel && <Button size="small" type="danger" theme="borderless" disabled={canceling !== null}
          loading={canceling === task.id} onClick={() => void cancel(task.id)}>{t('transfer.cancel')}</Button>}
        error={task.errorMessage && !userRequestedCancel ? t('transfer.errorDetail', { error: task.errorMessage }) : undefined}
      />;
    })}
  </TransferList>;
}

export default function MigrationTaskList({ libraryId }: { libraryId: number }) {
  const account = useViewerAccountScope();
  if (!account || !Number.isSafeInteger(libraryId) || libraryId <= 0) return null;
  return <LibraryTasks key={`${account}/${libraryId}`} libraryId={libraryId} />;
}
