import type { NodePropertiesOverlaySection, NodePropertyText } from '@/service/overlay/types';
import type { NodeStorageDistribution } from '../services/node-storage.api';
import { propertyMessage } from './node-property-text';

export type FolderStatistics =
  | { status: 'loading' }
  | ({ status: 'ready' } & NodeStorageDistribution)
  | { status: 'error' };

export function resolveFolderStatisticsValues(
  folderStatistics: FolderStatistics | undefined,
): { count: NodePropertyText; size: NodePropertyText; distribution: NodePropertiesOverlaySection } {
  const distribution: NodePropertiesOverlaySection = {
    title: propertyMessage('files.properties.distribution'), items: [],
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
  }
  return {
    count: folderStatistics.subfolderCount === undefined
      ? propertyMessage('files.properties.items', { count: fileCount })
      : propertyMessage('files.properties.folderContents', { fileCount, subfolderCount: folderStatistics.subfolderCount }),
    size: hasUnknownSize ? propertyMessage('files.properties.cannotCalculate') : { kind: 'bytes', value: totalBytes },
    distribution: { ...distribution, buckets: folderStatistics.buckets },
  };
}
