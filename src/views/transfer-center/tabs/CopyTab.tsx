import { useEffect, useState } from 'react';
import { Empty, Progress, Typography } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { formatSize } from '@/utils/formatSize';
import { listVisibleCopyTasks, readCopyTask, type CopyTask } from '@/modules/transfer-center/services/copy-task.api';
import { libraryAccessApi } from '@/service/library-access.api';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';

const Row = styled.article`
  display: grid;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 1px solid var(--semi-color-border);
  header { display: flex; align-items: baseline; gap: 12px; }
  strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
`;

const labels = { running: '正在复制', completed: '已完成', failed: '失败', interrupted: '已中断' };

export default function CopyTab({ operationId, source = 0, target = 0 }: { operationId?: string | null; source?: number; target?: number }) {
  const [tasks, setTasks] = useState<CopyTask[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stopped = false;
    let timer: number;
    let generation = 0;
    async function refresh() {
      const token = ++generation;
      window.clearTimeout(timer);
      try {
        const items = operationId ? [await readCopyTask(operationId, source, target)] : await listVisibleCopyTasks();
        if (!stopped && token === generation) { setTasks(items); setError(''); }
      } catch (cause) {
        if (!stopped && token === generation) { setTasks(null); setError(cause instanceof Error ? cause.message : '复制任务暂时无法读取'); }
      } finally {
        if (!stopped && token === generation) timer = window.setTimeout(refresh, document.hidden ? 5000 : 1100);
      }
    }
    function invalidate() {
      // 单项查询的 423 也会广播复核事件；先丢掉旧数据，再按轮询周期查询，避免请求自身递归触发。
      generation++;
      window.clearTimeout(timer);
      setTasks(null);
      setError(operationId ? '正在重新检查资料库访问权限' : '');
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
  }, [operationId, source, target]);
  if (error) return <Empty description={error} />;
  if (!tasks) return null;
  if (!tasks.length) return <Empty description="暂无耗时复制任务" />;
  return <>
    {operationId && <a href="#/transfer-center?tab=copy">查看全部复制任务</a>}
    {tasks.map(task => (
      <Row key={task.operationId}>
        <header>
          <strong title={task.displayName}>{task.displayName || '复制任务'}</strong>
          <Typography.Text type="secondary">{labels[task.state]}</Typography.Text>
        </header>
        {task.state === 'running' && task.totalBytes > 0 && (
          <Progress percent={Math.floor(task.transferredBytes / task.totalBytes * 100)} size="small" showInfo={false} aria-label="已传输字节" />
        )}
        <Typography.Text type="tertiary" size="small">
          {task.state === 'running' && !task.displayName ? '正在核对源文件…' :
            `${task.completedFiles} / ${task.totalFiles} 个文件 · ${formatSize(task.transferredBytes)} / ${formatSize(task.totalBytes)}`}
        </Typography.Text>
        {task.errorMessage && <Typography.Text type="danger">{task.errorMessage}</Typography.Text>}
      </Row>
    ))}
  </>;
}
