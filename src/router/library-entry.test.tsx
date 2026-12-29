import { Suspense } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider, useRoutes } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthContext } from '@/contexts/auth.context';
import { I18nProvider } from '@/shared/i18n/react';
import { LIBRARY_ACCESS_RECHECK_EVENT, type LibraryAccessState } from '@/shared/library-access-lock';
import routes from './index';

const access = vi.hoisted(() => ({
  status: vi.fn<() => Promise<LibraryAccessState>>(),
  importDetail: vi.fn<() => Promise<void>>(),
}));
vi.mock('@/service/library-access.api', () => ({
  libraryAccessApi: { status: access.status, onRelock: () => undefined },
}));
vi.mock('@/features/workspace-resource-release', () => ({ suspendLibraryWorkspaceAccess: vi.fn() }));
vi.mock('@/components/ui/outline-icon', () => ({ default: () => null }));
vi.mock('@/components/ui/theme-foundation', () => ({ ThemeButton: 'button' }));
vi.mock('@/views/library/detail', async () => {
  await access.importDetail();
  return { default: () => <article>Private workspace</article> };
});

function Routes() {
  return useRoutes(routes);
}

function app(loading: boolean) {
  const auth = { loading, isLoggedIn: !loading, user: loading ? null : { id: 7, username: 'fixture' },
    login: vi.fn(), register: vi.fn(), setUserInfo: vi.fn(), logout: vi.fn() };
  return <MemoryRouter initialEntries={['/libraries/602']}>
    <I18nProvider locale="en-US">
      <AuthContext.Provider value={auth}>
        <Suspense fallback={<div>Whole page fallback</div>}><Routes /></Suspense>
      </AuthContext.Provider>
    </I18nProvider>
  </MemoryRouter>;
}

let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('keeps the route painted through login recovery, access, cold import and an in-place recheck', async () => {
  vi.stubGlobal('window', new EventTarget());
  const readPreference = vi.fn((key: string) => key.startsWith('recent-files-view:') ? 'list' : null);
  vi.stubGlobal('localStorage', { getItem: readPreference, setItem: vi.fn() });
  const allowed = { accessLocked: false, unlocked: true, supported: true };
  let resolveAccess!: (state: LibraryAccessState) => void;
  let finishImport!: () => void;
  access.status.mockImplementation(() => new Promise(resolve => { resolveAccess = resolve; }));
  access.importDetail.mockReturnValue(new Promise(resolve => { finishImport = resolve; }));
  const placeholder = () => {
    expect(view.root.findByProps({ 'data-library-entry': '' }).props['aria-busy']).toBe('true');
    expect(view.root.findAllByType('button')).toHaveLength(0);
    expect(view.root.findAllByType('article')).toHaveLength(0);
    expect(JSON.stringify(view.toJSON())).not.toContain('Whole page fallback');
  };

  await act(async () => { view = create(app(true)); });
  placeholder();
  expect(access.status).not.toHaveBeenCalled();
  await act(async () => view.update(app(false)));
  placeholder();
  expect(access.status).toHaveBeenCalledOnce();
  expect(access.importDetail).not.toHaveBeenCalled();
  expect(readPreference).not.toHaveBeenCalled();

  await act(async () => resolveAccess(allowed));
  await vi.waitFor(() => expect(access.importDetail).toHaveBeenCalledOnce());
  placeholder();
  expect(view.root.findByProps({ 'data-recent-skeleton': 'list' })).toBeDefined();
  await act(async () => { finishImport(); await vi.dynamicImportSettled(); });
  const workspace = view.root.findByType('article');
  act(() => { window.dispatchEvent(new Event(LIBRARY_ACCESS_RECHECK_EVENT)); });
  expect(view.root.findByType('article')).toBe(workspace);
  await act(async () => resolveAccess({ ...allowed, accessLocked: true, unlocked: false }));
  expect(view.root.findAllByType('article')).toHaveLength(0);
  expect(view.root.findByType('h1').children).toEqual(['This library is locked.']);
});

it.each([[true, '/settings'], [false, '/login']] as const)('replaces the retired tag route after auth (logged in=%s)', async (isLoggedIn, target) => {
  const legacy = routes.find(route => route.path === '/settings/tags')!;
  const router = createMemoryRouter([legacy, { path: target, element: <span>Home</span> }], { initialEntries: ['/settings/tags'] });
  const auth = { loading: false, isLoggedIn, user: isLoggedIn ? { id: 7, username: 'fixture' } : null,
    login: vi.fn(), register: vi.fn(), setUserInfo: vi.fn(), logout: vi.fn() };
  try {
    await act(async () => {
      view = create(<AuthContext.Provider value={auth}><RouterProvider router={router} /></AuthContext.Provider>);
    });
    expect(router.state.location.pathname).toBe(target);
    expect(router.state.historyAction).toBe('REPLACE');
  } finally {
    router.dispose();
  }
});
