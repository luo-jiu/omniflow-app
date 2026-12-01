export interface CollectionPreviewTile {
  nodeId: number;
  sourceNodeId: number;
  kind: 'image' | 'video';
  url: string;
}

export function pickCollectionPreviewTileCount(available: number): 0 | 1 | 2 | 4 | 6 | 9 {
  if (available >= 9) return 9;
  if (available >= 6) return 6;
  if (available >= 4) return 4;
  if (available >= 2) return 2;
  return available >= 1 ? 1 : 0;
}
