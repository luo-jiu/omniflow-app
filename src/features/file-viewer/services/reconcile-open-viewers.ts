import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { readNodeTags } from '@/features/tag-management/services/tag.api';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { notifyLibraryFilesDeleted, type LibraryFileDeletion } from './file-deletion-events';

type PreviewTab = Pick<FileViewerTab, 'nodeId' | 'libraryId'>;
type Scope = Omit<LibraryFileDeletion, 'nodeIds'>;
const CHECKS_PER_BATCH = 4;

export async function nodeBelongsToLibrary(nodeId: number, libraryId: number) {
  try {
    await readNodeTags(nodeId, libraryId, 'file_label');
    return true;
  } catch (error) {
    // 代理、旧后端缺路由也可能返回 HTTP 404，只有节点接口的业务回执表示该库没有此节点。
    if (error instanceof IpcRequestError && error.status === 404 && error.apiCode === 'A000001') return false;
    throw error;
  }
}

/** 核对页签快照的库归属。只关闭仍是同一实例的页签，沿用文件关闭时的草稿和媒体生命周期。 */
export async function reconcileOpenViewerNodes(
  scope: Scope, getTabs: () => readonly PreviewTab[], isCurrent: () => boolean,
) {
  const tabs = new Map<number, PreviewTab>();
  for (const tab of getTabs()) {
    if (tab.libraryId === scope.libraryId && tab.nodeId && Number.isSafeInteger(tab.nodeId) && tab.nodeId > 0) {
      tabs.set(tab.nodeId, tab);
    }
  }
  const entries = [...tabs];
  let complete = true;
  for (let i = 0; i < entries.length && isCurrent(); i += CHECKS_PER_BATCH) {
    const batch = entries.slice(i, i + CHECKS_PER_BATCH);
    const states = await Promise.allSettled(batch.map(([id]) => nodeBelongsToLibrary(id, scope.libraryId)));
    if (!isCurrent()) return false;
    const live = new Set(getTabs());
    const absent = batch.filter(([, tab], j) => {
      const state = states[j];
      if (state.status !== 'fulfilled' || state.value) return false;
      if (live.has(tab)) return true;
      complete = false;
      return false;
    }).map(([id]) => id);
    if (absent.length) notifyLibraryFilesDeleted({ ...scope, nodeIds: absent });
    const failed = states.find(state => state.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
  }
  return complete && isCurrent();
}
