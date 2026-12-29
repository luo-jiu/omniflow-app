import { useEffect, useMemo, useState, type RefObject } from 'react';
import { API_CONFIG } from '@/config/api';
import type { FileLabelResult } from '../services/file-label-results.api';
import { isFileLabelDocumentPreviewSupported } from '../services/file-label-document-preview';
import { observeFileLabelNodes } from '../services/observe-file-label-nodes';
import { useFileLabelArtworkCovers } from './useFileLabelArtworkCovers';
import { useFileLabelDocumentPreviews } from './useFileLabelDocumentPreviews';
import { useFileLabelVideoSources } from './useFileLabelVideoSources';

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const EMPTY_IDS: ReadonlySet<number> = new Set();

export function isFileListThumbnailSupported(node: FileLabelResult) {
  return node.type === 'file' && (IMAGE_EXTENSIONS.has(node.ext?.replace(/^\./, '').toLowerCase() ?? '')
    || IMAGE_TYPES.has(node.mimeType?.split(';')[0].toLowerCase() ?? ''));
}

export function useFileListPreviews({ nodes, viewportRef, libraryId, accountScope, folderNodeId,
  reloadToken, active, retainPreviews, layout }: {
  nodes: readonly FileLabelResult[];
  viewportRef: RefObject<HTMLElement>;
  libraryId: number;
  accountScope: string | null;
  folderNodeId: number;
  reloadToken: number;
  active: boolean;
  retainPreviews: boolean;
  layout: 'grid' | 'list';
}) {
  const [visibleIds, setVisibleIds] = useState(EMPTY_IDS);
  const documents = useMemo(() => nodes.filter(node => node.fileSize !== 0 && isFileLabelDocumentPreviewSupported(node)), [nodes]);
  const observeDocuments = active && documents.length > 0;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (observeDocuments && viewport) return observeFileLabelNodes(viewport, ids => setVisibleIds(new Set(ids)));
    setVisibleIds(EMPTY_IDS);
  }, [observeDocuments, viewportRef]);
  const visibleDocuments = useMemo(() => documents.filter(node => visibleIds.has(node.id)), [documents, visibleIds]);
  const documentPreviews = useFileLabelDocumentPreviews({
    scopeKey: JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, reloadToken]),
    accountScope, libraryId, nodes: visibleDocuments, active, retainPreviews,
  });
  const cards = useMemo(() => nodes.filter(isFileListThumbnailSupported).map(node => ({
    coverNodeId: node.id, coverUpdatedAt: node.updatedAt,
  })), [nodes]);
  const covers = useFileLabelArtworkCovers({
    viewportRef, libraryId, accountScope, folderNodeId, reloadToken, active, retainPreviews,
    cards, nodes, variant: layout === 'grid' ? 'cover' : 'grid',
  });
  const videoSources = useFileLabelVideoSources(libraryId, active, reloadToken, retainPreviews);
  function getPreviewAttributes(node: FileLabelResult) {
    return {
      'data-file-label-node-id': node.id,
      'data-cover-node-id': isFileListThumbnailSupported(node) ? node.id : undefined,
      'data-artwork-node-id': covers.hasArtworkCover(node.id) ? node.id : undefined,
    };
  }
  return {
    ...covers, documentPreviews, videoSources, getPreviewAttributes,
    active, retainPreviews, reloadToken,
  };
}
