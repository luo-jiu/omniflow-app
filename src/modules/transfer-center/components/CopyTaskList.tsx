import { useEffect, useState } from 'react';
import { Button, Empty, Progress, Typography } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { formatSize } from '@/utils/formatSize';
import { listVisibleCopyTasks, readCopyTask, type CopyTask } from '@/modules/transfer-center/services/copy-task.api';
import { libraryAccessApi } from '@/service/library-access.api';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { useI18n } from '@/shared/i18n/react';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { MessageKey } from '@/shared/i18n';

const Row = styled.article`
  display: grid;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 1px solid var(--semi-color-border);
  header { display: flex; align-items: baseline; gap: 12px; }
  strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
`;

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
  if (status?.kind === 'checking') return <Empty description={t('transfer.checkingAccess')} />;
  if (status?.kind === 'error') return <Empty description={localizeApiError(status.cause, t, t('transfer.copyFailed'))} />;
  if (!tasks) return null;
  if (!tasks.length) return <Empty description={t('transfer.copyEmpty')} />;
  return <>
    {operationId && <Button size="small" theme="borderless" onClick={onShowAll}>{t('transfer.copyAll')}</Button>}
    {tasks.map(task => (
      <Row key={task.operationId}>
        <header>
          <strong title={task.displayName}>{task.displayName || t('transfer.copyTask')}</strong>
          <Typography.Text type="secondary">{t(labels[task.state])}</Typography.Text>
        </header>
        {task.state === 'running' && task.totalBytes > 0 && (
          <Progress percent={Math.floor(task.transferredBytes / task.totalBytes * 100)} size="small" showInfo={false} aria-label={t('transfer.bytesProgress')} />
        )}
        <Typography.Text type="tertiary" size="small">
          {task.state === 'running' && !task.displayName ? t('transfer.checkingSource') : t('transfer.copyMetrics', {
            completed: task.completedFiles, total: task.totalFiles,
            transferred: formatSize(task.transferredBytes, locale), bytes: formatSize(task.totalBytes, locale),
          })}
        </Typography.Text>
        {task.errorMessage && <Typography.Text type="danger">{task.errorMessage}</Typography.Text>}
      </Row>
    ))}
  </>;
}
