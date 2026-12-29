import { createNode } from './file.api';
import { notifyLibraryNodesMutated } from './node-mutation-events';

export class DestinationFolderReceiptError extends Error {}

// A new folder is committed independently of the subsequent copy or move.
export function destinationFolderCreator(accountScope: string | null, backendScope: string) {
  if (!accountScope) return undefined;
  return async (libraryId: number, parentId: number, name: string) => {
    const folder = await createNode({ libraryId, parentId, name, type: 'dir', strictParent: true, conflictPolicy: 'error' });
    const id = Number(folder.id);
    if (folder.type !== 'dir' || !Number.isSafeInteger(id) || id <= 0 || id === parentId ||
        Number(folder.libraryId) !== libraryId || Number(folder.parentId) !== parentId) {
      throw new DestinationFolderReceiptError('Invalid destination folder receipt');
    }
    notifyLibraryNodesMutated({ accountScope, backendScope, libraryId, parentId, nodeId: id, affectedParentIds: [parentId] });
    return id;
  };
}
