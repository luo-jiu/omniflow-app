import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { WorkspacePageMenu } from './WorkspacePageMenu';

const openMenu = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu }), ViewerContextMenu: () => null,
}));

it('offers page actions only on the visible pane background, leaving item and selection menus alone', () => {
  const refresh = vi.fn();
  const pick = vi.fn();
  const pane = (active: boolean) => <WorkspacePageMenu active={active} id="recent" libraryId={2}
    onRefresh={refresh} onOpenLocal={pick}><span /></WorkspacePageMenu>;
  let view!: ReactTestRenderer;
  act(() => { view = create(pane(true)); });
  const click = (overrides = {}) => view.root.findByType('div').props.onContextMenu({
    target: { closest: () => null, ownerDocument: { getSelection: () => null } },
    currentTarget: { contains: () => true },
    ...overrides,
  });
  click({ defaultPrevented: true });
  click({ currentTarget: { contains: () => false } });
  click({ target: { closest: (selector: string) => selector.includes('[data-result-key]') } });
  click({ target: { closest: () => null, ownerDocument: {
    getSelection: () => ({ isCollapsed: false, containsNode: () => true }),
  } } });
  expect(openMenu).not.toHaveBeenCalled();
  click();
  const [openLocal, reload] = openMenu.mock.calls[0][1];
  expect(openLocal).toMatchObject({ key: 'open-local-files', onClick: pick });
  expect(reload).toMatchObject({ key: 'refresh-tab', onClick: refresh });
  act(() => view.update(pane(false)));
  click();
  expect(openMenu).toHaveBeenCalledTimes(1);
  act(() => view.unmount());
});
