import { getNodeBucketUsage, type NodeBucketUsage } from '@/features/file-explorer/services/node-storage.api';
import { getStorageDistribution, type StorageDistributionEntry } from '@/modules/transfer-center/services/migration.api';
import { runtimeLogger } from '@/utils/runtimeLogger';

export interface MigrationDialogNode {
  id: number;
  name: string;
}

export interface MigrationSelectionUsage {
  objectsByNode: Map<number, StorageDistributionEntry[]> | null;
  buckets: NodeBucketUsage[] | null;
}

export async function loadMigrationSelectionUsage(
  libraryId: number, nodes: readonly MigrationDialogNode[], signal: AbortSignal,
): Promise<MigrationSelectionUsage> {
  const objectsByNode = new Map<number, StorageDistributionEntry[]>();
  const byBucket = new Map<string, NodeBucketUsage>();
  let completeBuckets = true;
  // Bound the number of recursive subtree queries sent when many files are selected.
  const batchSize = 4;
  for (let start = 0; start < nodes.length && !signal.aborted; start += batchSize) {
    await Promise.all(nodes.slice(start, start + batchSize).map(async node => {
      const [objects, buckets] = await Promise.allSettled([
        getStorageDistribution(libraryId, node.id), getNodeBucketUsage(libraryId, node.id),
      ]);
      if (signal.aborted) return;
      if (objects.status === 'fulfilled') objectsByNode.set(node.id, objects.value);
      else runtimeLogger.error('migration object distribution failed', objects.reason);
      if (buckets.status === 'rejected') {
        completeBuckets = false;
        runtimeLogger.error('migration file distribution failed', buckets.reason);
        return;
      }
      for (const row of buckets.value) {
        const key = JSON.stringify([row.provider, row.bucket]);
        const existing = byBucket.get(key);
        if (existing) {
          existing.fileCount += row.fileCount;
          existing.totalBytes += row.totalBytes;
          existing.unknownSizeFileCount += row.unknownSizeFileCount;
        } else byBucket.set(key, { ...row });
      }
    }));
  }
  return {
    objectsByNode: objectsByNode.size === nodes.length ? objectsByNode : null,
    buckets: completeBuckets ? [...byBucket.values()] : null,
  };
}
