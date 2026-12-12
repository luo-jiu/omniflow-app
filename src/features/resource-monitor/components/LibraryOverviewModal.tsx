import { getNumberFormatter, type MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { localizeApiError } from '@/service/request/localize-api-error';
import { formatMonitorTime } from './resource-monitor-format';
import { useEffect, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { CompactModal } from '@/components/ui/compact-modal';
import OutlineIcon from '@/components/ui/outline-icon';
import { stripedListPanelTableStyles } from '@/components/ui/striped-list-styles';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { formatSize } from '@/utils/formatSize';
import { libraryAccessApi } from '@/service/library-access.api';
import { fetchLibraryOverview, type LibraryOverview } from '../services/resource-monitor.api';

const rotateSpinner = keyframes`
  to { transform: rotate(1turn); }
`;

const SpinnerSlot = styled.span`
  display: inline-flex;
  flex: none;
  animation: ${rotateSpinner} 850ms linear infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

function LoadingSpinner() {
  return <SpinnerSlot aria-hidden="true"><OutlineIcon name="loading" inheritColor /></SpinnerSlot>;
}

const Content = styled.div`
  color: var(--app-text);
  .summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
  .metrics { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 0; }
  dt, small { color: var(--app-text-secondary); font-size: 12px; line-height: 1.4; }
  dd { margin: 0; font-size: 22px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; }
  .refresh { flex-shrink: 0; width: 28px; padding: 0; }
  .affected { margin: -4px 0 12px; color: var(--app-text-secondary); font-size: 12px; }
  .affected span + span { margin-inline-start: 12px; }
  .state { display: flex; min-height: 84px; align-items: center; justify-content: center; gap: 8px; color: var(--app-text-secondary); font-size: 13px; }
  .state p { margin: 0; }
  .table-wrap {
    ${stripedListPanelTableStyles}
    max-height: min(42vh, 320px);
  }
  table { font-size: 13px; font-variant-numeric: tabular-nums; }
  th, td { padding: 6px 9px; text-align: end; white-space: nowrap; }
  th:first-child { text-align: start; }
  tbody th { width: 100%; white-space: normal; overflow-wrap: anywhere; font-weight: 500; }
  tbody th small { display: block; }
  .status-error { color: var(--app-danger-text); }
  .status-unknown { color: var(--app-warning-text); }
`;

const statusLabels = {
  ok: 'monitor.overview.reachable',
  error: 'monitor.overview.unreachable',
  unknown: 'monitor.overview.unverified',
} as const satisfies Record<LibraryOverview['buckets'][number]['status'], MessageKey>;

interface Props { libraryId: number; name: string; accessReady: boolean; onClose: () => void }

export function LibraryOverviewModal({ libraryId, name, accessReady, onClose }: Props) {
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
    if (!accessReady) return;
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
  }, [accessReady, libraryId, revision]);

  const reload = () => setRevision(value => value + 1);
  const refresh = t('files.menu.refresh');
  const calculating = t('monitor.overview.loading');
  const calculatedAt = overview && formatMonitorTime(overview.generatedAt, locale);

  return (
    <CompactModal title={t('monitor.overview.title', { name })} visible motion={false} width={460} footer={null} onCancel={onClose}>
      <Content>
        {(!accessReady || (loading && !overview)) && <div className="state" role="status">
          <LoadingSpinner />
          {accessReady ? calculating : t('monitor.overview.checkingAccess')}
        </div>}
        {accessReady && error && <div className="state">
          <p role="alert">{localizeApiError(error.cause, t, t('monitor.overview.failed'))}</p>
          <ThemeButton onClick={reload}>{t('common.retry')}</ThemeButton>
        </div>}
        {accessReady && overview && <>
          <div className="summary">
            <dl className="metrics">
              <div><dt title={t('monitor.overview.usageNote')}>{t('monitor.overview.recordedUsage')}</dt><dd>{formatSize(overview.physicalBytes, locale)}</dd></div>
              <div><dt>{t('monitor.overview.fileCount')}</dt><dd>{number.format(overview.fileCount)}</dd></div>
            </dl>
            <ThemeButton className="refresh" $variant="quiet" disabled={loading} onClick={reload}
              aria-label={refresh} aria-description={loading ? calculating : undefined}
              title={loading ? calculating : calculatedAt ? `${refresh}\n${t('monitor.overview.updatedAt', { date: calculatedAt })}` : refresh}>
              {loading ? <LoadingSpinner /> : <OutlineIcon name="refresh" inheritColor />}
            </ThemeButton>
          </div>
          {(overview.unreachableFileCount > 0 || overview.unknownFileCount > 0) && <p className="affected">
            {overview.unreachableFileCount > 0 && <span className="status-error">{t('monitor.overview.unreachableFiles', { count: overview.unreachableFileCount })}</span>}
            {overview.unknownFileCount > 0 && <span className="status-unknown">{t('monitor.overview.unverifiedFiles', { count: overview.unknownFileCount })}</span>}
          </p>}
          {overview.buckets.length > 0 ? <div className="table-wrap">
            <table aria-label={t('monitor.overview.bucketUsage')}>
              <thead><tr>
                <th scope="col">{t('storage.column.bucket')}</th>
                <th scope="col">{t('monitor.overview.recordedUsage')}</th>
                <th scope="col">{t('monitor.overview.fileCount')}</th>
                <th scope="col">{t('monitor.overview.connection')}</th>
              </tr></thead>
              <tbody>{overview.buckets.map(row => (
                <tr key={JSON.stringify([row.provider, row.bucket])}>
                  <th scope="row">{row.bucket || t('monitor.overview.noBucketName')}<small>{row.provider || t('monitor.overview.noProviderName')}</small></th>
                  <td title={t('monitor.overview.share', { percent: percentage.format(row.percent / 100) })}>{formatSize(row.physicalBytes, locale)}</td>
                  <td>{number.format(row.fileCount)}</td>
                  <td className={`status-${row.status}`}>{t(statusLabels[row.status] ?? 'monitor.overview.unverified')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div> : <div className="state"><p>{t('monitor.overview.empty')}</p></div>}
        </>}
      </Content>
    </CompactModal>
  );
}
