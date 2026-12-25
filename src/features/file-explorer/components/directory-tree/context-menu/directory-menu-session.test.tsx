import type { MouseEvent } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import type { DirectoryContextMenuResult } from '@/service/overlay/types';
import { openDirectoryContextMenu } from './directory-menu-presenter';
import { createDirectoryMenuCommands } from './directory-menu-commands';
import { createDirectoryMenuTargets } from './directory-menu-targets';
import { useDirectoryMenuSession } from './use-directory-menu-session';

vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: 'first' } }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: () => 'en-US' }));
vi.mock('@/features/appearance/node-icon-assets', () => ({ resolveDirectoryMenuIconTheme: () => 'outline' }));
vi.mock('@/service/plugins/plugin-management.api', () => ({ pluginManagementApi: { start: vi.fn(), getSnapshot: () => null } }));
vi.mock('../../../services/file.api', () => ({ fetchNodeDetailById: vi.fn() }));
vi.mock('./directory-menu-presenter', () => ({ openDirectoryContextMenu: vi.fn() }));

const file = { id: 3, key: '2:3', libraryId: 7, parentId: 2, name: 'leaf', label: 'leaf', type: 'file', isLeaf: true };
const folder = { ...file, id: 2, key: '1:2', parentId: 1, name: 'branch', type: 'dir', isLeaf: false, children: [file] };
const event = { preventDefault() {}, stopPropagation() {}, clientX: 30, clientY: 10 } as MouseEvent<HTMLElement>;
let view: ReactTestRenderer;

function mount(selected: number[], subtitles?: Promise<{ visible: boolean; enabled: boolean }>) {
  const log: string[] = [];
  const selectedNodeIdsRef = { current: selected };
  const menus: Array<(result: DirectoryContextMenuResult) => void> = [];
  const download = vi.fn();
  const run = vi.fn();
  vi.mocked(openDirectoryContextMenu).mockImplementation(props => {
    log.push('open:' + (props.node?.id ?? 'root'));
    return {
      result: new Promise(resolve => menus.push(resolve)),
      cancel: async () => { log.push('cancel'); return true; },
    };
  });
  let actions!: ReturnType<typeof createDirectoryMenuTargets>;
  function Fixture({ libraryId }: { libraryId: number }) {
    const session = useDirectoryMenuSession(libraryId, 'scope', 1, key => key);
    actions = createDirectoryMenuTargets(libraryId, session, {
      treeDataRef: { current: [folder] }, selectedNodeIdsRef,
      cancelLocate: () => log.push('stop-locate'),
      commitSelection(ids) { selectedNodeIdsRef.current = ids; log.push('select:' + ids); },
    }, {
      t: key => key, browserModeOpen: false, quickBuiltInTypes: false, appearance: null, treeContainerRef: { current: null },
      getAudioArchiveSubtitleMenuState: () => subtitles,
    }, createDirectoryMenuCommands({}, new Map(), download, run, key => key));
    return null;
  }
  act(() => { view = create(<Fixture libraryId={7} />); });
  return { get actions() { return actions; }, log, run, menus, download, switchLibrary: () => view.update(<Fixture libraryId={8} />) };
}

afterEach(() => {
  act(() => view.unmount());
  vi.clearAllMocks();
});

it('cancels the old menu before replacing selection and ignores its late answer', async () => {
  const { actions, log, menus, run } = mount([2]);
  actions.openMenu(event, folder, true);
  actions.openMenu(event, file, false);
  expect(log).toEqual(['open:2', 'cancel', 'stop-locate', 'select:3', 'open:3']);
  await act(async () => {
    for (const reply of menus) reply({ type: 'action', action: 'omniflow.node.rename' });
  });
  expect(run).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledWith('rename', file, { nodes: [file], roots: [file] });
});

it('keeps explicit selection order for metadata and only downloads the outer root', async () => {
  const { actions, log, menus, run, download } = mount([3, 2]);
  for (const action of ['set-built-in-type:DEF', 'omniflow.node.download']) {
    actions.openMenu(event, folder, true);
    await act(async () => menus.at(-1)!({ type: 'action', action }));
  }
  expect(log).toEqual(['open:2', 'open:2']);
  expect(run).toHaveBeenCalledWith('set-built-in-type:DEF', folder, { nodes: [file, folder], roots: [folder] });
  expect(download).toHaveBeenCalledWith([{ id: 2, name: 'branch', type: 'dir', source: 'directory-tree' }], expect.any(Function));
});

it('discards a pending subtitle read on library switch and a menu result on backend switch', async () => {
  let resolve!: (value: { visible: boolean; enabled: boolean }) => void;
  const f = mount([3], new Promise(done => { resolve = done; }));
  f.actions.openMenu(event, file, false);
  act(f.switchLibrary);
  await act(async () => resolve({ visible: true, enabled: true }));
  expect(f.log).toEqual([]);
  f.actions.openRootContextMenu(event);
  try {
    Object.assign(API_CONFIG, { BASE_URL: 'second' });
    await act(async () => f.menus[0]({ type: 'action', action: 'omniflow.node.new-folder' }));
    expect(f.run).not.toHaveBeenCalled();
  } finally {
    Object.assign(API_CONFIG, { BASE_URL: 'first' });
  }
});

it('keeps a tab menu single-target and refuses tree-only and stale tab actions', async () => {
  const { actions, menus, run, download } = mount([2, 3]);
  const onTabAction = vi.fn();
  let current = true;
  for (const action of ['omniflow.node.delete', 'omniflow.node.download', 'close-tab', 'refresh-tab']) {
    actions.openTabContextMenu({
      x: 1, y: 1, tabMenu: { hasTarget: true, hasOtherTabs: false, canRefresh: true },
      tab: { id: 'tab', libraryId: 7, nodeId: 3, loading: false, fileName: 'leaf', fileType: null, fileUrl: '', contentRevision: null },
      onTabAction, isCurrent: () => current,
    });
    if (action === 'refresh-tab') current = false;
    await act(async () => menus.at(-1)!({ type: 'action', action }));
  }
  expect(run).not.toHaveBeenCalled();
  expect(onTabAction.mock.calls).toEqual([['close-tab']]);
  expect(download).toHaveBeenCalledWith([{ id: 3, name: 'leaf', type: 'file', source: 'view' }], expect.any(Function));
});
