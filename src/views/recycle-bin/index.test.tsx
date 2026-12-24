import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import Workspace from '@/features/system-workspace/views/recycle-bin';
import RecycleBin from './index';

const mocks = vi.hoisted(() => ({
  list: vi.fn(), confirm: vi.fn(), remove: vi.fn(), clear: vi.fn(), dirty: vi.fn(),
  error: vi.fn(), warning: vi.fn(), success: vi.fn(),
}));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: '3' }), useNavigate: () => vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({ Button: 'button', Empty: 'div', Typography: { Title: 'h2' }, Toast: mocks }));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronLeft: 'span' }));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: mocks.confirm }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerAccountScope: () => 'user:7' }));
vi.mock('@/features/file-explorer/hooks/useRepositoryTree', () => ({ markRepositoryTreeSnapshotDirty: mocks.dirty }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ fetchRecycleBinItems: mocks.list }));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({
  hardDeleteNodeSubtree: mocks.remove, clearRecycleBinWithViewerCleanup: mocks.clear,
}));
vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: () => 'zh-CN' }));
vi.mock('@/utils/windowActivation', () => ({ requestDesktopWindowActivation: vi.fn() }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }));

it('keeps both Trash lists, expanded locations and confirmed changes scoped to their own entry', async () => {
  const item = { id: 8, type: 'dir', deletedDescendantCount: 2, deletedAt: '',
    storageLocations: ['a', 'b', 'c'].map(storageBucket => ({ storageBucket })) };
  mocks.list.mockImplementation(async libraryId => [{ ...item, libraryId, name: `item-${libraryId}` }]);
  mocks.confirm.mockReturnValue({ destroy: vi.fn(), update: vi.fn() });
  mocks.remove.mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce({ draftCleanupFailed: true });
  mocks.clear.mockResolvedValue({ clearedCount: 1 });
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    ui = TestRenderer.create(<>
      <RecycleBin />
      <Workspace currentView="recycle-bin" libraryId={4} onClose={vi.fn()} onOpenLegacyRoute={vi.fn()} onOpenView={vi.fn()} />
    </>);
  });
  const names = () => ui.root.findAllByProps({ className: 'name-text' }).map(node => node.props.title);
  const submit = async () => {
    const dialog = mocks.confirm.mock.calls[mocks.confirm.mock.calls.length - 1][0];
    await act(async () => { await dialog.onOk(); dialog.afterClose(); });
  };

  try {
    expect(names()).toEqual(['item-3', 'item-4']);
    act(() => ui.root.findAllByProps({ className: 'storage-more' })[0].props.onClick());
    expect(ui.root.findAllByProps({ className: 'storage-location-text' })).toHaveLength(5);
    const remove = () => act(() => {
      const row = ui.root.findByProps({ className: 'row item-row' });
      row.findByProps({ className: 'icon-button danger', disabled: false }).props.onClick();
    });
    remove();
    expect(mocks.remove).not.toHaveBeenCalled();
    await submit();
    expect(mocks.error).toHaveBeenCalledOnce();
    expect(mocks.dirty).not.toHaveBeenCalled();
    expect(names()).toEqual(['item-3', 'item-4']);
    remove();
    await submit();
    expect(mocks.remove).toHaveBeenCalledWith({ libraryId: 4, accountScope: 'user:7', ancestorId: 8, expectedDescendantCount: 2 });
    expect(mocks.warning).toHaveBeenCalledOnce();
    expect(names()).toEqual(['item-3']);
    act(() => ui.root.findByProps({ className: 'toolbar-button', type: 'danger' }).props.onClick());
    expect(mocks.clear).not.toHaveBeenCalled();
    await submit();
    expect(mocks.clear).toHaveBeenCalledWith({ libraryId: 3, accountScope: 'user:7', items: [{ ...item, libraryId: 3, name: 'item-3' }] });
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(names()).toEqual([]);
    expect(mocks.dirty.mock.calls).toEqual([[4], [3]]);
    expect(mocks.list.mock.calls).toEqual([[3], [4]]);
  } finally {
    act(() => ui.unmount());
  }
});
