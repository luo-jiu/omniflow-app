import TestRenderer, { act } from 'react-test-renderer';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ipcRequest } from '@/service/request/ipcRequest';
import { I18nProvider } from '@/shared/i18n/react';
import type { AppLocale } from '@/shared/i18n/locale';
import { LibraryAccessGate } from './library-access-gate';
import { beginLibraryCardEntry } from './library-card-entry';

const route = vi.hoisted(() => ({ key: 'direct', pathname: '/libraries/3', type: 'POP' }));
const mocks = vi.hoisted(() => ({ status: vi.fn(), verify: vi.fn(), navigate: vi.fn(), suspend: vi.fn() }));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: '3' }), useLocation: () => route, useNavigationType: () => route.type, useNavigate: () => mocks.navigate }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 7 } }) }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => 'fixture', getUsername: () => 'fixture' } }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: vi.fn(), listenAuthSessionCleared: () => () => undefined }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug: vi.fn(), error: vi.fn(), warn: vi.fn() } }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { status: mocks.status, verify: mocks.verify, onRelock: () => undefined } }));
vi.mock('@/features/workspace-resource-release', () => ({ suspendLibraryWorkspaceAccess: mocks.suspend }));
vi.mock('@/components/ui/outline-icon', () => ({ default: () => null }));
vi.mock('@/components/ui/theme-foundation', () => ({ ThemeButton: (props: ComponentProps<'button'>) => <button {...props} /> }));

afterEach(() => {
  Object.assign(route, { key: 'direct', pathname: '/libraries/3', type: 'POP' });
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('rechecks on a locked HTTP response, updates the open gate in place, and unlocks the same library under English', async () => {
  const unlocked = { supported: true, accessLocked: true, unlocked: true };
  const locked = { ...unlocked, unlocked: false };
  mocks.status.mockResolvedValueOnce(unlocked).mockResolvedValueOnce(locked);
  mocks.verify.mockResolvedValueOnce(unlocked);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    electronAPI: { fetch: async () => ({ status: 423, body: { code: 'LIBRARY_LOCKED', message: '仓库已锁定' } }) },
  }));

  const gate = (locale: AppLocale) => <I18nProvider locale={locale}><LibraryAccessGate><article>中文文件.txt</article></LibraryAccessGate></I18nProvider>;
  let view!: TestRenderer.ReactTestRenderer;
  await act(async () => { view = TestRenderer.create(gate('zh-CN')); });
  expect(view.root.findByType('article').children).toEqual(['中文文件.txt']);

  await act(async () => { await expect(ipcRequest('/v1/library/3/nodes')).rejects.toMatchObject({ status: 423 }); });
  expect(mocks.suspend).toHaveBeenCalledWith(3);
  expect(view.root.findByType('h1').children).toEqual(['仓库已锁定']);
  expect(view.root.findAllByType('article')).toHaveLength(0);

  act(() => view.update(gate('en-US')));
  expect(mocks.status).toHaveBeenCalledTimes(2);
  expect(view.root.findByType('h1').children).toEqual(['This library is locked.']);
  const unlock = view.root.findAllByType('button')[1];
  expect(unlock.children).toEqual(['Unlock library']);
  await act(async () => { unlock.props.onClick(); });
  expect(mocks.verify).toHaveBeenCalledWith(3, 'unlock');
  expect(view.root.findByType('article').children).toEqual(['中文文件.txt']);
  act(() => view.unmount());
});

it('opens from the checked card, keeps the workspace on state replacement, and checks again for the recycle bin', async () => {
  const history = { state: { key: 'list' } };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { history }));
  const allowed = { supported: true, accessLocked: false, unlocked: true };
  const entry = beginLibraryCardEntry(3, 7);
  entry.navigate(allowed, () => {
    history.state.key = 'detail';
    Object.assign(route, { key: 'detail', type: 'PUSH' });
  });
  entry.finish();
  const gate = () => <I18nProvider locale="en-US"><LibraryAccessGate><article>fixture</article></LibraryAccessGate></I18nProvider>;
  let view!: TestRenderer.ReactTestRenderer;
  await act(async () => { view = TestRenderer.create(gate()); });
  expect(view.root.findByType('article').children).toEqual(['fixture']);

  // The detail page clears its reveal-download state with a same-path replacement.
  Object.assign(route, { key: 'cleanup', type: 'REPLACE' });
  await act(async () => { view.update(gate()); });
  expect(mocks.status).not.toHaveBeenCalled();

  Object.assign(route, { key: 'bin', pathname: '/libraries/3/recycle-bin', type: 'PUSH' });
  mocks.status.mockResolvedValueOnce({ ...allowed, accessLocked: true, unlocked: false });
  await act(async () => { view.update(gate()); });
  expect(mocks.status).toHaveBeenCalledOnce();
  expect(view.root.findAllByType('article')).toHaveLength(0);
  act(() => view.unmount());
});
