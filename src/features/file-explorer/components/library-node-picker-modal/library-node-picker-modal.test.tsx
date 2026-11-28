import type { ComponentProps } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompactModal } from '@/components/ui/compact-modal';
import LibraryNodePickerModal, { type LibraryNodePickerNode } from './index';

const api = vi.hoisted(() => ({
  children: vi.fn(),
  detail: vi.fn(),
  root: vi.fn(),
}));

vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: api.detail,
  getChildrenByNodeId: api.children,
  getLibraryRootNodeId: api.root,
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

beforeEach(() => {
  vi.resetAllMocks();
  props = { displayMode: 'folders', libraryId, visible: true, onCancel, onConfirm };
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
});
