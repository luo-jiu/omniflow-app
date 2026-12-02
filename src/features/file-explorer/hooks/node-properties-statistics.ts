import type { NodePropertiesOverlaySection, NodePropertyText } from '@/service/overlay/types';
import type { NodeBucketUsage } from '../services/node-storage.api';
import { propertyMessage } from './node-property-text';

export type FolderStatistics =
  | { status: 'loading' }
  | { status: 'ready'; buckets: NodeBucketUsage[] }
  | { status: 'error' };

export function resolveFolderStatisticsValues(
  folderStatistics: FolderStatistics | undefined,
): { count: NodePropertyText; size: NodePropertyText; distribution: NodePropertiesOverlaySection } {
  const distribution: NodePropertiesOverlaySection = {
    title: propertyMessage('files.properties.distribution'), layout: 'distribution', items: [],
  };
  if (folderStatistics?.status !== 'ready') {
    const message = propertyMessage(folderStatistics?.status === 'error' ? 'files.properties.statsUnavailable' : 'files.properties.statsPending');
    return { count: message, size: message, distribution: { ...distribution, message } };
  }

  let fileCount = 0;
  let totalBytes = 0;
  let hasUnknownSize = false;
  for (const row of folderStatistics.buckets) {
    fileCount += row.fileCount;
    totalBytes += row.totalBytes;
    hasUnknownSize ||= row.unknownSizeFileCount > 0;
    let size: NodePropertyText = { kind: 'bytes', value: row.totalBytes };
    if (row.unknownSizeFileCount === row.fileCount) size = propertyMessage('files.properties.sizeUnknown');
    else if (row.unknownSizeFileCount > 0) size = propertyMessage('files.properties.knownSize', { size, count: row.unknownSizeFileCount });
    const location = row.provider || row.bucket
      ? propertyMessage('files.properties.bucketLocation', {
        provider: row.provider || propertyMessage('files.properties.noProvider'),
        bucket: row.bucket || propertyMessage('files.properties.noBucket'),
      }) : propertyMessage('files.properties.noLocation');
    distribution.items.push({ label: location, value: propertyMessage('files.properties.bucketFiles', { count: row.fileCount, size }) });
  }
  if (fileCount === 0) distribution.message = propertyMessage('files.properties.emptyFolder');
  return {
    count: propertyMessage('files.properties.items', { count: fileCount }),
    size: hasUnknownSize ? propertyMessage('files.properties.cannotCalculate') : { kind: 'bytes', value: totalBytes },
    distribution,
  };
}
