import type { NodeBucketUsage } from '../../services/node-storage.api';

export interface ProviderUsage {
  provider: string;
  buckets: NodeBucketUsage[];
  fileCount: number;
  totalBytes: number;
  unknownSizeFileCount: number;
  percent: number | null;
}

export function buildStorageDistribution(buckets: readonly NodeBucketUsage[]) {
  const byProvider = new Map<string, ProviderUsage>();
  let totalBytes = 0;
  let unknownSizeFileCount = 0;

  for (const bucket of buckets) {
    let row = byProvider.get(bucket.provider);
    if (!row) {
      row = { provider: bucket.provider, buckets: [], fileCount: 0, totalBytes: 0, unknownSizeFileCount: 0, percent: null };
      byProvider.set(bucket.provider, row);
    }
    row.buckets.push(bucket);
    row.fileCount += bucket.fileCount;
    row.totalBytes += bucket.totalBytes;
    row.unknownSizeFileCount += bucket.unknownSizeFileCount;
    totalBytes += bucket.totalBytes;
    unknownSizeFileCount += bucket.unknownSizeFileCount;
  }

  const providers = [...byProvider.values()].sort((a, b) =>
    b.totalBytes - a.totalBytes || a.provider.localeCompare(b.provider),
  );
  if (totalBytes > 0 && unknownSizeFileCount === 0) {
    // Allocate tenths of a percent by largest remainder so displayed shares sum to 100%.
    let remainingTenths = 1000;
    const shares = providers.map(row => {
      const exactTenths = (row.totalBytes / totalBytes) * 1000;
      const tenths = Math.floor(exactTenths);
      remainingTenths -= tenths;
      return { row, tenths, remainder: exactTenths - tenths };
    });
    shares.sort((a, b) => b.remainder - a.remainder);
    shares.forEach(({ row, tenths }, index) => {
      row.percent = (tenths + (index < remainingTenths ? 1 : 0)) / 10;
    });
  }

  return { providers, totalBytes, unknownSizeFileCount };
}
