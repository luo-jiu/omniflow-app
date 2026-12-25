import { useEffect, useRef } from 'react';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { buildNodeFileName, resolveNodeType } from '../utils/tree-node';
import {
  createFileTransferDownloadUrlClaim,
  rejectFileTransferDownloadUrlClaim,
  registerFileTransferInternalDropClaim,
  resolveFileTransferDownloadUrlClaim,
  warmFileTransferDownloadUrlEnvironment,
} from '@/features/file-transfer/services/file-transfer.api';
import {
  LIBRARY_FILE_BROWSER_DRAG_DATA_TYPE,
  type LibraryFileBrowserDragPayload,
} from '@/features/file-transfer/model/file-transfer';
import { readDraggedTreeNodes, startLibraryTreeDrag } from '@/features/file-transfer/model/library-tree-drag';

export type TreeDragSession = ReturnType<typeof useTreeDragSession>;

export interface DragExpansion {
  expandedKeysRef: { readonly current: string[] };
  applyTemporaryExpandedKeys: (keys: string[]) => void;
}

// Semi types the HTML5 event as a mouse event. Older drops also carry nativeEvent.
export interface TreeDragInfo {
  event?: unknown;
  nativeEvent?: unknown;
  node?: { id?: unknown; key?: string; mimeType?: unknown; parentId?: unknown; pos?: string; isLeaf?: boolean };
  dragNode?: TreeDragInfo['node'];
  dropPosition?: number;
  dropToGap?: boolean;
}

export function dragEvent(info: TreeDragInfo) {
  return (info?.event || info?.nativeEvent) as { dataTransfer?: DataTransfer } | undefined;
}

export function useTreeDragSession(libraryId: number, treeDataRef: { readonly current: RepositoryNode[] }) {
  const internal = useRef<{ ids: number[]; expanded: string[]; pending: boolean }>({ ids: [], expanded: [], pending: false });
  const releaseTreeDrag = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => releaseTreeDrag.current?.(), [libraryId]);

  function beginTransfer(info: TreeDragInfo, node: TreeDragInfo['node'], ids: number[]) {
    releaseTreeDrag.current?.();
    const transfer = (info.event as React.DragEvent | undefined)?.dataTransfer;
    if (transfer) {
      releaseTreeDrag.current = startLibraryTreeDrag(transfer, libraryId, () => readDraggedTreeNodes(treeDataRef.current, ids));
    }
    attachDownloadUrl(info, node, ids, libraryId);
  }

  return { libraryId, treeDataRef, internal, beginTransfer, releaseTransfer: () => releaseTreeDrag.current?.() };
}

export function useTreeDragDownloadUrl() {
  useEffect(() => {
    void warmFileTransferDownloadUrlEnvironment().catch((error) => {
      runtimeLogger.warn('初始化目录树文件导出服务失败:', error);
    });
  }, []);
}

function attachDownloadUrl(info: TreeDragInfo, draggedNode: TreeDragInfo['node'], selectedIds: number[], libraryId: number) {
  if (selectedIds.length !== 1 || resolveNodeType(draggedNode) !== 'file') {
    return;
  }
  const dataTransfer = dragEvent(info)?.dataTransfer;
  if (!dataTransfer) return;

  const nodeId = Number(draggedNode?.id);
  const fileName = buildNodeFileName(draggedNode) || `file-${nodeId}`;
  const claim = createFileTransferDownloadUrlClaim(fileName);
  if (!claim) return;
  const rawMimeType = String(draggedNode?.mimeType || '').trim();
  const mimeType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(rawMimeType)
    ? rawMimeType
    : 'application/octet-stream';

  try {
    registerFileTransferInternalDropClaim({
      claimId: claim.claimId,
      fileName: claim.fileName,
    });
    dataTransfer.setData('DownloadURL', `${mimeType}:${claim.fileName}:${claim.downloadUrl}`);
    const browserDragPayload: LibraryFileBrowserDragPayload = {
      claimId: claim.claimId,
      fileName: claim.fileName,
      mimeType,
    };
    try {
      dataTransfer.setData(
        LIBRARY_FILE_BROWSER_DRAG_DATA_TYPE,
        JSON.stringify(browserDragPayload),
      );
    } catch (error) {
      runtimeLogger.warn('写入目录树内部拖拽声明失败:', error);
    }
    void getFileLink(nodeId, Number(libraryId), 60)
      .then(sourceUrl => resolveFileTransferDownloadUrlClaim({
        claimId: claim.claimId,
        fileName: claim.fileName,
        mimeType,
        sourceUrl,
      }))
      .catch((error) => {
        runtimeLogger.warn('准备目录树文件导出链接失败:', error);
        return rejectFileTransferDownloadUrlClaim({
          claimId: claim.claimId,
          error: error instanceof Error ? error.message : String(error),
          fileName: claim.fileName,
        }).catch(() => false);
      });
  } catch (error) {
    runtimeLogger.warn('写入目录树 DownloadURL 失败:', error);
  }
}
