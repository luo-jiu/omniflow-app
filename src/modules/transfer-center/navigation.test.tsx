import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter, useLocation, useRoutes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import routes from '@/router';
import { legacyTransferDestination, libraryTransferPath, readTransferSelection } from './navigation';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ loading: false, isLoggedIn: true }) }));
vi.mock('@/router/library-access-gate', () => ({ LibraryAccessGate: () => null }));

let view: ReactTestRenderer | undefined;
afterEach(() => { if (view) act(() => view!.unmount()); view = undefined; });

function LegacyRoutes() {
  const { pathname, search } = useLocation();
  const element = useRoutes([
    ...routes.filter(route => route.path === '/upload-center' || route.path === '/transfer-center'),
    { path: '*', element: <span>{pathname + search}</span> },
  ]);
  return element;
}

it.each([
  ['/upload-center', '/libraries'],
  ['/transfer-center?tab=migration', '/libraries'],
  ['/transfer-center?tab=copy&targetLibraryId=42&operationId=op', '/libraries'],
  ['/upload-center?libraryId=-3', '/libraries'],
  ['/transfer-center?libraryId=0&tab=copy', '/libraries'],
  ['/transfer-center?libraryId=7&tab=migration', '/libraries/7?tasks=migration'],
  ['/transfer-center?libraryId=7&tab=processing', '/libraries/7?tasks=upload'],
  ['/upload-center?libraryId=7', '/libraries/7?tasks=upload'],
])('routes the original address %s to %s', async (oldPath, expected) => {
  await act(async () => {
    view = create(<MemoryRouter initialEntries={[oldPath]}>
      <LegacyRoutes />
    </MemoryRouter>);
  });
  expect(view!.root.findByType('span').children).toEqual([expected]);
});

it('keeps the operation identifier intact across legacy and current copy links, including reserved URL characters', () => {
  const operationId = 'op/with +?&=#';
  const legacyQuery = new URLSearchParams({ tab: 'copy', libraryId: '7', targetLibraryId: '9', operationId });
  const next = legacyTransferDestination(legacyQuery.toString());
  expect(next).toBe(libraryTransferPath(7, { section: 'copy', targetLibraryId: 9, operationId }));
  const parsed = new URL(next, 'https://local.test');
  expect(parsed.pathname).toBe('/libraries/7');
  expect(readTransferSelection(parsed.searchParams)).toEqual({ section: 'copy', targetLibraryId: 9, operationId });
});

it('defaults same-library copy links to the source library and ignores task-specific fields on general lists', () => {
  expect(legacyTransferDestination('?libraryId=5&tab=copy&operationId=one')).toBe('/libraries/5?tasks=copy&operationId=one&targetLibraryId=5');
  expect(legacyTransferDestination('?libraryId=5&tab=migration&operationId=old&targetLibraryId=9')).toBe('/libraries/5?tasks=migration');
  expect(readTransferSelection(new URLSearchParams('operationId=old'))).toBeNull();
});
