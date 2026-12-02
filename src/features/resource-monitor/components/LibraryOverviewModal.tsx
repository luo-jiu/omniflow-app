import { useEffect, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { CompactModal } from '@/components/ui/compact-modal';
import { formatSize } from '@/utils/formatSize';
import { libraryAccessApi } from '@/service/library-access.api';
import { fetchLibraryOverview, type LibraryOverview } from '../services/resource-monitor.api';

const Content = styled.div`
  color: var(--semi-color-text-0);
  .metrics { display: flex; flex-wrap: wrap; gap: 14px 30px; margin: 0 0 20px; }
  dt, small, .note { color: var(--semi-color-text-2); font-size: 12px; line-height: 1.5; }
  dd { margin: 2px 0 0; font-size: 19px; font-weight: 600; }
  .table-wrap { max-height: min(42vh, 320px); overflow: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
  th, td { padding: 8px 6px; text-align: right; border-bottom: 1px solid var(--semi-color-border); white-space: nowrap; }
  thead th { font-weight: 500; color: var(--semi-color-text-2); }
  th:first-child { text-align: left; padding-left: 0; }
  tbody th { white-space: normal; overflow-wrap: anywhere; font-weight: 500; }
  tbody th small { display: block; }
  .status-error { color: var(--semi-color-danger); }
  .status-ok { color: var(--semi-color-success); }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
`;

const statusLabels = { ok: '可达', error: '不可达', unknown: '未核实' };

interface Props { libraryId: number; name: string; onClose: () => void }

export function LibraryOverviewModal({ libraryId, name, onClose }: Props) {
  const [revision, setRevision] = useState(0);
  const [overview, setOverview] = useState<LibraryOverview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => libraryAccessApi.onRelock(ids => {
    if (ids.includes(libraryId)) onClose();
  }), [libraryId, onClose]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void fetchLibraryOverview(libraryId).then(data => {
      if (active) setOverview(data);
    }).catch((cause: unknown) => {
      if (!active) return;
      setOverview(null);
      setError(cause instanceof Error ? cause.message : '读取仓库概览失败');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [libraryId, revision]);

  return (
    <CompactModal title={`仓库概览 · ${name}`} visible width="min(560px, 94vw)" footer={null} onCancel={onClose}>
      <Content>
        {error && <p role="alert">{error}</p>}
        {loading && !overview && <p role="status">正在统计用量并检查存储桶…</p>}
        {overview && <>
          <dl className="metrics">
            <div><dt>已记录用量</dt><dd>{formatSize(overview.physicalBytes)}</dd></div>
            <div><dt>关联文件</dt><dd>{overview.fileCount.toLocaleString()}</dd></div>
            <div><dt>不可达涉及文件</dt><dd>{overview.unreachableFileCount.toLocaleString()}</dd></div>
            {overview.unknownFileCount > 0 && <div><dt>未核实涉及文件</dt><dd>{overview.unknownFileCount.toLocaleString()}</dd></div>}
          </dl>
          {overview.buckets.length > 0 ? <div className="table-wrap">
            <table aria-label="存储桶用量">
              <thead><tr><th>存储桶</th><th>已记录用量</th><th>占本库</th><th>文件数</th><th>连接</th></tr></thead>
              <tbody>{overview.buckets.map(row => (
                <tr key={JSON.stringify([row.provider, row.bucket])}>
                  <th scope="row">{row.bucket || '未记录桶名'}<small>{row.provider || '未记录存储'}</small></th>
                  <td>{formatSize(row.physicalBytes)}</td><td>{row.percent}%</td><td>{row.fileCount.toLocaleString()}</td>
                  <td className={`status-${row.status}`}>{statusLabels[row.status]}</td>
                </tr>
              ))}</tbody>
            </table>
          </div> : <p>本仓库还没有已记录的存储对象。</p>}
          <p className="note">用量按对象去重，包含回收站和无引用对象。文件数只计仍可见的文件引用。</p>
        </>}
        <div className="foot">
          <small>{overview && <>统计于 <time dateTime={overview.generatedAt}>{new Date(overview.generatedAt).toLocaleString()}</time></>}</small>
          <Button size="small" disabled={loading} onClick={() => setRevision(value => value + 1)}>{error ? '重试' : '刷新'}</Button>
        </div>
      </Content>
    </CompactModal>
  );
}
