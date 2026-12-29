import type { ComponentProps } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiResponseError } from '@/service/request/api-error';
import type { CompactModal } from '@/components/ui/compact-modal';
import LibraryNodePickerModal, { type LibraryNodePickerNode } from './index';
import { useFileDestinationPicker, type PickFileDestination } from '../../hooks/useFileDestinationPicker';

const api = vi.hoisted(() => ({
  children: vi.fn(),
  detail: vi.fn(),
  root: vi.fn(),
  list: vi.fn(),
  status: vi.fn(),
  verify: vi.fn(),
  createFolder: vi.fn(),
  onRelock: vi.fn(),
}));

vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchRepositories: api.list,
  fetchNodeDetailById: api.detail,
  getChildrenByNodeId: api.children,
  getLibraryRootNodeId: api.root,
}));

vi.mock('@/service/library-access.api', () => ({
  libraryAccessApi: { status: api.status, verify: api.verify, onRelock: api.onRelock, canVerify: () => true },
}));

vi.mock('@/components/ui/compact-modal', () => ({
  CompactModal: ({ children, title, visible, okText, okButtonProps, onOk }: ComponentProps<typeof CompactModal>) => visible ? (
    <section role="dialog">
      <h2>{title}</h2>
      {children}
      <button type="button" data-testid="picker-confirm" disabled={okButtonProps?.disabled} onClick={onOk}>{okText}</button>
    </section>
  ) : null,
}));

vi.mock('@douyinfe/semi-ui', () => ({
  Spin: () => null,
  Select: Object.assign(
    ({ children, optionList, ...props }: ComponentProps<'div'> & {
      optionList?: { value: number; label: React.ReactNode }[];
    }) => <div {...props}>{children}{optionList?.map(option => (
      <div key={option.value} role="option" data-id={option.value}>{option.label}</div>
    ))}</div>,
    { Option: ({ children, value }: { children: React.ReactNode; value: number }) => <div role="option" data-id={value}>{children}</div> },
  ),
}));

vi.mock('@douyinfe/semi-icons', () => ({
  IconChevronRightStroked: () => null,
}));

const libraryId = 3;
const rootId = 10;
const collection = { id: 11, libraryId, parentId: rootId, name: '素材', type: 'dir' } satisfies LibraryNodePickerNode;
const nested = { id: 12, libraryId, parentId: collection.id, name: '歌词', type: 'dir' } satisfies LibraryNodePickerNode;
const lyrics = { id: 13, libraryId, parentId: collection.id, name: 'track', ext: 'qrc', type: 'file' } satisfies LibraryNodePickerNode;
const readme = { id: 14, libraryId, parentId: rootId, name: 'readme', ext: 'txt', type: 'file' } satisfies LibraryNodePickerNode;

type PickerProps = ComponentProps<typeof LibraryNodePickerModal>;
const onConfirm = vi.fn();
const onCancel = vi.fn();
let renderer: ReactTestRenderer | undefined;
let props: PickerProps;

async function renderPicker(updates: Partial<PickerProps> = {}) {
  props = { ...props, ...updates };
  await act(async () => {
    const picker = <LibraryNodePickerModal {...props} />;
    if (renderer) renderer.update(picker);
    else renderer = create(picker);
  });
}

function textContent(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : textContent(child)).join('');
}

function findRow(name: string) {
  return renderer!.root.findAllByProps({ role: 'treeitem', 'aria-label': name })[0];
}

function row(name: string) {
  const result = findRow(name);
  expect(result, `tree row ${name}`).toBeDefined();
  return result!;
}

function confirmButton() {
  return renderer!.root.findByProps({ 'data-testid': 'picker-confirm' });
}

async function clickButton(label: string) {
  const button = renderer!.root.find(node => node.type === 'button' && node.props['aria-label'] === label);
  await act(async () => button.props.onClick());
}

function gridTile(id: number) {
  return renderer!.root.find(node => node.type === 'button' && node.props['data-picker-node-id'] === id);
}

async function select(name: string) {
  await act(async () => row(name).props.onClick());
}

async function expand(name: string) {
  const toggle = renderer!.root.findByProps({ 'aria-label': `展开 ${name}` });
  await act(async () => toggle.props.onClick({ stopPropagation: vi.fn() }));
}

async function confirm() {
  await act(async () => confirmButton().props.onClick());
}

const pathNavigation = {
  libraries: [{ id: libraryId, name: 'win' }, { id: 4, name: '私有', locked: true }],
  onLibrarySelect: vi.fn(),
  parsePath: (input: string) => ({
    libraryId: input.startsWith('私有:///') ? 4 : libraryId,
    segments: input.replace(/^(win|私有):\/\//, '').split('/').filter(Boolean),
  }),
};

function displayedPath() {
  return renderer!.root.findByProps({ 'aria-label': '编辑目标路径' });
}

function pathInput() {
  return renderer!.root.findByProps({ 'aria-label': '目标目录路径' });
}

async function typePath(value: string) {
  const display = renderer!.root.findAllByProps({ 'aria-label': '编辑目标路径' })[0];
  if (display) await act(async () => display.props.onDoubleClick());
  await act(async () => pathInput().props.onChange({ currentTarget: { value } }));
}

async function locate() {
  await act(async () => renderer!.root.findByType('form').props.onSubmit({ preventDefault: vi.fn(), stopPropagation: vi.fn() }));
}

beforeEach(() => {
  vi.resetAllMocks();
  props = { displayMode: 'folders', libraryId, visible: true, onCancel, onConfirm };
  api.list.mockResolvedValue([{ id: 3, name: 'win', accessLocked: false }]);
  api.root.mockResolvedValue(rootId);
  api.detail.mockImplementation(async (id: number) => [collection, nested].find(node => node.id === id));
  api.children.mockImplementation(async (id: number) => {
    if (id === rootId) return [collection, readme];
    if (id === collection.id) return [nested, lyrics];
    return [];
  });
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
});

describe('LibraryNodePickerModal', () => {
  it('selects the expanded root by default and confirms a nested directory with its full path', async () => {
    await renderPicker();

    expect(textContent(renderer!.root.findByType('h2'))).toBe('选择目录');
    expect(textContent(confirmButton())).toBe('确认');
    const root = row('资料库根目录');
    expect(root.props['aria-expanded']).toBe(true);
    expect(root.props['aria-selected']).toBe(true);
    expect(findRow('readme')).toBeUndefined();
    expect(api.children).toHaveBeenCalledWith(rootId, libraryId);
    expect(api.children).not.toHaveBeenCalledWith(collection.id, libraryId);

    await expand(collection.name);
    expect(row(collection.name).props['aria-expanded']).toBe(true);
    expect(findRow('track')).toBeUndefined();
    await select(nested.name);
    expect(row(nested.name).props['aria-selected']).toBe(true);
    const path = renderer!.root.findByType('nav');
    expect(path.props.title).toBe('/素材/歌词');
    expect(textContent(path.findByProps({ 'aria-current': 'location' }))).toBe(nested.name);
    const parentCrumb = path.findAllByType('button').find(button => textContent(button) === collection.name);
    await act(async () => parentCrumb!.props.onClick());
    expect(row(collection.name).props['aria-selected']).toBe(true);
    await select(nested.name);
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith({
      node: nested,
      breadcrumb: [{ id: rootId, name: 'root' }, { id: collection.id, name: collection.name }, { id: nested.id, name: nested.name }],
      pathLabel: '/素材/歌词',
    });
  });

  it('opens at a remembered directory and keeps its path through confirmation', async () => {
    await renderPicker({ initialNodeId: nested.id });

    expect(row(collection.name).props['aria-expanded']).toBe(true);
    expect(row(nested.name).props['aria-selected']).toBe(true);
    expect(confirmButton().props.disabled).not.toBe(true);
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ node: nested, pathLabel: '/素材/歌词' }));
  });

  it('falls back to the root when the remembered directory no longer exists', async () => {
    api.detail.mockRejectedValueOnce(new Error('节点不存在'));
    await renderPicker({ initialNodeId: 999 });

    expect(row('资料库根目录').props['aria-selected']).toBe(true);
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
      node: expect.objectContaining({ id: rootId }),
      pathLabel: '/',
    }));
  });

  it('lets a file picker browse folders and requires a file to enable confirmation', async () => {
    await renderPicker({ displayMode: 'files' });
    expect(confirmButton().props.disabled).toBe(true);
    await expand(collection.name);
    await select(nested.name);
    expect(row(nested.name).props['aria-selected']).not.toBe(true);
    expect(confirmButton().props.disabled).toBe(true);

    await select('track.qrc');
    expect(row('track.qrc').props['aria-selected']).toBe(true);
    expect(confirmButton().props.disabled).not.toBe(true);
    await confirm();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ node: lyrics, pathLabel: '/素材/track.qrc' }));
  });

  it('discards a branch result from an earlier open session', async () => {
    let resolvePrevious!: (nodes: LibraryNodePickerNode[]) => void;
    const previousChildren = new Promise<LibraryNodePickerNode[]>(resolve => { resolvePrevious = resolve; });
    const staleNode = { ...nested, id: 20, name: '旧目录' };
    api.children.mockResolvedValueOnce([collection]).mockReturnValueOnce(previousChildren);

    await renderPicker();
    await expand(collection.name);
    await renderPicker({ visible: false });
    await renderPicker({ visible: true });
    await act(async () => resolvePrevious([staleNode]));

    await expand(collection.name);
    expect(findRow(staleNode.name)).toBeUndefined();
    expect(row(nested.name)).toBeDefined();
    expect(api.children.mock.calls.filter(([id]) => id === collection.id)).toHaveLength(2);
  });

  it('starts the transfer list at the first directory level, in tree order, with the root in the breadcrumb', async () => {
    const earlierName = { ...collection, id: 18, name: 'A目录' };
    api.children.mockResolvedValueOnce([collection, readme, earlierName]);
    await renderPicker({ pathNavigation });

    const rows = renderer!.root.findAllByProps({ role: 'treeitem' });
    expect(rows.map(item => [item.props['aria-label'], item.props['aria-level']])).toEqual([[collection.name, 1], [earlierName.name, 1]]);
    expect(textContent(displayedPath())).toBe('/');
    expect(renderer!.root.findAllByProps({ 'aria-label': '目标目录路径' })).toHaveLength(0);
    await select(earlierName.name);
    await act(async () => renderer!.root.findByProps({ 'aria-label': '选择仓库根目录' }).props.onClick());
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ node: expect.objectContaining({ id: rootId }), pathLabel: '/' }));
  });

  it('preserves the directory tree order at every level of a save picker in both views', async () => {
    const first = { ...collection, name: 'Zebra' };
    const second = { ...collection, id: 18, name: 'Alpha' };
    const childFirst = { ...nested, name: 'Take 10' };
    const childSecond = { ...nested, id: 19, name: 'Take 1' };
    api.children.mockImplementation(async (id: number) => {
      if (id === rootId) return [first, readme, second];
      if (id === first.id) return [childFirst, lyrics, childSecond];
      return [];
    });
    await renderPicker();
    await expand(first.name);

    const labels = renderer!.root.findAllByProps({ role: 'treeitem' }).map(item => item.props['aria-label']);
    expect(labels).toEqual(['资料库根目录', first.name, childFirst.name, childSecond.name, second.name]);

    const gridIds = () => renderer!.root.findAll(node => node.type === 'button' && node.props['data-picker-node-id'] !== undefined)
      .map(item => item.props['data-picker-node-id']);
    await clickButton('紧凑网格');
    expect(gridIds()).toEqual([first.id, second.id]);
    await act(async () => gridTile(first.id).props.onDoubleClick());
    expect(gridIds()).toEqual([childFirst.id, childSecond.id]);
  });

  it('lazily opens a typed destination and requires a separate confirmation', async () => {
    await renderPicker({ pathNavigation });
    await typePath('win:///素材/歌词');
    expect(confirmButton().props.disabled).toBe(true);
    expect(findRow(nested.name)).toBeUndefined();
    await locate();

    expect(row(collection.name).props['aria-expanded']).toBe(true);
    expect(row(nested.name).props['aria-selected']).toBe(true);
    expect(row(nested.name).props['aria-level']).toBe(2);
    expect(textContent(displayedPath())).toBe('素材/歌词');
    expect(onConfirm).not.toHaveBeenCalled();
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ node: nested, pathLabel: '/素材/歌词' }));
  });

  it('keeps confirmation unavailable for an invalid typed directory and discards a superseded lookup', async () => {
    let resolveChildren!: (nodes: LibraryNodePickerNode[]) => void;
    const delayed = new Promise<LibraryNodePickerNode[]>(resolve => { resolveChildren = resolve; });
    api.children.mockImplementationOnce(async () => [collection]).mockImplementationOnce(() => delayed);
    await renderPicker({ pathNavigation });

    await typePath('win:///素材/歌词');
    await locate();
    await typePath('win:///不存在');
    await locate();
    await act(async () => resolveChildren([nested]));
    expect(textContent(renderer!.root.findByProps({ role: 'alert' }))).toBe('找不到目录「不存在」');
    expect(findRow(nested.name)).toBeUndefined();
    await confirm();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('switches to the library named in a path and retains a locked path for explicit unlocking', async () => {
    const onUnlock = vi.fn();
    await renderPicker({ pathNavigation });
    expect(renderer!.root.findAllByProps({ 'aria-label': '已上锁' })).toHaveLength(1);
    await typePath('私有:///未公开/录音');
    await locate();
    expect(pathNavigation.onLibrarySelect).toHaveBeenCalledWith(4);
    expect(onUnlock).not.toHaveBeenCalled();
    await renderPicker({
      libraryId: 4,
      pathNavigation: { ...pathNavigation, deferTree: true, onUnlock },
    });
    expect(api.root).toHaveBeenCalledTimes(1);
    expect(textContent(displayedPath())).toBe('/未公开/录音');
    expect(onUnlock).not.toHaveBeenCalled();
    await confirm();
    expect(confirmButton().props.disabled).toBe(true);
    expect(onUnlock).not.toHaveBeenCalled();
    await clickButton('解锁以浏览');
    expect(onUnlock).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('keeps a locked destination deferred when using the dropdown and changing views', async () => {
    const onUnlock = vi.fn();
    await renderPicker({ pathNavigation });
    await clickButton('紧凑网格');
    const select = renderer!.root.find(node => node.type === 'div' && node.props['aria-labelledby'] !== undefined
      && typeof node.props.onChange === 'function');
    await act(async () => select.props.onChange(4));
    expect(pathNavigation.onLibrarySelect).toHaveBeenCalledWith(4);
    await renderPicker({ libraryId: 4, pathNavigation: { ...pathNavigation, deferTree: true, onUnlock } });
    await clickButton('列表');
    await clickButton('紧凑网格');
    expect(textContent(renderer!.root.findByProps({ role: 'status' }))).toContain('解锁以浏览');
    expect(api.root).toHaveBeenCalledTimes(1);
    expect(api.children).toHaveBeenCalledTimes(1);
    expect(onUnlock).not.toHaveBeenCalled();
    await confirm();
    expect(confirmButton().props.disabled).toBe(true);
    expect(onUnlock).not.toHaveBeenCalled();
    await clickButton('解锁以浏览');
    expect(onUnlock).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('selects the typed nested directory after switching to an unlocked library', async () => {
    const otherRootId = 21;
    const folder = { id: 22, libraryId: 4, parentId: otherRootId, name: '素材', type: 'dir' };
    const destination = { ...folder, id: 23, parentId: folder.id, name: '片段' };
    api.root.mockImplementation(async (id: number) => id === 4 ? otherRootId : rootId);
    api.children.mockImplementation(async (id: number) => {
      if (id === otherRootId) return [folder];
      if (id === folder.id) return [destination];
      return [collection];
    });
    const navigation = { ...pathNavigation, libraries: [{ id: libraryId, name: 'win' }, { id: 4, name: '私有' }] };
    await renderPicker({ pathNavigation: navigation });
    await typePath('私有:///素材/片段');
    await locate();
    await renderPicker({ libraryId: 4 });

    expect(row(folder.name).props['aria-expanded']).toBe(true);
    expect(row(destination.name).props['aria-selected']).toBe(true);
    expect(textContent(displayedPath())).toBe('素材/片段');
    expect(onConfirm).not.toHaveBeenCalled();
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ node: destination, pathLabel: '/素材/片段' }));
  });
});

describe('file destination picker', () => {
  let pick: PickFileDestination;

  function Host({ owner }: { owner: string }) {
    const { destinationPicker, pickFileDestination } = useFileDestinationPicker(libraryId, owner, 'win', api.createFolder);
    pick = pickFileDestination;
    return destinationPicker;
  }

  async function mount(owner = 'account A') {
    await act(async () => {
      if (renderer) renderer.update(<Host owner={owner} />);
      else renderer = create(<Host owner={owner} />);
    });
  }

  async function open(operation: 'copy' | 'move', currentParentId: number | null, sourceFolderId?: number) {
    let result!: ReturnType<PickFileDestination>;
    await act(async () => { result = pick({ operation, currentParentId, sourceFolderId, sourceName: sourceFolderId ? '素材' : 'readme.txt' }); });
    return { result };
  }

  it.each([true, false])('reads a protected destination tree only with an existing grant (unlocked=%s)', async unlocked => {
    api.list.mockResolvedValue([{ id: 3, name: 'win' }, { id: 4, name: '私有', accessLocked: true }]);
    api.status.mockImplementation(async id => ({ unlocked: id === 3 || unlocked, supported: true }));
    api.root.mockImplementation(async id => id === 4 ? 40 : rootId);
    const target = { id: 41, parentId: 40, libraryId: 4, type: 'dir', name: '备份' };
    api.children.mockImplementation(async id => id === 40 ? [target] : []);
    await mount();
    const { result } = await open('copy', rootId);
    await typePath('私有:///备份');
    await locate();
    expect(api.status.mock.calls).toEqual([[4, 'picker-target']]);
    expect(api.verify).not.toHaveBeenCalled();
    if (unlocked) {
      expect(row('备份').props['aria-selected']).toBe(true);
      expect(api.root).toHaveBeenCalledWith(4);
      expect(api.children).toHaveBeenCalledWith(40, 4);
      await confirm();
      expect(await result).toEqual({ id: 41, libraryId: 4, pathLabel: '私有:///备份' });
    } else {
      expect(textContent(displayedPath())).toBe('/备份');
      expect(findRow('备份')).toBeUndefined();
      expect(api.root).not.toHaveBeenCalledWith(4);
      expect(api.children).not.toHaveBeenCalledWith(40, 4);
      await act(async () => renderer!.root.findByType(LibraryNodePickerModal).props.onCancel());
      expect(await result).toBeNull();
    }
  });

  it('hides a relocked target and preserves its selected directory through authentication', async () => {
    api.list.mockResolvedValue([{ id: 3, name: 'win' }, { id: 4, name: '私有', accessLocked: true }]);
    let unlocked = true;
    api.status.mockImplementation(async id => ({ unlocked: id === 3 || unlocked, supported: true }));
    api.root.mockImplementation(async id => id === 4 ? 40 : rootId);
    const target = { id: 41, parentId: 40, libraryId: 4, type: 'dir', name: '备份' };
    api.children.mockImplementation(async id => id === 40 ? [target] : []);
    await mount();
    const { result } = await open('copy', rootId);
    await typePath('私有:///');
    await locate();
    await select('备份');
    unlocked = false;
    await act(async () => api.onRelock.mock.calls.at(-1)![0]([4]));
    expect(findRow('备份')).toBeUndefined();
    expect(textContent(displayedPath())).toBe('/备份');
    api.verify.mockImplementationOnce(async () => { unlocked = true; return { unlocked }; });
    await clickButton('解锁以浏览');
    expect(row('备份').props['aria-selected']).toBe(true);
    await confirm();
    expect(api.verify.mock.calls).toEqual([[4, 'unlock', 'picker-target']]);
    expect(await result).toEqual({ id: 41, libraryId: 4, pathLabel: '私有:///备份' });
  });

  async function changeName(value: string) {
    const input = renderer!.root.find(node => node.type === 'input' && node.props['aria-label'] === '文件夹名称');
    await act(async () => input.props.onChange({ currentTarget: { value } }));
  }

  it('allows unlocking after a cancelled check and resolves the path before creating in the other library', async () => {
    let granted = false;
    api.list.mockResolvedValue([{ id: 3, name: 'win' }, { id: 4, name: '私有', accessLocked: true }]);
    api.status.mockImplementation(async id => ({ unlocked: id === 3 || granted, supported: true }));
    api.verify.mockResolvedValueOnce({ unlocked: false }).mockImplementationOnce(async () => {
      granted = true;
      return { unlocked: true };
    });
    api.root.mockImplementation(async id => id === 4 ? 40 : rootId);
    const folder = { id: 41, parentId: 40, libraryId: 4, type: 'dir', name: '备份' };
    api.children.mockImplementation(async id => id === 40 ? [folder]
      : id === 41 ? [{ ...folder, id: 42, parentId: 41, name: '一月' }] : []);
    api.createFolder.mockResolvedValueOnce(42);
    await mount();
    const { result } = await open('move', rootId);
    await typePath('私有:///');
    await locate();
    await typePath('/备份');
    await locate();
    await clickButton('解锁以浏览');
    expect(api.root).not.toHaveBeenCalledWith(4);
    expect(confirmButton().props.disabled).toBe(true);
    await clickButton('解锁以浏览');
    expect(row('备份').props['aria-selected']).toBe(true);
    await clickButton('新建文件夹');
    expect(confirmButton().props.disabled).toBe(true);
    await changeName(' 一月 ');
    await locate();
    expect(api.createFolder.mock.calls).toEqual([[4, 41, '一月']]);
    expect(row('一月').props['aria-selected']).toBe(true);
    expect(textContent(displayedPath())).toBe('备份/一月');
    await confirm();
    expect(await result).toEqual({ id: 42, libraryId: 4, pathLabel: '私有:///备份/一月' });
  });

  it('allows creating under a no-op move parent in grid mode but blocks source descendants', async () => {
    await mount();
    const { result } = await open('move', rootId, collection.id);
    expect(confirmButton().props.disabled).toBe(true);
    await select('素材');
    await clickButton('新建文件夹');
    expect(renderer!.root.findAllByType('form')).toHaveLength(0);
    await clickButton('选择仓库根目录');
    await clickButton('紧凑网格');
    await clickButton('新建文件夹');
    await changeName('新目录');
    api.createFolder.mockResolvedValueOnce(20);
    api.children.mockResolvedValueOnce([collection, { ...collection, id: 20, name: '新目录' }]);
    await locate();
    expect(api.createFolder.mock.calls).toEqual([[3, rootId, '新目录']]);
    expect(gridTile(20).props['aria-pressed']).toBe(true);
    await confirm();
    expect(await result).toEqual({ id: 20, libraryId, pathLabel: '/新目录' });
  });

  it('requires a refresh when a previously selected parent disappears', async () => {
    await mount();
    await open('copy', rootId);
    await select('素材');
    await clickButton('新建文件夹');
    await changeName('新目录');
    api.createFolder.mockRejectedValueOnce(new ApiResponseError('Not found', 404));
    await locate();
    expect(confirmButton().props.disabled).toBe(true);
    expect(textContent(renderer!.root.findByProps({ role: 'alert' }))).toContain('上级目录已不可用');
    expect(api.createFolder.mock.calls).toEqual([[libraryId, collection.id, '新目录']]);
  });

  it.each([20, 21])('refreshes without resubmitting and only selects the created ID (received %i)', async readId => {
    await mount();
    await open('copy', rootId);
    await clickButton('新建文件夹');
    await changeName('../无效');
    await locate();
    expect(api.createFolder).not.toHaveBeenCalled();
    await changeName('素材');
    api.createFolder.mockRejectedValueOnce(new Error('Conflict'));
    await locate();
    expect(renderer!.root.findByProps({ role: 'alert' })).toBeDefined();
    await changeName('新目录');
    api.createFolder.mockResolvedValueOnce(20);
    api.children.mockRejectedValueOnce(new Error('Unavailable'));
    await locate();
    expect(confirmButton().props.disabled).toBe(true);
    expect(textContent(renderer!.root.findByProps({ role: 'alert' }))).toContain('文件夹已创建');
    expect(renderer!.root.findAllByType('form')).toHaveLength(0);
    expect(api.createFolder).toHaveBeenCalledTimes(2);
    api.children.mockResolvedValueOnce([{ ...collection, id: readId, name: '新目录' }]);
    const retry = renderer!.root.find(node => node.type === 'button' && textContent(node) === '重试');
    await act(async () => retry.props.onClick());
    expect(api.createFolder).toHaveBeenCalledTimes(2);
    expect(row('新目录').props['aria-selected']).toBe(readId === 20);
    expect(confirmButton().props.disabled).toBe(readId !== 20);
  });

  it('starts at the source folder, blocks a no-op move, and accepts the root by ID', async () => {
    await mount();
    const { result } = await open('move', collection.id);
    expect(textContent(renderer!.root.findByType('h2'))).toBe('将「readme.txt」移动到…');
    expect(textContent(confirmButton())).toBe('移动');
    expect(row(collection.name).props['aria-selected']).toBe(true);
    expect(textContent(displayedPath())).toBe('素材');
    expect(confirmButton().props.disabled).toBe(true);
    await confirm();
    await act(async () => renderer!.root.findByProps({ 'aria-label': '选择仓库根目录' }).props.onClick());
    expect(confirmButton().props.disabled).toBe(false);
    await confirm();
    expect(await result).toEqual({ libraryId, id: rootId, pathLabel: '/' });
  });

  it('can copy into the same folder and can move from root into a child', async () => {
    await mount();
    const copy = await open('copy', collection.id);
    await confirm();
    expect(await copy.result).toEqual({ libraryId, id: collection.id, pathLabel: '/素材' });

    const move = await open('move', null);
    expect(confirmButton().props.disabled).toBe(true);
    await select(collection.name);
    await confirm();
    expect(await move.result).toEqual({ libraryId, id: collection.id, pathLabel: '/素材' });
  });

  it.each(['copy', 'move'] as const)('preserves the chosen %s destination while switching between list and grid', async operation => {
    await mount();
    const { result } = await open(operation, rootId);
    await select(collection.name);
    await clickButton('紧凑网格');
    expect(gridTile(collection.id).props['aria-pressed']).toBe(true);
    await act(async () => gridTile(collection.id).props.onClick());
    expect(api.children).not.toHaveBeenCalledWith(collection.id, libraryId);
    expect(textContent(displayedPath())).toBe('素材');

    await act(async () => gridTile(collection.id).props.onDoubleClick());
    expect(gridTile(nested.id).props['aria-label']).toBe(nested.name);
    await clickButton('返回上一级目录');
    expect(textContent(displayedPath())).toBe('/');
    await act(async () => gridTile(collection.id).props.onDoubleClick());
    await act(async () => gridTile(nested.id).props.onClick());
    await clickButton('列表');
    expect(row(nested.name).props['aria-selected']).toBe(true);
    await clickButton('紧凑网格');
    expect(gridTile(nested.id).props['aria-pressed']).toBe(true);
    expect(api.children.mock.calls.filter(([id]) => id === collection.id)).toHaveLength(1);
    await confirm();
    expect(await result).toEqual({ libraryId, id: nested.id, pathLabel: '/素材/歌词' });
  });

  it.each(['copy', 'move'] as const)('blocks the source folder and every descendant for %s', async operation => {
    const sibling = { ...collection, id: 15, name: '素材二' };
    const grandchild = { ...nested, id: 16, parentId: nested.id, name: '封面' };
    api.children.mockImplementation(async (id: number) => {
      if (id === rootId) return [collection, sibling];
      if (id === collection.id) return [nested];
      if (id === nested.id) return [grandchild];
      return [];
    });
    await mount();
    const { result } = await open(operation, rootId, collection.id);
    expect(textContent(displayedPath())).toBe('/');
    expect(confirmButton().props.disabled).toBe(operation === 'move');
    expect(row(collection.name).props['aria-disabled']).toBe(true);
    expect(row(sibling.name).props['aria-disabled']).toBeUndefined();

    for (const directory of [collection, nested, grandchild]) {
      if (directory !== collection) await expand(directory === nested ? collection.name : nested.name);
      await select(directory.name);
      expect(row(directory.name).props['aria-disabled']).toBe(true);
      expect(textContent(renderer!.root.findByProps({ role: 'status' }))).toBe('请选择源文件夹以外的目录');
      expect(confirmButton().props.disabled).toBe(true);
      await confirm();
    }

    await clickButton('紧凑网格');
    expect(gridTile(grandchild.id).props['aria-disabled']).toBe(true);
    expect(confirmButton().props.disabled).toBe(true);
    await confirm();
    await clickButton('返回上一级目录');
    expect(gridTile(nested.id).props['aria-disabled']).toBe(true);
    await act(async () => gridTile(nested.id).props.onClick());
    await clickButton('列表');
    expect(row(nested.name).props['aria-selected']).toBe(true);
    expect(confirmButton().props.disabled).toBe(true);

    await select(sibling.name);
    expect(renderer!.root.findAllByProps({ role: 'status' })).toHaveLength(0);
    await confirm();
    expect(await result).toEqual({ libraryId, id: sibling.id, pathLabel: '/素材二' });
  });

  it.each(['copy', 'move'] as const)('honors destination rules after navigating by path for %s', async operation => {
    const sibling = { ...collection, id: 15, name: '整理' };
    api.children.mockResolvedValueOnce([collection, sibling]);
    await mount();
    const { result } = await open(operation, rootId, collection.id);

    await typePath('win:///素材/歌词');
    await locate();
    expect(row(nested.name).props['aria-selected']).toBe(true);
    expect(confirmButton().props.disabled).toBe(true);

    await typePath('WIN:///整理');
    await locate();
    expect(confirmButton().props.disabled).toBe(false);
    expect(textContent(displayedPath())).toBe('整理');
    await confirm();
    expect(await result).toEqual({ libraryId, id: sibling.id, pathLabel: '/整理' });
  });

  it('cancels superseded requests, owner changes and dismissal without accepting stale actions', async () => {
    await mount();
    const first = await open('copy', collection.id);
    const oldCancel = renderer!.root.findByType(LibraryNodePickerModal).props.onCancel;
    const second = await open('move', collection.id);
    expect(await first.result).toBeNull();
    await act(async () => oldCancel());
    expect(textContent(confirmButton())).toBe('移动');

    const oldPick = pick;
    await mount('account B');
    expect(await second.result).toBeNull();
    expect(await oldPick({ operation: 'copy', currentParentId: null, sourceName: 'readme.txt' })).toBeNull();
    expect(renderer!.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);

    const third = await open('copy', collection.id);
    await act(async () => renderer!.root.findByType(LibraryNodePickerModal).props.onCancel());
    expect(await third.result).toBeNull();
    const fourth = await open('copy', collection.id);
    await act(async () => renderer!.unmount());
    renderer = undefined;
    expect(await fourth.result).toBeNull();
  });
});
