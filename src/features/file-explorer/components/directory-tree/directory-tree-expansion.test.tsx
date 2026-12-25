import React, { createRef, useState } from 'react';
import { Input } from '@douyinfe/semi-ui';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { subscribeLibraryNodesMutated } from '../../services/node-mutation-events';
import { TREE_LOCATE_NODE_EVENT } from '@/features/file-explorer/services/tree-locate';
import type { NativeDirectoryMenuRequest, NativeDirectoryMenuResult } from '@/shared/directory-menu';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { DirectoryTreeToolbar } from './DirectoryTreeToolbar';
import DirectoryTree, { type DirectoryTreeHandle } from './index';
import DirectoryContextMenu from './context-menu/DirectoryContextMenu';

const {
  batchSetArchiveChildrenBuiltInType, copyLibraryNode, fetchNodeDetailById, getAllDescendantsByNodeId, getFileLink, getCurrentAppLanguage,
  createNode, renameNode, toastError, toastInfo, toastSuccess, toastWarning, updateNodeConfig,
} = vi.hoisted(() => ({
  batchSetArchiveChildrenBuiltInType: vi.fn(),
  copyLibraryNode: vi.fn(),
  getAllDescendantsByNodeId: vi.fn(),
  getFileLink: vi.fn(),
  fetchNodeDetailById: vi.fn(),
  getCurrentAppLanguage: vi.fn<() => AppLocale>(),
  createNode: vi.fn(),
  renameNode: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
  updateNodeConfig: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const cssLoader = require.extensions['.css'];
  // Use Semi's actual tree and lazy-load state in the renderer test.
  require.extensions['.css'] = () => {};
  try {
    const semi = require('@douyinfe/semi-ui') as typeof import('@douyinfe/semi-ui');
    return {
      ...semi,
      Toast: { ...semi.Toast, error: toastError, info: toastInfo, success: toastSuccess, warning: toastWarning },
      Tree: (props: React.ComponentProps<typeof semi.Tree>) => <semi.Tree {...props} motion={false} />,
    };
  } finally {
    if (cssLoader) require.extensions['.css'] = cssLoader;
    else delete require.extensions['.css'];
  }
});
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 31 } }) }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), tabs: [] }) }));
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({ globalAudioPlayer: {} }));
vi.mock('@/features/user/preferences/app-language', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/features/user/preferences/app-language')>(),
  getCurrentAppLanguage,
}));
vi.mock('../../services/file.api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../services/file.api')>(),
  batchSetArchiveChildrenBuiltInType,
  copyLibraryNode,
  createNode,
  renameNode,
  getAllDescendantsByNodeId,
  getFileLink,
  fetchNodeDetailById,
  updateNodeConfig,
}));
vi.mock('@/utils/runtimeLogger', () => ({
  runtimeLogger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/features/file-explorer/components/migration-dialog', () => ({ default: () => null }));

const libraryId = 3;
const rootNodeId = 100;
const child = { id: 11, key: '9:11', parentId: 9, name: 'Page 1', type: 'file', ext: 'txt', isLeaf: true };
const folder = {
  id: 9, key: '100:9', parentId: rootNodeId, type: 'dir', name: 'Folder', isLeaf: false,
  builtInType: 'DEF', archiveMode: 0, children: [] as Array<typeof child>, loaded: false,
};
const mockRead = vi.fn<() => Promise<Array<typeof child>>>();
const openViewer = vi.fn();
const selectionChanged = vi.fn();
let resetChildren: () => void;
let view: ReactTestRenderer | undefined;

function TreeFixture({ comic = false, treeRef, renderToolbar, onCreateFileLabel, onRefreshNode, onPickFileDestination }: {
  comic?: boolean;
  treeRef?: React.Ref<DirectoryTreeHandle>;
  renderToolbar?: React.ComponentProps<typeof DirectoryTree>['renderToolbar'];
  onCreateFileLabel?: () => void;
  onRefreshNode?: React.ComponentProps<typeof DirectoryTree>['onRefreshNode'];
  onPickFileDestination?: React.ComponentProps<typeof DirectoryTree>['onPickFileDestination'];
}) {
  const initial = comic
    ? { ...folder, name: 'Comic', builtInType: 'COMIC', children: [child], loaded: true }
    : folder;
  const [node, setNode] = useState(initial);
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  resetChildren = () => setNode(initial);

  return (
    <DirectoryTree
      treeRef={treeRef}
      renderToolbar={renderToolbar}
      onCreateFileLabel={onCreateFileLabel}
      onRefreshNode={onRefreshNode}
      onConfigSuccess={(_key, config) => setNode(current => ({ ...current, ...config }))}
      onPickFileDestination={onPickFileDestination}
      libraryTitle="联测资料库"
      treeData={[node]}
      expandedKeys={expandedKeys}
      onExpand={keys => setExpandedKeys(node.loaded ? keys : keys.filter(key => key !== node.key))}
      onDoubleClick={openViewer}
      onSelectionChange={selectionChanged}
      loadData={async () => {
        if (node.loaded) return;
        const children = await mockRead();
        setNode({ ...node, children, loaded: true });
        setExpandedKeys([node.key]);
      }}
      ensureTreeChildForLocate={async () => {}}
      expandTreePathForLocate={setExpandedKeys}
      sidePanelReady={false}
      libraryId={libraryId}
      rootNodeId={rootNodeId}
    />
  );
}

function arrows(label = '展开或折叠目录') {
  return view!.root.findAllByProps({ 'aria-label': label });
}

async function clickArrow(label?: string) {
  await act(async () => arrows(label)[0].props.onClick({
    stopPropagation() {},
    nativeEvent: { stopImmediatePropagation() {} },
  }));
}

function visibleChildCount() {
  return view!.root.findAllByProps({ 'data-key': child.key }).length;
}

function selectRow(key?: string, metaKey = false) {
  act(() => view!.root.findByProps({ className: 'tree-container' }).props.onClick({
    metaKey,
    target: { closest: (selector: string) => key && selector === '.semi-tree-option' ? { dataset: { key } } : null },
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentAppLanguage.mockReturnValue('zh-CN');
  updateNodeConfig.mockResolvedValue(undefined);
  const requestAnimationFrame = vi.fn(() => 1);
  vi.stubGlobal('requestAnimationFrame', requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('document', { querySelectorAll: () => [] });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    requestAnimationFrame, setTimeout, clearTimeout,
    electronAPI: { fileTransferGetDownloadUrlEnvironment: async () => null },
  }));
  mockRead.mockReset();
  mockRead.mockResolvedValue([child]);
});

afterEach(() => {
  act(() => view?.unmount());
  view = undefined;
  vi.unstubAllGlobals();
});

it('reloads a collapsed folder from its arrow after refresh discards its children', async () => {
  await act(async () => { view = create(<TreeFixture />); });
  selectRow(folder.key);
  expect(selectionChanged).toHaveBeenLastCalledWith(expect.objectContaining({ selectedNodeIds: [folder.id] }));
  await clickArrow();
  expect(visibleChildCount()).toBe(1);
  await clickArrow();
  expect(visibleChildCount()).toBe(0);
  act(() => resetChildren());

  await clickArrow();
  expect(visibleChildCount()).toBe(1);
  expect(mockRead).toHaveBeenCalledTimes(2);
  expect(openViewer).not.toHaveBeenCalled();
  expect(selectionChanged).toHaveBeenLastCalledWith(expect.objectContaining({ selectedNodeIds: [folder.id] }));
});

it('localizes folder read failures, logs the original exception and permits a retry after switching languages', async () => {
  const diagnostic = new Error('transient read failure');
  mockRead.mockRejectedValueOnce(diagnostic).mockRejectedValueOnce(diagnostic);
  const render = (locale: AppLocale) => <I18nProvider locale={locale}><TreeFixture /></I18nProvider>;
  await act(async () => { view = create(render('zh-CN')); });

  await clickArrow();
  expect(visibleChildCount()).toBe(0);
  expect(arrows()).toHaveLength(1);
  expect(toastError).toHaveBeenLastCalledWith('展开目录失败，请重试');

  getCurrentAppLanguage.mockReturnValue('en-US');
  act(() => view!.update(render('en-US')));
  await clickArrow('Expand or collapse folder');
  expect(visibleChildCount()).toBe(0);
  expect(toastError).toHaveBeenLastCalledWith("Couldn't expand the folder. Try again.");
  expect(runtimeLogger.warn).toHaveBeenCalledTimes(2);
  expect(runtimeLogger.warn).toHaveBeenLastCalledWith('展开目录失败:', diagnostic);
  expect(arrows('Expand or collapse folder')).toHaveLength(1);

  await clickArrow('Expand or collapse folder');
  expect(visibleChildCount()).toBe(1);
  await clickArrow('Expand or collapse folder');
  expect(visibleChildCount()).toBe(0);
  expect(mockRead).toHaveBeenCalledTimes(3);
});

it('downloads just the selected song and video through a single native destination dialog', async () => {
  const open = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>()
    .mockResolvedValue({ type: 'action', key: 'download' });
  window.electronDirectoryMenu = { open, cancel: vi.fn() };
  const pickDownloadDirectory = vi.fn().mockResolvedValue({ canceled: false, directoryPath: '/downloads' });
  const downloadUrlToPath = vi.fn();
  Object.assign(window.electronAPI!, { pickDownloadDirectory, downloadUrlToPath });
  const song = { ...child, name: 'Song', ext: 'flac' };
  const video = { ...child, id: 12, key: '9:12', name: 'Episode', ext: 'mp4' };
  mockRead.mockResolvedValue([song, video, { ...child, id: 13, key: '9:13' }]);
  getFileLink.mockImplementation(async (id: number) => 'https://example.invalid/' + id);
  await act(async () => { view = create(<TreeFixture />); });
  await clickArrow();
  selectRow(song.key);
  selectRow(video.key, true);
  await act(async () => view!.root.findByProps({ 'data-node-key': video.key }).props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  expect(open.mock.calls[0][0].items).toContainEqual(expect.objectContaining({ key: 'download', label: '下载' }));
  expect(pickDownloadDirectory).toHaveBeenCalledOnce();
  expect(getFileLink.mock.calls).toEqual([[11, libraryId], [12, libraryId]]);
  expect(downloadUrlToPath.mock.calls.map(call => call.slice(0, 3))).toEqual([
    ['https://example.invalid/11', '/downloads', 'Song.flac'],
    ['https://example.invalid/12', '/downloads', 'Episode.mp4'],
  ]);
  expect(toastSuccess).toHaveBeenCalledWith('已下载 2 项');
});

it('downloads an unopened archive and its nested collection directly from the native tree menu', async () => {
  const open = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>()
    .mockResolvedValue({ type: 'action', key: 'download' });
  window.electronDirectoryMenu = { open, cancel: vi.fn() };
  const pickDownloadDirectory = vi.fn().mockResolvedValue({ canceled: false, directoryPath: '/downloads' });
  const ensureDirectory = vi.fn();
  const downloadUrlToPath = vi.fn();
  Object.assign(window.electronAPI!, { pickDownloadDirectory, ensureDirectory, downloadUrlToPath });
  const archive = { ...folder, libraryId, name: '漫画归档', builtInType: 'COMIC', archiveMode: 1 };
  getAllDescendantsByNodeId.mockResolvedValueOnce([
    archive,
    { libraryId, id: 21, parentId: archive.id, name: '合集', type: 'dir', builtInType: 'COMIC', archiveMode: 1 },
    { libraryId, id: 22, parentId: 21, name: '第一册', type: 'dir', builtInType: 'COMIC', archiveMode: 0 },
    { libraryId, id: 23, parentId: 22, name: '001', type: 'file', ext: 'png' },
  ]);
  getFileLink.mockResolvedValueOnce('https://example.invalid/23');
  await act(async () => {
    view = create(<DirectoryTree libraryId={libraryId} rootNodeId={rootNodeId} treeData={[archive]} expandedKeys={[]}
      onExpand={vi.fn()} onDoubleClick={openViewer} ensureTreeChildForLocate={vi.fn()} expandTreePathForLocate={vi.fn()} />);
  });
  await act(async () => view!.root.findByProps({ 'data-node-key': archive.key }).props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  expect(open.mock.calls[0][0].items).toContainEqual(expect.objectContaining({ key: 'download', label: '下载' }));
  expect(pickDownloadDirectory).toHaveBeenCalledOnce();
  expect(getAllDescendantsByNodeId.mock.calls).toEqual([[archive.id, libraryId]]);
  expect(ensureDirectory.mock.calls).toEqual([
    ['/downloads', '漫画归档'],
    ['/downloads', '漫画归档/合集'],
    ['/downloads', '漫画归档/合集/第一册'],
  ]);
  expect(getFileLink.mock.calls).toEqual([[23, libraryId]]);
  expect(downloadUrlToPath.mock.calls.map(call => call.slice(0, 3))).toEqual([
    ['https://example.invalid/23', '/downloads', '漫画归档/合集/第一册/001.png'],
  ]);
  expect(toastSuccess).toHaveBeenCalledWith('下载完成：漫画归档');
  expect(openViewer).not.toHaveBeenCalled();
});

it('applies a common type to every explicit target from the original menu, even after the selection changes', async () => {
  let choose!: (result: NativeDirectoryMenuResult) => void;
  const open = vi.fn(() => new Promise<NativeDirectoryMenuResult>(resolve => { choose = resolve; }));
  window.electronDirectoryMenu = { open, cancel: vi.fn() };
  await act(async () => { view = create(<TreeFixture />); });
  await clickArrow();
  selectRow(folder.key);
  selectRow(child.key, true);
  await act(async () => view!.root.findByProps({ 'data-node-key': child.key }).props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  selectRow(child.key);
  await act(async () => choose({ type: 'action', key: 'built-in-type-comic' }));
  expect(updateNodeConfig.mock.calls.map(([payload]) => payload)).toEqual([
    { libraryId, id: folder.id, builtInType: 'COMIC' }, { libraryId, id: child.id, builtInType: 'COMIC' },
  ]);
});

it('collapses the original archive children in order, resolving their latest branches in a single scan', async () => {
  const first = { ...folder, id: 21, key: '9:21', parentId: 9, loaded: true };
  const second = { ...first, id: 22, key: '9:22' };
  const nested = { ...first, id: 23, key: '21:23', parentId: 21 };
  const archive = { ...folder, builtInType: 'COMIC', archiveMode: 1, loaded: true };
  const expandedKeys = [archive.key, first.key, second.key, nested.key];
  const events: unknown[] = [];
  let finish!: () => void;
  let measuring = false;
  let reads = 0;
  const prefix = { ...folder, id: 20, get key() { if (measuring) reads++; return '100:20'; } };
  batchSetArchiveChildrenBuiltInType.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ dirChildren: 2, updatedCount: 1 });
  }));
  window.electronDirectoryMenu = {
    open: vi.fn().mockResolvedValue({ type: 'action', key: 'batch-set-built-in-type' }), cancel: vi.fn(),
  };
  const render = (updated: boolean) => <DirectoryTree
    treeData={[prefix, { ...archive, children: updated ? [{ ...first, children: [nested] }] : [first, child, second] }]}
    expandedKeys={expandedKeys} libraryId={libraryId} rootNodeId={rootNodeId}
    onExpand={keys => events.push(keys)} onDoubleClick={openViewer}
    ensureTreeChildForLocate={vi.fn()} expandTreePathForLocate={vi.fn()} sidePanelReady={false}
    onMoveSuccess={({ affectedParentIds }) => { measuring = false; events.push(affectedParentIds); }}
  />;
  const stop = subscribeLibraryNodesMutated(event => { events.push(event.childrenChange); });
  try {
    await act(async () => { view = create(render(false)); });
    await act(async () => view!.root.findByProps({ 'data-node-key': archive.key }).props.onContextMenu({
      clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
    }));
    expect(batchSetArchiveChildrenBuiltInType.mock.calls).toEqual([[archive.id, libraryId]]);
    await act(async () => view!.update(render(true)));
    expect(events).toEqual([]);
    measuring = true;
    await act(async () => finish());
    expect(events).toEqual([
      { kind: 'children-configured', parentId: archive.id },
      [archive.key, second.key], [archive.key], [archive.id],
    ]);
    expect(reads).toBeLessThanOrEqual(1);
    expect(updateNodeConfig).not.toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalledTimes(1);
  } finally {
    stop();
  }
});

it.each([false, true])('keeps explicit type writes sequential and skips unchanged nodes, library switched: %s', async switched => {
  const skipped = { ...folder, builtInType: 'COMIC' };
  const first = { ...folder, id: 21, key: '100:21' };
  const second = { ...folder, id: 22, key: '100:22' };
  const nodes = [skipped, first, second];
  const events: string[] = [];
  let finish!: () => void;
  updateNodeConfig.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  if (!switched) updateNodeConfig.mockImplementationOnce(async () => {
    events.push('second');
    throw new Error('second write failed');
  });
  window.electronDirectoryMenu = {
    open: vi.fn().mockResolvedValue({ type: 'action', key: 'built-in-type-comic' }), cancel: vi.fn(),
  };
  const render = (id: number) => <DirectoryTree
    treeData={nodes} expandedKeys={[first.key, second.key]} libraryId={id} rootNodeId={rootNodeId}
    onConfigSuccess={key => events.push(key)} onExpand={keys => events.push(keys.join(','))}
    onDoubleClick={openViewer} ensureTreeChildForLocate={vi.fn()} expandTreePathForLocate={vi.fn()} sidePanelReady={false}
  />;
  await act(async () => { view = create(render(libraryId)); });
  nodes.forEach(node => selectRow(node.key, true));
  await act(async () => view!.root.findByProps({ 'data-node-key': first.key }).props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  expect(updateNodeConfig.mock.calls).toEqual([[{ libraryId, id: first.id, builtInType: 'COMIC' }]]);
  if (switched) await act(async () => view!.update(render(libraryId + 1)));
  await act(async () => finish());
  expect(events).toEqual(switched ? [] : [first.key, second.key, 'second']);
  expect(updateNodeConfig.mock.calls.map(([payload]) => payload.id)).toEqual(switched ? [first.id] : [first.id, second.id]);
  expect(toastWarning.mock.calls).toEqual(switched ? [] : [['2 项已设为所选类型，1 项失败']]);
  expect(toastSuccess).not.toHaveBeenCalled();
});

it('turns archive mode on in English and off after reopening its native menu in Chinese', async () => {
  const open = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>();
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  const render = (locale: AppLocale) => <I18nProvider locale={locale}><TreeFixture comic /></I18nProvider>;
  const openMenu = () => act(async () => view!.root.findByProps({ 'data-node-key': folder.key }).props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  getCurrentAppLanguage.mockReturnValue('en-US');
  await act(async () => { view = create(render('en-US')); });
  open.mockResolvedValueOnce({ type: 'action', key: 'archive-mode-on' });
  await openMenu();
  expect(open.mock.lastCall?.[0].items).toContainEqual(expect.objectContaining({
    key: 'archive-mode', label: 'Archive mode', children: expect.arrayContaining([
      expect.objectContaining({ key: 'archive-mode-on', label: 'On' }),
    ]),
  }));
  expect(updateNodeConfig).toHaveBeenLastCalledWith({ libraryId, id: folder.id, builtInType: 'COMIC', archiveMode: 1 });
  expect(toastSuccess).toHaveBeenLastCalledWith('Archive mode turned on');

  getCurrentAppLanguage.mockReturnValue('zh-CN');
  act(() => view!.update(render('zh-CN')));
  open.mockResolvedValueOnce({ type: 'action', key: 'archive-mode-off' });
  await openMenu();
  expect(open.mock.lastCall?.[0].items).toContainEqual(expect.objectContaining({
    key: 'archive-mode', label: '归档模式', children: expect.arrayContaining([
      expect.objectContaining({ key: 'archive-mode-off', label: '关闭' }),
      expect.objectContaining({ key: 'archive-mode-on', label: '开启', checked: true }),
    ]),
  }));
  expect(updateNodeConfig).toHaveBeenLastCalledWith({ libraryId, id: folder.id, builtInType: 'COMIC', archiveMode: 0 });
  expect(toastSuccess).toHaveBeenLastCalledWith('已关闭归档模式');
});

it('executes the fallback archive toggle by the same action ID after changing languages', () => {
  const onAction = vi.fn();
  const onClose = vi.fn();
  const render = (locale: AppLocale, archiveMode: 0 | 1) => <I18nProvider locale={locale}>
    <DirectoryContextMenu quickBuiltInTypes isFolder onAction={onAction} onClose={onClose}
      node={{ ...folder, label: '原始目录', builtInType: 'COMIC', archiveMode }} />
  </I18nProvider>;
  const select = (label: string) => act(() => view!.root.findAllByProps({ role: 'menuitem' })
    .find(item => item.findByProps({ className: 'menu-item-label' }).props.children === label)!
    .props.onClick({ stopPropagation() {} }));
  act(() => { view = create(render('en-US', 0)); });
  expect(view!.root.findAll(node => node.type === 'div' && node.props.role === 'menu')[0].props['aria-label']).toBe('Context menu');
  select('Turn on archive mode…');
  expect(onAction).toHaveBeenLastCalledWith('archive-mode-on', expect.objectContaining({ label: '原始目录', archiveMode: 0 }));

  act(() => view!.update(render('zh-CN', 1)));
  expect(view!.root.findAll(node => node.type === 'div' && node.props.role === 'menu')[0].props['aria-label']).toBe('上下文菜单');
  select('关闭归档');
  expect(onAction).toHaveBeenLastCalledWith('archive-mode-off', expect.objectContaining({ label: '原始目录', archiveMode: 1 }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it('uses the deepest expanded branch for indentation even when folded descendants retain their keys', async () => {
  const deepChild = { ...folder, id: 12, parentId: 10, key: '10:12', loaded: true, children: [{ ...child, parentId: 12, key: '12:11' }] };
  const deepRoot = { ...folder, id: 10, key: '100:10', loaded: true, children: [deepChild] };
  const shallowRoot = { ...folder, loaded: true, children: [{ ...child, key: '9:13', id: 13 }] };
  const treeData = [shallowRoot, deepRoot];
  const render = (expandedKeys: string[]) => <DirectoryTree
    treeData={treeData} expandedKeys={expandedKeys} libraryId={libraryId} rootNodeId={rootNodeId}
    onExpand={vi.fn()} onDoubleClick={openViewer} ensureTreeChildForLocate={vi.fn()} expandTreePathForLocate={vi.fn()}
    sidePanelReady={false}
  />;
  const visibleDepth = () => view!.root.findByProps({ className: 'custom-tree-wrapper' }).props.style['--tree-visible-depth'];

  await act(async () => { view = create(render([shallowRoot.key, deepRoot.key, deepChild.key])); });
  expect(visibleDepth()).toBe(2);
  act(() => view!.update(render([shallowRoot.key, deepChild.key])));
  expect(visibleDepth()).toBe(1);
  act(() => view!.update(render([deepChild.key])));
  expect(visibleDepth()).toBe(0);
});

it('hides the original tree and the arrow again after collapsing a built-in folder opened by locate', async () => {
  fetchNodeDetailById
    .mockResolvedValueOnce({ ...child, libraryId })
    .mockResolvedValueOnce({ ...folder, libraryId });
  await act(async () => { view = create(<TreeFixture comic />); });
  expect(arrows()).toHaveLength(0);

  await act(async () => {
    window.dispatchEvent(new CustomEvent(TREE_LOCATE_NODE_EVENT, { detail: { libraryId, nodeId: child.id } }));
  });
  expect(visibleChildCount()).toBe(1);
  expect(arrows()).toHaveLength(1);

  await clickArrow();
  expect(visibleChildCount()).toBe(0);
  expect(arrows()).toHaveLength(0);
  expect(mockRead).not.toHaveBeenCalled();
});

it('opens a hidden original directory only when explicitly selected and releases it on collapse all', async () => {
  const treeRef = createRef<DirectoryTreeHandle>();
  await act(async () => { view = create(<TreeFixture comic treeRef={treeRef} />); });
  expect(treeRef.current?.expandSelectedRawDirectory()).toBeUndefined();

  selectRow(folder.key);
  await act(async () => treeRef.current?.expandSelectedRawDirectory());
  expect(treeRef.current?.isRawDirectoryOpen(folder.key)).toBe(true);
  expect(visibleChildCount()).toBe(1);
  expect(arrows()).toHaveLength(1);
  expect(openViewer).not.toHaveBeenCalled();

  act(() => { treeRef.current?.prepareCollapse([folder.key]); });
  expect(treeRef.current?.isRawDirectoryOpen(folder.key)).toBe(false);
  expect(visibleChildCount()).toBe(0);
  expect(arrows()).toHaveLength(0);
});

it('distinguishes a selected directory from file-only or empty selection for expansion', async () => {
  const renderToolbar = vi.fn(() => null);
  await act(async () => { view = create(<TreeFixture renderToolbar={renderToolbar} />); });
  expect(renderToolbar).toHaveBeenLastCalledWith(undefined, true, expect.any(Function));

  selectRow(folder.key);
  expect(renderToolbar).toHaveBeenLastCalledWith([folder.key], true, expect.any(Function));
  await clickArrow();
  selectRow(child.key);
  expect(renderToolbar).toHaveBeenLastCalledWith([], true, expect.any(Function));

  const sectionToggle = (name: string) => view!.root.find(node => node.type === 'button' && node.props['aria-label'] === name);
  act(() => sectionToggle('折叠联测资料库').props.onClick());
  expect(renderToolbar).toHaveBeenLastCalledWith([], false, expect.any(Function));
  act(() => sectionToggle('展开联测资料库').props.onClick());
  expect(renderToolbar).toHaveBeenLastCalledWith([], true, expect.any(Function));
  expect(visibleChildCount()).toBe(1);

  await clickArrow();
  expect(renderToolbar).toHaveBeenLastCalledWith([], true, expect.any(Function));

  selectRow();
  expect(renderToolbar).toHaveBeenLastCalledWith(undefined, true, expect.any(Function));
});

it('opens the same root menu from the toolbar and blank space at the event coordinates', async () => {
  const open = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>()
    .mockResolvedValue({ type: 'cancel' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  const onCreateFileLabel = vi.fn();
  const onRefreshNode = vi.fn();
  const noop = () => {};
  await act(async () => {
    view = create(<TreeFixture onRefreshNode={onRefreshNode} onCreateFileLabel={onCreateFileLabel}
      renderToolbar={(_selection, _expanded, openRootMenu) => <DirectoryTreeToolbar
        groupRef={null}
        onOpenCreateMenu={openRootMenu}
        onSearch={noop}
        onExpand={noop}
        onCollapse={noop}
        expanding={false}
        expandDisabled={false}
        collapseAll={true}
        collapseDisabled={false}
      />} />);
  });

  const plus = view!.root.find(node => node.type === 'button' && node.props['aria-label'] === '新建菜单');
  const tree = view!.root.findByProps({ className: 'tree-container' });
  const event = {
    clientX: 127, clientY: 18, target: { closest: () => null },
    preventDefault: vi.fn(), stopPropagation: vi.fn(),
  };
  await act(async () => plus.props.onClick(event));
  await act(async () => plus.props.onContextMenu(event));
  await act(async () => tree.props.onContextMenu(event));

  const menu = open.mock.calls[0][0];
  expect(open).toHaveBeenCalledTimes(3);
  expect(menu).toMatchObject({ x: 127, y: 18 });
  expect(menu.items.map(item => item.key)).toEqual([
    'new-file', 'new-folder', 'new-label', 'root-divider-create-upload', 'upload-file', 'upload-folder', 'root-divider-refresh', 'sort', 'refresh',
  ]);
  expect(open.mock.calls[1][0]).toEqual({ ...menu, requestId: expect.any(String) });
  expect(open.mock.calls[2][0]).toEqual({ ...menu, requestId: expect.any(String) });
  expect(event.preventDefault).toHaveBeenCalledTimes(3);
  expect(event.stopPropagation).toHaveBeenCalledTimes(3);
  expect(onCreateFileLabel).not.toHaveBeenCalled();

  open.mockResolvedValueOnce({ type: 'action', key: 'new-label' });
  await act(async () => plus.props.onClick({
    ...event, clientX: 0, clientY: 0,
    currentTarget: { tagName: 'BUTTON', getBoundingClientRect: () => ({ left: 120, bottom: 32 }) },
  }));
  expect(open.mock.lastCall?.[0]).toMatchObject({ x: 120, y: 32 });
  expect(onCreateFileLabel).toHaveBeenCalledOnce();

  open.mockResolvedValueOnce({ type: 'action', key: 'refresh' });
  await act(async () => tree.props.onContextMenu(event));
  expect(onRefreshNode).toHaveBeenCalledWith(expect.objectContaining({ id: rootNodeId, key: 'root' }));
});

it.each([libraryId, 4])('copies a collapsed folder recursively into repository %i and refreshes its destination', async targetLibraryId => {
  const open = vi.fn().mockResolvedValue({ type: 'action', key: 'copy-to' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  const pick = vi.fn().mockResolvedValue({ id: rootNodeId, libraryId: targetLibraryId, pathLabel: '/' });
  const mutation = vi.fn();
  const unsubscribe = subscribeLibraryNodesMutated(mutation);
  copyLibraryNode.mockResolvedValueOnce({ node: { id: 55 } });
  await act(async () => { view = create(<TreeFixture onPickFileDestination={pick} />); });
  const row = view!.root.findByProps({ 'data-node-key': folder.key });
  await act(async () => row.props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  expect(pick).toHaveBeenCalledWith({
    operation: 'copy', sourceFolderId: folder.id, currentParentId: rootNodeId, sourceName: folder.name,
  });
  expect(copyLibraryNode).toHaveBeenCalledWith({
    libraryId, nodeId: folder.id, parentId: rootNodeId, conflictPolicy: 'auto_rename', recursive: true,
    ...(targetLibraryId !== libraryId && { targetLibraryId }),
  }, expect.any(Function));
  act(() => copyLibraryNode.mock.lastCall?.[1]());
  const toast = toastInfo.mock.lastCall?.[0];
  expect(toast.content.props.children[1].props.href).toBe(`#/libraries/${libraryId}?tasks=copy`);
  unsubscribe();
  expect(mutation.mock.calls).toEqual([[expect.objectContaining({ libraryId: targetLibraryId, affectedParentIds: [rootNodeId] })]]);
  expect(mockRead).not.toHaveBeenCalled();
});

it('copies a nested file path with or without the repository namespace', async () => {
  const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
  vi.stubGlobal('navigator', { clipboard });
  const open = vi.fn()
    .mockResolvedValueOnce({ type: 'action', key: 'copy-path' })
    .mockResolvedValueOnce({ type: 'action', key: 'copy-library-path' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  await act(async () => { view = create(<TreeFixture />); });
  await clickArrow();
  const row = view!.root.findByProps({ 'data-node-key': child.key });
  const event = { clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {} };
  await act(async () => row.props.onContextMenu(event));
  await act(async () => row.props.onContextMenu(event));
  expect(clipboard.writeText.mock.calls).toEqual([
    ['/Folder/Page 1.txt'],
    ['联测资料库:///Folder/Page 1.txt'],
  ]);
});

it('discards a destination confirmed after the source tree unmounts', async () => {
  const open = vi.fn().mockResolvedValue({ type: 'action', key: 'copy-to' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  let confirm!: (destination: { id: number; libraryId: number; pathLabel: string }) => void;
  const pick = vi.fn(() => new Promise<{ id: number; libraryId: number; pathLabel: string }>(resolve => { confirm = resolve; }));
  await act(async () => { view = create(<TreeFixture onPickFileDestination={pick} />); });
  await clickArrow();
  const row = view!.root.findByProps({ 'data-node-key': child.key });
  await act(async () => row.props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  expect(pick).toHaveBeenCalledWith({ operation: 'copy', currentParentId: folder.id, sourceName: 'Page 1.txt' });
  act(() => { view!.unmount(); view = undefined; });
  await act(async () => confirm({ id: rootNodeId, libraryId, pathLabel: '/' }));
  expect(copyLibraryNode).not.toHaveBeenCalled();
});

const createNodeMock = ({ type }: React.ReactElement) => type === 'input' ? { focus: vi.fn() } : null;

it('keeps the file row and draft through a failed rename, then commits the edited suffix on blur', async () => {
  const treeRef = createRef<DirectoryTreeHandle>();
  const onRenameSuccess = vi.fn();
  const file = { ...child, key: '100:11', parentId: rootNodeId, label: 'Page 1.txt', data: { rawName: 'Page 1', rawExt: '.txt' } };
  window.electronDirectoryMenu = { open: vi.fn().mockResolvedValue({ type: 'action', key: 'rename' }), cancel: vi.fn() };
  await act(async () => {
    view = create(<DirectoryTree treeRef={treeRef} libraryId={libraryId} rootNodeId={rootNodeId} treeData={[file]}
      expandedKeys={[]} viewedNodeId={file.id} onExpand={vi.fn()} onDoubleClick={openViewer}
      ensureTreeChildForLocate={vi.fn()} expandTreePathForLocate={vi.fn()} onRenameSuccess={onRenameSuccess} />, { createNodeMock });
  });
  const row = view!.root.findByProps({ 'data-node-key': file.key });
  expect(row.props['data-viewed-node']).toBe(true);
  expect(row.findByProps({ className: 'tree-node-suffix' }).children).toEqual(['.', 'txt']);
  await act(async () => row.props.onContextMenu({ clientX: 5, clientY: 7, preventDefault() {}, stopPropagation() {} }));
  expect(treeRef.current?.isEditingNode()).toBe(true);
  expect(row.props['data-tree-selection']).toBe('single');
  const input = row.findByType(Input);
  expect(input.props.value).toBe('Page 1.txt');
  const target = { value: input.props.value, setSelectionRange: vi.fn(), blur: vi.fn() };
  input.props.onFocus({ target });
  expect(target.setSelectionRange).toHaveBeenCalledWith(0, 6);
  input.props.onKeyDown({ key: 'Enter', nativeEvent: { isComposing: true }, target });
  expect(target.blur).not.toHaveBeenCalled();
  act(() => input.props.onChange('Page 2.md'));
  input.props.onKeyDown({ key: 'Enter', nativeEvent: {}, target });
  expect(target.blur).toHaveBeenCalledOnce();
  expect(renameNode).not.toHaveBeenCalled();
  renameNode.mockRejectedValueOnce(new Error('conflict'));
  await act(async () => input.props.onBlur());
  expect(toastError).toHaveBeenCalledOnce();
  expect(onRenameSuccess).not.toHaveBeenCalled();
  expect(input.props.value).toBe('Page 2.md');
  act(() => input.props.onChange('Final.md'));
  await act(async () => input.props.onBlur());
  expect(renameNode).toHaveBeenLastCalledWith({ id: file.id, libraryId, name: 'Final', ext: 'md' });
  expect(onRenameSuccess.mock.calls).toEqual([[file.key, { name: 'Final', ext: 'md' }]]);
  expect(treeRef.current?.isEditingNode()).toBe(false);
  expect(row.props['data-viewed-node']).toBe(true);
});

it('reports pending creation and lets Escape keep the new directory without renaming it', async () => {
  const treeRef = createRef<DirectoryTreeHandle>();
  const created = { ...folder, name: 'Folder (1)', label: 'Folder (1)' };
  let complete!: () => void;
  createNode.mockReturnValueOnce(new Promise(resolve => { complete = () => resolve(created); }));
  window.electronDirectoryMenu = { open: vi.fn().mockResolvedValue({ type: 'action', key: 'new-folder' }), cancel: vi.fn() };
  function Fixture() {
    const [nodes, setNodes] = useState<typeof created[]>([]);
    return <DirectoryTree treeRef={treeRef} libraryId={libraryId} rootNodeId={rootNodeId} treeData={nodes} expandedKeys={[]}
      onExpand={vi.fn()} onDoubleClick={openViewer} ensureTreeChildForLocate={vi.fn()} expandTreePathForLocate={vi.fn()}
      onCreateSuccess={(_parent, node) => setNodes([node])} />;
  }
  await act(async () => { view = create(<Fixture />, { createNodeMock }); });
  const root = view!.root.findByProps({ className: 'tree-container' });
  const event = { clientX: 4, clientY: 8, target: { closest: () => null }, preventDefault() {}, stopPropagation() {} };
  await act(async () => root.props.onContextMenu(event));
  expect(treeRef.current?.isEditingNode()).toBe(true);
  await act(async () => root.props.onContextMenu(event));
  expect(createNode).toHaveBeenCalledOnce();
  await act(async () => complete());
  const input = root.findByType(Input);
  expect(input.props.value).toBe(created.name);
  act(() => input.props.onKeyDown({ key: 'Escape', nativeEvent: {} }));
  expect(treeRef.current?.isEditingNode()).toBe(false);
  expect(root.findAllByProps({ 'data-node-key': created.key })).toHaveLength(1);
  expect(renameNode).not.toHaveBeenCalled();
});
