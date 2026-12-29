import { useCallback, useMemo, type RefObject } from 'react';
import { useArchiveCoverThumbnails } from '@/features/archive-viewer/hooks/useArchiveCoverThumbnails';
import { useViewportCollectionPreviews } from '@/features/archive-viewer/hooks/useViewportCollectionPreviews';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import type { GalleryArchiveCard } from './gallery-archive-cards';

type Cover = NonNullable<GalleryArchiveCard['coverNode']>;

function localPreview(node: Cover) {
  const ext = (node.ext || node.name.split('.').at(-1) || '').replace(/^\./, '').toLowerCase();
  const mime = node.mimeType?.split(';')[0].trim().toLowerCase() ?? '';
  if (/^hei[cf]s?$/.test(ext) || /^image\/hei[cf](-sequence)?$/.test(mime)) return 'heic';
  if (['svg', 'bmp', 'avif'].includes(ext) || ['image/svg+xml', 'image/bmp', 'image/avif'].includes(mime)) return 'image';
}

// The preview queue starts at most three conversions at once. Share one link
// lookup for all the fallback images scheduled in the same turn.
export function galleryCoverLinks(libraryId: number | null) {
  const pending = new Set<number>();
  let batch: Promise<Map<number, string>> | undefined;
  return async (nodeId: number) => {
    if (!libraryId) return;
    pending.add(nodeId);
    batch ??= Promise.resolve().then(() => {
      const nodeIds = [...pending];
      pending.clear();
      batch = undefined;
      return batchGetFileLinks({ libraryId, nodeIds, expiry: 240 });
    });
    return (await batch).get(nodeId);
  };
}

export function useGalleryCovers(options: {
  cards: GalleryArchiveCard[]; active: boolean; viewportRef: RefObject<HTMLElement | null>;
  accountScope: string | null; libraryId: number | null; folderNodeId: number | null; reloadToken: number;
}, scope: string) {
  const { active, cards, viewportRef, libraryId } = options;
  const { getCover, thumbnailLoadFailed } = useArchiveCoverThumbnails({
    ...options, variant: 'grid', allowOriginalFallback: false, onlyRenderNearby: true,
  });
  const fallback = useMemo(() => {
    const nodes = new Map<number, Cover>();
    for (const { coverNode } of cards) {
      if (coverNode && localPreview(coverNode)) nodes.set(coverNode.id, coverNode);
    }
    return { nodes, ids: new Set(nodes.keys()) };
  }, [cards]);
  const links = useMemo(() => galleryCoverLinks(libraryId), [libraryId]);
  const load = useCallback(async (nodeId: number, current: () => boolean) => {
    const node = fallback.nodes.get(nodeId);
    if (!node || !libraryId) return [];
    const url = await links(nodeId);
    if (!url || !current()) return [];
    if (localPreview(node) !== 'heic') return [url];
    const preview = await window.electronAPI?.prepareImagePreview?.({
      libraryId, nodeId, url, fileName: buildFileFullName(node.name, node.ext),
      ext: node.ext, mimeType: node.mimeType, fileSize: node.fileSize,
    });
    const src = preview?.ok && (preview.previewUrl || preview.previewDataUrl);
    return src ? [src] : [];
  }, [fallback, libraryId, links]);
  const { previews, removePreviewTile } = useViewportCollectionPreviews(viewportRef, fallback.ids, active, scope, load);
  return (id?: number) => {
    const local = id && fallback.ids.has(id);
    const url = local ? previews.get(id)?.[0] : getCover(id)?.url;
    return {
      attributes: { 'data-cover-node-id': local ? undefined : id, 'data-collection-preview-id': local ? id : undefined },
      url,
      onError() {
        if (!id || !url) return;
        if (local) removePreviewTile(id, url);
        else thumbnailLoadFailed(id, url);
      },
    };
  };
}
