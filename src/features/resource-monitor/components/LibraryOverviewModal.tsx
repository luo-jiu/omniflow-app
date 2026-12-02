import { getNumberFormatter, type MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { localizeApiError } from '@/service/request/localize-api-error';
import { formatMonitorTime } from './resource-monitor-format';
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

const statusLabels = {
  ok: 'monitor.overview.reachable',
  error: 'monitor.overview.unreachable',
  unknown: 'monitor.overview.unverified',
} as const satisfies Record<LibraryOverview['buckets'][number]['status'], MessageKey>;

interface Props { libraryId: number; name: string; onClose: () => void }

export function LibraryOverviewModal({ libraryId, name, onClose }: Props) {
  const { locale, t } = useI18n();
  const number = getNumberFormatter(locale);
  const percentage = getNumberFormatter(locale, { style: 'percent', maximumFractionDigits: 1 });
  const [revision, setRevision] = useState(0);
  const [overview, setOverview] = useState<LibraryOverview | null>(null);
  const [error, setError] = useState<{ cause: unknown } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => libraryAccessApi.onRelock(ids => {
    if (ids.includes(libraryId)) onClose();
  }), [libraryId, onClose]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchLibraryOverview(libraryId).then(data => {
      if (active) setOverview(data);
    }).catch((cause: unknown) => {
      if (!active) return;
      setOverview(null);
      setError({ cause });
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [libraryId, revision]);

  return (
    <CompactModal title={t('monitor.overview.title', { name })} visible width="min(560px, 94vw)" footer={null} onCancel={onClose}>
      <Content>
        {error && <p role="alert">{localizeApiError(error.cause, t, t('monitor.overview.failed'))}</p>}
        {loading && !overview && <p role="status">{t('monitor.overview.loading')}</p>}
        {overview && <>
          <dl className="metrics">
            <div><dt>{t('monitor.overview.recordedUsage')}</dt><dd>{formatSize(overview.physicalBytes, locale)}</dd></div>
            <div><dt>{t('monitor.overview.files')}</dt><dd>{number.format(overview.fileCount)}</dd></div>
            <div><dt>{t('monitor.overview.unreachableFiles')}</dt><dd>{number.format(overview.unreachableFileCount)}</dd></div>
            {overview.unknownFileCount > 0 && <div><dt>{t('monitor.overview.unverifiedFiles')}</dt><dd>{number.format(overview.unknownFileCount)}</dd></div>}
          </dl>
          {overview.buckets.length > 0 ? <div className="table-wrap">
            <table aria-label={t('monitor.overview.bucketUsage')}>
              <thead><tr><th>{t('storage.column.bucket')}</th><th>{t('monitor.overview.recordedUsage')}</th><th>{t('monitor.overview.share')}</th><th>{t('monitor.overview.fileCount')}</th><th>{t('monitor.overview.connection')}</th></tr></thead>
              <tbody>{overview.buckets.map(row => (
                <tr key={JSON.stringify([row.provider, row.bucket])}>
                  <th scope="row">{row.bucket || t('monitor.overview.noBucketName')}<small>{row.provider || t('monitor.overview.noProviderName')}</small></th>
                  <td>{formatSize(row.physicalBytes, locale)}</td><td>{percentage.format(row.percent / 100)}</td><td>{number.format(row.fileCount)}</td>
                  <td className={`status-${row.status}`}>{t(statusLabels[row.status] ?? 'monitor.overview.unverified')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div> : <p>{t('monitor.overview.empty')}</p>}
          <p className="note">{t('monitor.overview.usageNote')}</p>
        </>}
        <div className="foot">
          <small>{overview && <time dateTime={overview.generatedAt}>
            {t('monitor.overview.updatedAt', { date: formatMonitorTime(overview.generatedAt, locale) ?? '—' })}
          </time>}</small>
          <Button size="small" disabled={loading} onClick={() => setRevision(value => value + 1)}>{t(error ? 'common.retry' : 'files.menu.refresh')}</Button>
        </div>
      </Content>
    </CompactModal>
  );
}
