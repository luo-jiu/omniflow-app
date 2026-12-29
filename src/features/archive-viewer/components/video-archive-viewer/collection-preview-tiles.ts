import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';

export interface CollectionPreviewTile {
  nodeId: number;
  sourceNodeId: number;
  kind: 'image' | 'video';
  url: string;
}

// The viewport queue can start several collages together. Sign only those
// candidates, sharing a single request for all IDs observed in this turn.
export function createPreviewLinkBatch(libraryId: number, expiry: number) {
  const pending = new Set<number>();
  let batch: Promise<Map<number, string>> | undefined;
  return (ids: number[]) => {
    ids.forEach(id => pending.add(id));
    batch ??= Promise.resolve().then(() => {
      const nodeIds = [...pending];
      pending.clear();
      batch = undefined;
      return batchGetFileLinks({ libraryId, nodeIds, expiry });
    });
    return batch;
  };
}

export function pickCollectionPreviewTileCount(available: number): 0 | 1 | 2 | 4 | 6 | 9 {
  if (available >= 9) return 9;
  if (available >= 6) return 6;
  if (available >= 4) return 4;
  if (available >= 2) return 2;
  return available >= 1 ? 1 : 0;
}
