import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { RecycleBinPreview } from '@/features/file-explorer/components/RecycleBinPreview';
import Workspace from '@/features/system-workspace/views/recycle-bin';
import { LibraryAccessGate } from '@/router/library-access-gate';
import { ipcRequest } from '@/service/request/ipcRequest';
import { I18nProvider } from '@/shared/i18n/react';
import RecycleBin from './index';

const mocks = vi.hoisted(() => ({
  list: vi.fn(), overview: vi.fn(), confirm: vi.fn(), remove: vi.fn(), clear: vi.fn(), dirty: vi.fn(),
  error: vi.fn(), warning: vi.fn(), success: vi.fn(), restore: vi.fn(),
  account: 'user:7' as string | null, status: vi.fn(), onRelock: vi.fn(),
}));
vi.mock('react-dom', async importOriginal => ({
  ...await importOriginal<typeof import('react-dom')>(),
  createPortal: (children: React.ReactNode, host: Element) => <div data-portal-host={host}>{children}</div>,
}));
vi.mock('react-router-dom', () => ({
  useParams: () => ({ id: '3' }), useNavigate: () => vi.fn(), useNavigationType: () => 'POP',
  useLocation: () => ({ key: 'trash', pathname: '/libraries/3/recycle-bin' }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 7 } }) }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => null, getUsername: () => null } }));
vi.mock('@/features/workspace-resource-release', () => ({ suspendLibraryWorkspaceAccess: vi.fn() }));
vi.mock('@/service/auth-session-release', () => ({ listenAuthSessionCleared: vi.fn() }));
vi.mock('@/service/library-access.api', () => ({
  libraryAccessApi: { status: mocks.status, onRelock: mocks.onRelock, canVerify: () => true },
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: mocks, Popover: ({ children }: { children: React.ReactElement }) => children }));
vi.mock('@/features/resource-monitor/services/resource-monitor.api', () => ({ fetchLibraryOverview: mocks.overview }));
vi.mock('@/features/file-explorer/components/RecycleBinPreview', () => ({ RecycleBinPreview: () => null }));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: mocks.confirm }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerAccountScope: () => mocks.account }));
vi.mock('@/features/file-explorer/hooks/useRepositoryTree', () => ({ markRepositoryTreeSnapshotDirty: mocks.dirty }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchRecycleBinItems: mocks.list, restoreNodeAndChildren: mocks.restore,
}));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({
  hardDeleteNodeSubtree: mocks.remove, clearRecycleBinWithViewerCleanup: mocks.clear,
}));
vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: () => 'zh-CN' }));
vi.mock('@/utils/windowActivation', () => ({ requestDesktopWindowActivation: vi.fn() }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn(), error: vi.fn() } }));

afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); mocks.account = 'user:7'; });

function button(root: TestRenderer.ReactTestInstance, name: string) {
  return root.find(node => node.type === 'button' && node.props['aria-label'] === name);
}

it('projects just the count and icon actions into the active window and keeps refresh last', async () => {
  const main = {} as HTMLDivElement;
  const secondary = {} as HTMLDivElement;
  mocks.list.mockResolvedValueOnce([{ id: 8, libraryId: 4, type: 'file', name: 'a.txt', deletedAt: '' }])
    .mockResolvedValueOnce([]);
  const render = (host: HTMLDivElement | null, visible = true) => (
    <LibraryWorkspaceControlsContext.Provider value={{ archiveViewToolbarHost: host }}>
      <WorkspaceVisibilityContext.Provider value={visible}>
        <Workspace currentView="recycle-bin" libraryId={4} onClose={vi.fn()} onOpenLegacyRoute={vi.fn()} onOpenView={vi.fn()} />
      </WorkspaceVisibilityContext.Provider>
    </LibraryWorkspaceControlsContext.Provider>
  );
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(render(main)); });
  try {
    const controls = ui.root.findByProps({ 'data-portal-host': main });
    expect(controls.find(node => node.type === 'span' && node.props.role === 'status').children).toEqual(['共 1 项']);
    const actions = controls.findAllByType('button');
    expect(actions.map(node => node.props['aria-label'])).toEqual(['清空回收站', '刷新']);
    for (const action of actions) {
      expect(action.props.title).toBe(action.props['aria-label']);
      expect(action.findAllByType('svg')).toHaveLength(1);
      expect(action.children).toHaveLength(1);
    }
    expect(ui.root.findAllByType('h2')).toHaveLength(0);
    act(() => ui.update(render(null)));
    expect(ui.root.findAllByProps({ title: '刷新' })).toHaveLength(0);
    act(() => ui.update(render(main, false)));
    expect(ui.root.findAllByProps({ title: '清空回收站' })).toHaveLength(0);
    act(() => ui.update(render(secondary)));
    const moved = ui.root.findByProps({ 'data-portal-host': secondary });
    await act(async () => button(moved, '刷新').props.onClick());
    expect(button(moved, '清空回收站').props.disabled).toBe(true);
    expect(mocks.list.mock.calls).toEqual([[4], [4]]);
  } finally {
    act(() => ui.unmount());
  }
});

it('keeps both Trash lists, bucket summaries and confirmed changes scoped to their own entry', async () => {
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
    expect(ui.root.findAllByProps({ className: 'bucket-name' }).map(node => node.children)).toEqual([['a'], ['a']]);
    expect(ui.root.findAllByProps({ className: 'storage-more' })).toHaveLength(2);
    expect(ui.root.findAllByProps({ className: 'storage', role: 'cell' })[0].props.title).toMatch(/桶 a.*\n桶 b.*\n桶 c/);
    expect(mocks.overview).not.toHaveBeenCalled();
    const remove = () => act(() => button(ui.root, '彻底删除 item-4').props.onClick());
    remove();
    expect(mocks.confirm.mock.calls[0][0].content).toContain('「item-4」');
    expect(mocks.confirm.mock.calls[0][0].content).toContain('不会直接删除');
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
    act(() => button(ui.root.findByType(RecycleBin), '清空回收站').props.onClick());
    expect(mocks.clear).not.toHaveBeenCalled();
    expect(mocks.confirm.mock.calls[2][0].content).toContain('存储桶不可达');
    await submit();
    expect(mocks.clear).toHaveBeenCalledWith({ libraryId: 3, accountScope: 'user:7', items: [{ ...item, libraryId: 3, name: 'item-3' }] });
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(names()).toEqual([]);
    expect(button(ui.root.findByType(RecycleBin), '清空回收站').props.disabled).toBe(true);
    expect(mocks.dirty.mock.calls).toEqual([[4], [3]]);
    expect(mocks.list.mock.calls).toEqual([[3], [4]]);
  } finally {
    act(() => ui.unmount());
  }
});

it('marks only matching unreachable buckets without blocking recovery, cleanup or on-demand preview', async () => {
  const file = { id: 1, libraryId: 3, type: 'file', name: 'demo', ext: 'mp4', deletedAt: '',
    storageProvider: 'local', storageBucket: 'recordings' };
  mocks.list.mockResolvedValue([
    file, { ...file, id: 2, name: 'other', storageProvider: 'cloud' },
    { ...file, id: 3, name: 'old', storageBucket: 'previous' },
    { ...file, id: 4, type: 'dir', name: 'mixed', storageLocations: [
      { storageProvider: 'cloud', storageBucket: 'recordings' },
      { storageProvider: 'local', storageBucket: 'recordings' },
    ] },
  ]);
  mocks.overview.mockResolvedValue({ libraryId: 3, buckets: [
    { provider: 'local', bucket: 'recordings', status: 'error' },
    { provider: 'cloud', bucket: 'recordings', status: 'ok' },
  ] });
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(<I18nProvider locale="en-US"><RecycleBin /></I18nProvider>); });
  try {
    expect(mocks.overview.mock.calls).toEqual([[3]]);
    const storage = ui.root.findAllByProps({ className: 'storage', role: 'cell' });
    expect(storage[0].props.title).toContain('Unreachable');
    expect(storage[1].props.title).toContain('Reachable');
    expect(storage[2].props.title).toContain('Unverified');
    expect(storage[3].props.title).toMatch(/cloud.*Reachable\nlocal.*Unreachable/);
    expect(ui.root.findAllByProps({ className: 'unreachable' })).toHaveLength(2);
    expect(ui.root.findAll(node => node.type === 'div' && node.props['data-first-row'] === 'plain')).toHaveLength(1);
    expect(ui.root.findAll(node => node.type === 'span' && node.props['data-file-paper'] === '')).toHaveLength(3);
    expect(ui.root.findAllByType(RecycleBinPreview)).toHaveLength(0);
    const preview = button(ui.root, 'demo.mp4');
    expect(preview.findAllByProps({ 'data-file-paper': '' }).length).toBeGreaterThan(0);
    const navigation = ui.root.findByType('nav');
    expect(button(navigation, 'Empty Trash').props.disabled).toBe(false);
    expect(button(navigation, 'Refresh').props.disabled).toBe(false);
    for (const action of ['Restore demo.mp4', 'Delete demo.mp4 permanently', 'Empty Trash']) {
      expect(button(ui.root, action).props.disabled).toBe(false);
    }
    act(() => preview.props.onClick());
    expect(ui.root.findByType(RecycleBinPreview).props.item).toEqual(file);
  } finally {
    act(() => ui.unmount());
  }
});

it('keeps the list usable when the bucket check fails and ignores late results after refresh', async () => {
  const file = { id: 1, libraryId: 3, type: 'file', name: 'test', ext: 'txt', deletedAt: '',
    storageProvider: 'storage', storageBucket: 'archive' };
  mocks.list.mockResolvedValue([file]);
  let resolve!: (value: unknown) => void;
  mocks.overview.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockRejectedValueOnce(new Error('offline'));
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(<RecycleBin />); });
  try {
    expect(button(ui.root, 'test.txt').props.disabled).toBe(false);
    await act(async () => button(ui.root, '刷新').props.onClick());
    await act(async () => resolve({ libraryId: 3, buckets: [{ provider: 'storage', bucket: 'archive', status: 'error' }] }));
    expect(ui.root.findByProps({ className: 'storage', role: 'cell' }).props.title).toContain('未核实');
    expect(ui.root.findAllByProps({ className: 'unreachable' })).toHaveLength(0);
    expect(button(ui.root, '清空回收站').props.disabled).toBe(false);
    expect(mocks.error).not.toHaveBeenCalled();
  } finally {
    act(() => ui.unmount());
  }
});

it('uses the same full file name for preview and a cancellable permanent deletion', async () => {
  const name = 'report.DOCX';
  const file = { id: 8, type: 'file', name, ext: '.docx', fileSize: 0, deletedAt: '', libraryId: 3 };
  mocks.list.mockResolvedValue([file, { ...file, id: 9, name: 'different library', libraryId: 4 }]);
  mocks.confirm.mockReturnValue({ destroy: vi.fn(), update: vi.fn() });
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(<RecycleBin />); });
  try {
    expect(ui.root.findAllByProps({ className: 'name-text' })).toHaveLength(1);
    expect(ui.root.findByProps({ className: 'size' }).children).toEqual(['0 B']);
    act(() => button(ui.root, name).props.onClick());
    const preview = ui.root.findByType(RecycleBinPreview);
    expect(preview.props).toMatchObject({ item: file, libraryId: 3 });
    act(() => preview.props.onClose());
    act(() => button(ui.root, '彻底删除 report.DOCX').props.onClick());
    const dialog = mocks.confirm.mock.calls[0][0];
    expect(dialog.content).toContain('「report.DOCX」');
    act(() => dialog.afterClose());
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(button(ui.root, name).props.disabled).toBe(false);
  } finally {
    act(() => ui.unmount());
  }
});

it('previews only from the file and drops the preview on close, hide and library changes', async () => {
  const file = { id: 8, type: 'file', name: 'sample', ext: 'txt', deletedAt: '', libraryId: 4 };
  const folder = { id: 9, type: 'dir', name: 'folder', deletedAt: '', libraryId: 4 };
  mocks.list.mockResolvedValueOnce([file, folder]).mockResolvedValueOnce([{ ...file, libraryId: 5 }]);
  const render = (visible: boolean, libraryId = 4) => (
    <I18nProvider locale="en-US">
      <WorkspaceVisibilityContext.Provider value={visible}>
        <Workspace currentView="recycle-bin" libraryId={libraryId} onClose={vi.fn()} onOpenLegacyRoute={vi.fn()} onOpenView={vi.fn()} />
      </WorkspaceVisibilityContext.Provider>
    </I18nProvider>
  );
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(render(true)); });
  const preview = () => ui.root.findAllByType(RecycleBinPreview);
  try {
    expect(preview()).toHaveLength(0);
    expect(ui.root.findByProps({ title: 'folder' }).type).toBe('div');
    expect(ui.root.findAllByProps({ title: 'Preview' })).toHaveLength(0);
    expect(ui.root.findAllByProps({ 'aria-haspopup': 'dialog' })).toHaveLength(1);
    expect(ui.root.findAllByProps({ className: 'actions', role: 'cell' })[0].findAllByType('button')).toHaveLength(2);
    act(() => ui.root.findByProps({ title: 'sample.txt' }).props.onClick());
    expect(preview()[0].props).toMatchObject({ item: file, libraryId: 4 });
    act(() => preview()[0].props.onClose());
    expect(preview()).toHaveLength(0);
    act(() => button(ui.root, 'sample.txt').props.onClick());
    expect(preview()[0].props).toMatchObject({ item: file, libraryId: 4 });
    act(() => ui.update(render(false)));
    expect(preview()).toHaveLength(0);
    act(() => ui.update(render(true)));
    expect(preview()).toHaveLength(0);
    act(() => button(ui.root, 'sample.txt').props.onClick());
    await act(async () => ui.update(render(true, 5)));
    expect(preview()).toHaveLength(0);
    expect(mocks.restore).not.toHaveBeenCalled();
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.clear).not.toHaveBeenCalled();
  } finally {
    act(() => ui.unmount());
  }
});

it('distinguishes a failed load from an empty list and retries in the legacy route', async () => {
  mocks.list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(<RecycleBin />); });
  const message = () => ui.root.findByProps({ className: 'empty-state' }).children;
  try {
    expect(message()).toContain('加载回收站失败');
    expect(button(ui.root, '清空回收站').props.disabled).toBe(true);
    await act(async () => button(ui.root, '刷新').props.onClick());
    expect(message()).toContain('回收站为空');
    expect(mocks.list.mock.calls).toEqual([[3], [3]]);
  } finally {
    act(() => ui.unmount());
  }
});

it('withdraws files and previews after a failed refresh, an account change or logout', async () => {
  const file = { id: 8, type: 'file', name: 'report', ext: 'txt', deletedAt: '', libraryId: 3 };
  mocks.list.mockResolvedValueOnce([file]).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([file]).mockResolvedValueOnce([{ ...file, name: 'notes' }]);
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(<RecycleBin />); });
  try {
    act(() => button(ui.root, 'report.txt').props.onClick());
    await act(async () => button(ui.root, '刷新').props.onClick());
    expect(ui.root.findAllByType(RecycleBinPreview)).toHaveLength(0);
    expect(ui.root.findAllByProps({ title: 'report.txt' })).toHaveLength(0);
    expect(button(ui.root, '清空回收站').props.disabled).toBe(true);
    await act(async () => button(ui.root, '刷新').props.onClick());
    act(() => button(ui.root, 'report.txt').props.onClick());
    mocks.account = 'user:8';
    await act(async () => ui.update(<RecycleBin />));
    expect(ui.root.findAllByType(RecycleBinPreview)).toHaveLength(0);
    expect(ui.root.findAllByProps({ title: 'report.txt' })).toHaveLength(0);
    expect(button(ui.root, 'notes.txt')).toBeDefined();
    mocks.account = null;
    await act(async () => ui.update(<RecycleBin />));
    expect(ui.root.findAllByProps({ role: 'table' })).toHaveLength(0);
    expect(mocks.list).toHaveBeenCalledTimes(4);
  } finally {
    act(() => ui.unmount());
  }
});

it('rechecks a first-load 423 without refetching in a loop and drops the preview when its library relocks', async () => {
  const fetch = vi.fn().mockResolvedValue({ status: 423, body: { code: 'LIBRARY_LOCKED' } });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { electronAPI: { fetch } }));
  mocks.status.mockResolvedValue({ supported: true, accessLocked: true, unlocked: true });
  mocks.list.mockImplementationOnce(() => ipcRequest('/v1/nodes/recycle/library/3'))
    .mockResolvedValueOnce([{ id: 8, type: 'file', name: 'report', ext: 'txt', deletedAt: '', libraryId: 3 }]);
  let ui!: TestRenderer.ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(<LibraryAccessGate><RecycleBin /></LibraryAccessGate>); });
  try {
    expect(mocks.status).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledOnce();
    expect(mocks.list).toHaveBeenCalledOnce();
    expect(button(ui.root, '清空回收站').props.disabled).toBe(true);
    await act(async () => button(ui.root, '刷新').props.onClick());
    act(() => button(ui.root, 'report.txt').props.onClick());
    const relock = mocks.onRelock.mock.calls[0][0];
    act(() => relock([4]));
    expect(ui.root.findAllByType(RecycleBinPreview)).toHaveLength(1);
    act(() => relock([3]));
    expect(ui.root.findAllByType(RecycleBinPreview)).toHaveLength(0);
    expect(ui.root.findAllByProps({ title: 'report.txt' })).toHaveLength(0);
  } finally {
    act(() => ui.unmount());
  }
});
