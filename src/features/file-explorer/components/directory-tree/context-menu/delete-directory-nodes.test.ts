import { expect, it, vi } from 'vitest';
import { Toast } from '@douyinfe/semi-ui';
import { softDeleteNodeSubtree } from '../../../services/node-deletion';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { deleteDirectoryNodes } from './delete-directory-nodes';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/service/overlay/overlay.api', () => ({ openOverlay: async () => ({ type: 'confirm' }) }));
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({
  globalAudioPlayer: { getState: () => ({ src: 'playing' }), clear: vi.fn() },
}));
vi.mock('../../../services/node-deletion', () => ({ softDeleteNodeSubtree: vi.fn() }));
vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: () => 'en-US' }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug: vi.fn(), error: vi.fn() } }));

const library = { rootNodeId: 1, libraryId: 7, viewerAccountScope: 'scope' };
const nodes = [2, 3, 4].map(id => ({ id, libraryId: 7, key: '1:' + id, parentId: 1, type: 'dir', name: '', label: '', isLeaf: false }));
const action = { action: 'delete', node: nodes[0], targets: { nodes, roots: nodes }, actionBackend: 'first', inActionScope: () => true };
const result = { draftCleanupFailed: false, viewerSessionCleanupFailed: false, subtreeCollectionFailed: false };

it('refreshes once and clears only confirmed subtrees after a partial delete', async () => {
  const order: string[] = [];
  vi.mocked(softDeleteNodeSubtree).mockImplementation(async ({ ancestorId, beforeDelete }) => {
    await beforeDelete?.();
    if (ancestorId === 3) throw new Error('failed');
    return { ...result, deletedNodeIds: [ancestorId, 10] };
  });
  vi.mocked(globalAudioPlayer.clear).mockImplementationOnce(() => { order.push('audio'); });
  await deleteDirectoryNodes(action, library, {
    onDeleteSuccess: (_, key) => order.push('deleted:' + key),
    refreshParents: async ids => { order.push('refresh:' + ids); return true; },
    removeDeletedSelection: ids => order.push('remove:' + [...ids]),
  }, {
    tabs: [{ id: 'tab', libraryId: 7, nodeId: 10, fileUrl: 'playing', fileType: 'audio', fileName: null, contentRevision: null, loading: false }],
    closeTabByNodeId: id => { order.push('close:' + id); },
  });
  expect(order).toEqual(['deleted:1:2', 'deleted:1:4', 'refresh:1', 'close:2', 'close:10', 'close:4', 'audio', 'remove:2,10,4']);
  expect(Toast.error).toHaveBeenCalledOnce();
  expect(Toast.success).not.toHaveBeenCalled();
});

it('checks scope again after collecting a subtree, before deletion and before starting the next root', async () => {
  let active = true;
  const removed = vi.fn();
  vi.mocked(softDeleteNodeSubtree).mockReset().mockImplementation(async ({ beforeDelete }) => {
    active = false;
    await beforeDelete?.();
    removed();
    return { ...result, deletedNodeIds: [2] };
  });
  await deleteDirectoryNodes({ ...action, inActionScope: () => active }, library, {
    removeDeletedSelection: removed, onDeleteSuccess: removed, refreshParents: removed,
  }, { tabs: [], closeTabByNodeId: removed });
  expect(softDeleteNodeSubtree).toHaveBeenCalledOnce();
  expect(removed).not.toHaveBeenCalled();
});
