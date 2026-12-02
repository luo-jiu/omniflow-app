import type { NodePropertiesOverlaySection } from '@/service/overlay/types';
import type { NodeBucketUsage } from '../services/node-storage.api';

export type FolderStatistics =
  | { status: 'loading' }
  | { status: 'ready'; buckets: NodeBucketUsage[] }
  | { status: 'error' };

export function formatNodeFileSize(size: unknown): string {
  const bytes = size == null || size === '' ? NaN : Number(size);
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / (1024 ** index);
  const precision = index <= 1 ? 0 : 2;
  return `${value.toFixed(precision)} ${units[index]}`;
}

export function resolveFolderStatisticsValues(
  folderStatistics: FolderStatistics | undefined,
): { count: string; size: string; distribution: NodePropertiesOverlaySection } {
  const distribution: NodePropertiesOverlaySection = { title: '存储分布', layout: 'distribution', items: [] };
  if (folderStatistics?.status !== 'ready') {
    const message = folderStatistics?.status === 'error' ? '统计暂不可用' : '正在计算...';
    return { count: message, size: message, distribution: { ...distribution, message } };
  }

  let fileCount = 0;
  let totalBytes = 0;
  let hasUnknownSize = false;
  for (const row of folderStatistics.buckets) {
    fileCount += row.fileCount;
    totalBytes += row.totalBytes;
    hasUnknownSize ||= row.unknownSizeFileCount > 0;
    let size = formatNodeFileSize(row.totalBytes);
    if (row.unknownSizeFileCount === row.fileCount) size = '大小未知';
    else if (row.unknownSizeFileCount > 0) size = `已知 ${size}（${row.unknownSizeFileCount} 个大小未知）`;
    const location = row.provider || row.bucket
      ? `${row.provider || '未记录服务'} / ${row.bucket || '未记录存储桶'}` : '未记录存储位置';
    distribution.items.push({ label: location, value: `${row.fileCount} 个文件 · ${size}` });
  }
  if (fileCount === 0) distribution.message = '此文件夹中没有文件';
  return {
    count: `${fileCount} 个`,
    size: hasUnknownSize ? '无法计算' : formatNodeFileSize(totalBytes),
    distribution,
  };
}
