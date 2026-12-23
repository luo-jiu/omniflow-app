import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import LibraryPage from './index';
import LibraryCard from './components/library-card';
import LocalViewer from '@/components/business/app-main';
import { LibraryOverviewModal } from '@/features/resource-monitor/components/LibraryOverviewModal';
import type { LibraryAccessState } from '@/shared/library-access-lock';

const access = vi.hoisted(() => ({ status: vi.fn(), verify: vi.fn(), menu: vi.fn() }));
const viewer = vi.hoisted(() => ({ tabs: [] as { id: string }[], activeTabId: null as string | null, reloadActiveTab: vi.fn() }));
vi.mock('@/contexts/FileViewerContext', () => ({ FileViewerProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => viewer }));
vi.mock('@/components/business/app-main', () => ({ default: () => null }));
vi.mock('@/components/business/media-hub-popover/MediaHubButton', () => ({ MediaHubButton: () => null }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({ Avatar: () => null, Toast: { error: vi.fn() } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 12 }, isLoggedIn: true }) }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerAccountScope: () => 'fixture-account' }));
vi.mock('./hooks/useLibraryPage.ts', () => ({ useLibraryPage: () => ({ libraries: [{ id: 4, name: 'Fixture' }] }) }));
vi.mock('@/service/library-access.api', () => ({
  libraryAccessApi: { status: access.status, verify: access.verify, canVerify: () => true },
}));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu: access.menu }), ViewerContextMenu: () => null,
}));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: vi.fn() }));
vi.mock('@/features/system-workspace/registry', () => ({ systemWorkspaceMeta: {}, systemWorkspaceViews: {} }));
vi.mock('@/features/workspace-resource-release', () => ({ disposeLibraryWorkspace: vi.fn() }));
vi.mock('@/features/resource-monitor/components/LibraryOverviewModal', () => ({ LibraryOverviewModal: () => null }));
vi.mock('./components/library-card', () => ({ default: () => null }));
vi.mock('./components/quick-access-sidebar', () => ({ default: () => null }));
vi.mock('./components/library-create-modal', () => ({ default: () => null }));
vi.mock('./components/LibraryCliSessionModal', () => ({ LibraryCliSessionModal: () => null }));

let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  viewer.tabs = [];
  viewer.activeTabId = null;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('refreshes only the local file whose tab opened the menu', async () => {
  vi.stubGlobal('window', {});
  viewer.tabs = [{ id: 'local:1' }, { id: 'local:2' }];
  viewer.activeTabId = 'local:2';
  await act(async () => { view = create(<LibraryPage />); });
  const openTabMenu = view.root.findByType(LocalViewer).props.onTabContextMenu;
  act(() => openTabMenu({}, null));
  expect(access.menu).not.toHaveBeenCalled();
  act(() => openTabMenu({}, { kind: 'file', id: 'local:1', tab: viewer.tabs[0] }));
  const [openLocal, refresh] = access.menu.mock.calls[0][1];
  expect(openLocal.key).toBe('open-local-files');
  expect(refresh).toMatchObject({ key: 'refresh-tab', label: '刷新' });
  act(() => refresh.onClick());
  expect(viewer.reloadActiveTab.mock.calls).toEqual([['local:1']]);
});

it.each([false, true])('checks an unmarked card before reading its overview (granted=%s)', async granted => {
  let finish!: (state: LibraryAccessState) => void;
  access.status.mockReturnValueOnce(new Promise<LibraryAccessState>(resolve => { finish = resolve; }));
  access.verify.mockResolvedValue(null);
  vi.stubGlobal('window', {});
  act(() => { view = create(<LibraryPage />); });
  act(() => view.root.findByType(LibraryCard).props.onContextMenu({}));
  const item = access.menu.mock.calls[0][1].find((item: { key: string }) => item.key === 'overview');
  act(() => item.onClick());
  expect(access.status).toHaveBeenCalledWith(4);
  expect(view.root.findByType(LibraryOverviewModal).props.accessReady).toBe(false);
  await act(async () => finish({ accessLocked: !granted, unlocked: granted, supported: true }));
  if (granted) expect(view.root.findByType(LibraryOverviewModal).props.accessReady).toBe(true);
  else {
    expect(access.verify).toHaveBeenCalledWith(4, 'unlock');
    expect(view.root.findAllByType(LibraryOverviewModal)).toHaveLength(0);
  }
});
