import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import UploadCenterBody from '@/modules/upload-center/components/UploadCenterBody';
import CopyTaskList from '@/modules/transfer-center/components/CopyTaskList';
import MigrationTaskList from '@/modules/transfer-center/components/MigrationTaskList';
import UploadsWorkspace from './index';

vi.mock('@/modules/upload-center/components/UploadCenterBody', () => ({ default: () => null }));
vi.mock('@/modules/transfer-center/components/CopyTaskList', () => ({ default: () => null }));
vi.mock('@/modules/transfer-center/components/MigrationTaskList', () => ({ default: () => null }));

let view: ReactTestRenderer | undefined;
afterEach(() => { if (view) act(() => view!.unmount()); view = undefined; });

function render(path: string, libraryId: number, visible = true) {
  let navigate!: NavigateFunction;
  let currentPath = '';
  function Navigation() {
    navigate = useNavigate();
    const { pathname, search } = useLocation();
    currentPath = pathname + search;
    return null;
  }
  const element = (isVisible: boolean) => (
    <MemoryRouter initialEntries={[path]}>
      <Navigation />
      <I18nProvider locale="en-US">
        <WorkspaceVisibilityContext.Provider value={isVisible}>
          <UploadsWorkspace currentView="uploads" libraryId={libraryId} onClose={vi.fn()} onOpenLegacyRoute={vi.fn()} onOpenView={vi.fn()} />
        </WorkspaceVisibilityContext.Provider>
      </I18nProvider>
    </MemoryRouter>
  );
  act(() => { view = create(element(visible)); });
  const root = view!.root;
  const choose = (name: string) => {
    const button = root.findAllByType('button').find(item => item.children.join('') === name);
    if (!button) throw new Error(`Missing tab ${name}`);
    act(() => button.props.onClick());
  };
  return {
    root, choose, path: () => currentPath,
    go: (path: string) => act(() => { void navigate(path); }),
    visible: (value: boolean) => act(() => view!.update(element(value))),
  };
}

it('opens the copy from its link, consumes only transfer arguments, and can reopen the same task after showing all', () => {
  const link = '/libraries/7?sort=name&tasks=copy&operationId=job-123&targetLibraryId=9';
  const page = render(link, 7);
  const copy = () => page.root.findByType(CopyTaskList).props;
  expect(copy()).toMatchObject({ libraryId: 7, operationId: 'job-123', targetLibraryId: 9 });
  expect(page.path()).toBe('/libraries/7?sort=name');
  act(() => copy().onShowAll());
  expect(copy().operationId).toBeUndefined();
  page.go(link);
  expect(copy()).toMatchObject({ libraryId: 7, operationId: 'job-123', targetLibraryId: 9 });
  expect(page.path()).toBe('/libraries/7?sort=name');
});

it('mounts the selected task list with the current library when switching from uploads', () => {
  const page = render('/libraries/12', 12);
  expect(page.root.findByType(UploadCenterBody)).toBeDefined();
  expect(page.root.findAllByType(CopyTaskList)).toHaveLength(0);
  page.choose('Copy');
  expect(page.root.findByType(CopyTaskList).props.libraryId).toBe(12);
  expect(page.root.findAllByType(UploadCenterBody)).toHaveLength(0);
  page.choose('Storage migration');
  expect(page.root.findByType(MigrationTaskList).props.libraryId).toBe(12);
  expect(page.root.findAllByType(CopyTaskList)).toHaveLength(0);
  page.visible(false);
  expect(page.root.findAllByType(MigrationTaskList)).toHaveLength(0);
  page.visible(true);
  expect(page.root.findByType(MigrationTaskList).props.libraryId).toBe(12);
});

it('leaves a pending link for the visible workspace and only then mounts its task list', () => {
  const link = '/libraries/5?tasks=migration';
  const page = render(link, 5, false);
  expect(page.path()).toBe(link);
  expect(page.root.findAllByType(MigrationTaskList)).toHaveLength(0);
  page.visible(true);
  expect(page.path()).toBe('/libraries/5');
  expect(page.root.findByType(MigrationTaskList).props.libraryId).toBe(5);
});
