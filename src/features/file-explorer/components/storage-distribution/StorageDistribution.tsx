import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { getNumberFormatter, type AppLocale, type Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { formatNodePropertyText } from '../../hooks/node-property-text';
import type { NodeBucketUsage } from '../../services/node-storage.api';
import { buildStorageDistribution } from './model';

const Distribution = styled.div`
  color: var(--app-text);
  font-size: 12px;
  line-height: 1.45;

  ul {
    display: grid;
    gap: 9px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .storage-distribution-heading, .storage-bucket-detail {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 2px 10px;
  }
  .storage-distribution-name {
    display: inline-flex;
    min-width: 0;
    max-width: 100%;
    align-items: baseline;
    gap: 6px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .storage-distribution-name .app-outline-icon { align-self: center; }
  .storage-distribution-bucket {
    color: var(--app-text-secondary);
    font-weight: 400;
  }
  .storage-distribution-summary, .storage-bucket-detail, .storage-distribution-note {
    color: var(--app-text-secondary);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .storage-distribution-meter {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 6ch;
    align-items: center;
    gap: 8px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  .storage-distribution-track {
    height: 3px;
    overflow: hidden;
    border-radius: 99px;
    background: var(--app-border);
  }
  .storage-distribution-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--app-accent);
  }
  .storage-bucket-detail { margin-left: 22px; font-size: 11px; }
  .storage-distribution-note { margin: 6px 0 0; }
`;

function fileSummary(usage: Pick<NodeBucketUsage, 'totalBytes' | 'fileCount' | 'unknownSizeFileCount'>, locale: AppLocale, t: Translate) {
  const { fileCount, totalBytes, unknownSizeFileCount } = usage;
  let size = formatNodePropertyText({ kind: 'bytes', value: totalBytes }, locale, t);
  if (unknownSizeFileCount === fileCount) size = t('files.properties.sizeUnknown');
  else if (unknownSizeFileCount > 0) size = t('files.properties.knownSize', { size, count: unknownSizeFileCount });
  return t('files.properties.bucketFiles', { count: fileCount, size });
}

export function StorageDistribution({ buckets }: { buckets: readonly NodeBucketUsage[] }) {
  const { locale, t } = useI18n();
  const { providers, totalBytes, unknownSizeFileCount } = buildStorageDistribution(buckets);
  const percentFormat = getNumberFormatter(locale, { style: 'percent', maximumFractionDigits: 1 });

  if (!providers.length) return <Distribution role="status">{t('files.properties.emptyFolder')}</Distribution>;

  return (
    <Distribution className="storage-distribution">
      <ul aria-label={t('files.properties.sizeShare')}>
        {providers.map(row => {
          const name = row.provider || t(row.buckets.some(item => item.bucket) ? 'files.properties.noProvider' : 'files.properties.noLocation');
          const onlyBucket = row.buckets.length === 1 ? row.buckets[0] : undefined;
          return (
            <li key={row.provider} className="storage-distribution-row">
              <div className="storage-distribution-heading">
                <span className="storage-distribution-name">
                  <OutlineIcon name="hard-drive" />
                  <span>{name}{onlyBucket && (onlyBucket.provider || onlyBucket.bucket) && (
                    <span className="storage-distribution-bucket"> / {onlyBucket.bucket || t('files.properties.noBucket')}</span>
                  )}</span>
                </span>
                <span className="storage-distribution-summary">{fileSummary(row, locale, t)}</span>
              </div>
              <div className="storage-distribution-meter">
                <div className="storage-distribution-track" aria-hidden="true">
                  {row.percent !== null && (
                    <div className="storage-distribution-fill" style={{ width: `${row.totalBytes / totalBytes * 100}%` }} />
                  )}
                </div>
                <span>{row.percent === null ? '—' : percentFormat.format(row.percent / 100)}</span>
              </div>
              {row.buckets.length > 1 && row.buckets.map(bucket => (
                <div key={bucket.bucket} className="storage-bucket-detail">
                  <span>{bucket.bucket || t('files.properties.noBucket')}</span>
                  <span>{fileSummary(bucket, locale, t)}</span>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      {unknownSizeFileCount > 0 && <p className="storage-distribution-note">{t('files.properties.incompleteShare')}</p>}
      {!unknownSizeFileCount && !totalBytes && <p className="storage-distribution-note">{t('files.properties.zeroSizeShare')}</p>}
    </Distribution>
  );
}
