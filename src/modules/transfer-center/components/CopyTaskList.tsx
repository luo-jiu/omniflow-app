import { useEffect, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { TransferList, TransferPlaceholder, TransferRow, type TaskTone } from './TransferList';
import { formatSize } from '@/utils/formatSize';
import { listVisibleCopyTasks, readCopyTask, type CopyTask } from '@/modules/transfer-center/services/copy-task.api';
import { libraryAccessApi } from '@/service/library-access.api';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { useI18n } from '@/shared/i18n/react';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { MessageKey } from '@/shared/i18n';

const tones = {
  running: 'running', completed: 'completed', failed: 'failed', interrupted: 'paused',
} satisfies Record<CopyTask['state'], TaskTone>;

const labels = {
  running: 'transfer.copyRunning', completed: 'transfer.completed', failed: 'transfer.failed', interrupted: 'transfer.interrupted',
} satisfies Record<CopyTask['state'], MessageKey>;

export default function CopyTaskList({ operationId, libraryId, targetLibraryId = libraryId, onShowAll }: {
  operationId?: string; libraryId: number; targetLibraryId?: number; onShowAll: () => void;
}) {
  const { locale, t } = useI18n();
  const [tasks, setTasks] = useState<CopyTask[] | null>(null);
  const [status, setStatus] = useState<{ kind: 'checking' } | { kind: 'error'; cause: unknown } | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: number;
    let generation = 0;
    async function refresh() {
      const token = ++generation;
      window.clearTimeout(timer);
      try {
        const items = operationId
          ? [await readCopyTask(operationId, libraryId, targetLibraryId)]
          : (await listVisibleCopyTasks()).filter(task => task.sourceLibraryId === libraryId || task.targetLibraryId === libraryId);
        if (!stopped && token === generation) { setTasks(items); setStatus(null); }
      } catch (cause) {
        if (!stopped && token === generation) { setTasks(null); setStatus({ kind: 'error', cause }); }
      } finally {
        if (!stopped && token === generation) timer = window.setTimeout(refresh, document.hidden ? 5000 : 1100);
      }
    }
    function invalidate() {
      // 单项查询的 423 也会广播复核事件；先丢掉旧数据，再按轮询周期查询，避免请求自身递归触发。
      generation++;
      window.clearTimeout(timer);
      setTasks(null);
      setStatus(operationId ? { kind: 'checking' } : null);
      timer = window.setTimeout(refresh, 1100);
    }
    function storageChanged(event: StorageEvent) {
      if (event.key === null || ['AUTH_TOKEN', 'AUTH_USERNAME', 'USER_INFO'].includes(event.key)) invalidate();
    }
    const removeRelock = libraryAccessApi.onRelock(invalidate);
    void refresh();
    window.addEventListener(LIBRARY_ACCESS_RECHECK_EVENT, invalidate);
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', storageChanged);
    return () => {
      stopped = true;
      removeRelock?.();
      window.clearTimeout(timer);
      window.removeEventListener(LIBRARY_ACCESS_RECHECK_EVENT, invalidate);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', storageChanged);
    };
  }, [operationId, libraryId, targetLibraryId]);
  if (status?.kind === 'checking') return <TransferPlaceholder icon="loading" text={t('transfer.checkingAccess')} />;
  if (status?.kind === 'error') return <TransferPlaceholder icon="alert" text={localizeApiError(status.cause, t, t('transfer.copyFailed'))} />;
  if (!tasks) return <TransferPlaceholder text={t('transfer.copyLoading')} />;
  if (!tasks.length) return <TransferPlaceholder icon="empty" text={t('transfer.copyEmpty')} />;

  const counts = { running: 0, completed: 0, failed: 0, interrupted: 0 };
  for (const task of tasks) counts[task.state]++;
  return <TransferList total={tasks.length}
    counts={(Object.keys(labels) as CopyTask['state'][]).map(state => [tones[state], t(labels[state]), counts[state]])}
    actions={operationId && <Button size="small" theme="borderless" onClick={onShowAll}>{t('transfer.copyAll')}</Button>}>
    {tasks.map(task => (
      <TransferRow key={task.operationId} name={task.displayName || t('transfer.copyTask')}
        icon={<OutlineIcon name="copy" inheritColor />}
        tone={tones[task.state]} label={t(labels[task.state])}
        progress={task.totalBytes > 0 ? {
          value: Math.min(task.state === 'running' ? 99 : 100, Math.floor(task.transferredBytes / task.totalBytes * 100)),
          label: t('transfer.bytesProgress'),
        } : undefined}
        metrics={task.state === 'running' && !task.displayName ? t('transfer.checkingSource') : t('transfer.copyMetrics', {
          completed: task.completedFiles, total: task.totalFiles,
          transferred: formatSize(task.transferredBytes, locale), bytes: formatSize(task.totalBytes, locale),
        })}
        error={task.errorMessage} />
    ))}
  </TransferList>;
}
