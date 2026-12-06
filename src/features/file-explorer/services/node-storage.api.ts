import { ipcRequest } from '@/service/request/ipcRequest';

export interface NodeBucketUsage {
  provider: string;
  bucket: string;
  fileCount: number;
  totalBytes: number;
  unknownSizeFileCount: number;
}

export interface NodeStorageDistribution {
  buckets: NodeBucketUsage[];
  subfolderCount?: number;
}

export async function getNodeStorageDistribution(libraryId: number, nodeId: number): Promise<NodeStorageDistribution> {
  const response = await ipcRequest<{ data?: { byBucket?: NodeBucketUsage[]; subfolderCount?: number } }>(
    `/v1/libraries/${libraryId}/storage-distribution?nodeId=${nodeId}&groupBy=bucket`, { method: 'GET' },
  );
  const rows = response?.data?.byBucket;
  if (!Array.isArray(rows) || !rows.every(row => row && typeof row.provider === 'string' && typeof row.bucket === 'string'
    && Number.isSafeInteger(row.fileCount) && row.fileCount > 0 && Number.isSafeInteger(row.totalBytes) && row.totalBytes >= 0
    && Number.isSafeInteger(row.unknownSizeFileCount) && row.unknownSizeFileCount >= 0 && row.unknownSizeFileCount <= row.fileCount)) {
    throw new Error('存储分布数据异常');
  }
  const count = response.data?.subfolderCount;
  return {
    buckets: rows,
    subfolderCount: typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined,
  };
}

export async function getNodeBucketUsage(libraryId: number, nodeId: number): Promise<NodeBucketUsage[]> {
  const { buckets } = await getNodeStorageDistribution(libraryId, nodeId);
  return buckets;
}
