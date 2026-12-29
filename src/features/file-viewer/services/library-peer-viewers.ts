import { normalizeAgentNodeConfigFields } from '@/shared/agent/agent-node-config';
import { fetchNodeDetailById } from '@/features/file-explorer/services/file.api';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { libraryWindowScope, subscribeLibraryWindowChanges } from '@/service/library-window-changes';
import { viewerDraftStore } from '../session/viewer-draft-store';
import { createViewerResourceKey } from '../session/viewer-session-identity';
import { nodeBelongsToLibrary } from './reconcile-open-viewers';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { notifyLibraryFileContentChanged } from './file-content-events';
import { notifyLibraryFilesDeleted } from './file-deletion-events';

export function watchPeerViewerChanges(
  scope: { accountScope: string; backendScope: string; libraryId: number },
  openNodes: () => { nodeIds: Set<number>; archiveIds: Set<number> },
) {
  let active = true;
  const pending = new Map<number, { metadata: boolean; configuration: boolean }>();
  const unsubscribe = subscribeLibraryWindowChanges(libraryWindowScope(scope.accountScope, scope.backendScope, scope.libraryId), change => {
    if (change.kind === 'tree' || change.kind === 'labels') return;
    const { nodeIds, archiveIds } = openNodes();
    if (change.kind === 'sorted' || change.kind === 'children-configured') {
      if (change.kind === 'sorted' ? archiveIds.has(change.parentId) : archiveIds.size > 0) {
        notifyLibraryNodesMutated({ ...scope, affectedParentIds: [], childrenChange: change });
      }
      return;
    }
    if (change.kind === 'content') {
      if (nodeIds.has(change.nodeId)) notifyLibraryFileContentChanged({ ...scope, nodeId: change.nodeId });
      return;
    }
    const candidates = change.kind === 'deleted' || change.kind === 'transferred' ? change.nodeIds ?? nodeIds : 'nodeId' in change ? [change.nodeId] : [];
    for (const nodeId of candidates) {
      const previous = pending.get(nodeId);
      const request = {
        configuration: change.kind === 'configuration' || previous?.configuration === true,
        metadata: change.kind === 'metadata' || previous?.metadata === true,
      };
      const mayAffectArchive = request.configuration || request.metadata;
      if (!nodeIds.has(nodeId) && !(mayAffectArchive && archiveIds.size)) continue;
      pending.set(nodeId, request);
      const current = () => active && pending.get(nodeId) === request;
      if (change.kind === 'transferred') {
        // 核对源库中的可见性。节点若已移回来，保留预览；迁出也保留原库的本机草稿。
        void nodeBelongsToLibrary(nodeId, scope.libraryId).then(present => {
          if (!present && current() && openNodes().nodeIds.has(nodeId)) {
            notifyLibraryFilesDeleted({ ...scope, nodeIds: [nodeId] });
          }
        }).catch(error => runtimeLogger.warn('核对迁出节点的预览失败', error))
          .finally(() => { if (pending.get(nodeId) === request) pending.delete(nodeId); });
        continue;
      }
      void fetchNodeDetailById(nodeId).then(detail => {
        if (!current() || detail.libraryId !== scope.libraryId || detail.id !== nodeId) return;
        const open = openNodes();
        if (!open.nodeIds.has(nodeId) && !(mayAffectArchive && open.archiveIds.has(detail.parentId))) return;
        if (request.metadata || request.configuration) notifyLibraryNodesMutated({
          ...scope, nodeId, affectedParentIds: [detail.parentId], name: detail.name, ext: detail.ext,
          type: detail.type, configChanged: request.configuration,
          ...(request.configuration && normalizeAgentNodeConfigFields(detail)),
        });
      }).catch(error => {
        if (current() && error instanceof IpcRequestError && error.status === 404 && openNodes().nodeIds.has(nodeId)) {
          const identity = createViewerResourceKey({ ...scope, viewerKind: 'text', nodeId });
          if (identity) void viewerDraftStore.discardDrafts([identity]).catch(error => runtimeLogger.warn('清理已删文件的草稿失败', error));
          notifyLibraryFilesDeleted({ ...scope, nodeIds: [nodeId] });
        }
      }).finally(() => { if (pending.get(nodeId) === request) pending.delete(nodeId); });
    }
  });
  return () => { active = false; unsubscribe(); };
}
