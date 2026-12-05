import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal/model';
import { useMediaSaveDestination } from './use-media-save-destination';

const fixtures = vi.hoisted(() => ({
  user: { id: 23 } as { id: number } | null,
  api: { BASE_URL: 'https://media.example/api' },
  root: vi.fn(),
  detail: vi.fn(),
  providers: vi.fn(),
  verify: vi.fn(),
}));
vi.mock('@/features/storage-config/services/storage-config.api', () => ({ fetchProviders: fixtures.providers }));
vi.mock('@/features/resource-monitor/services/storage-provider-health', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/resource-monitor/services/storage-provider-health')>(),
  ensureStorageProviderAvailable: fixtures.verify,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: fixtures.user }) }));
vi.mock('@/config/api', () => ({ API_CONFIG: fixtures.api }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  getLibraryRootNodeId: fixtures.root, fetchNodeDetailById: fixtures.detail, getChildrenByNodeId: vi.fn(),
}));

const library = 3;
const rootId = 100;
function directory(id: number, name: string, parentId = rootId, libraryId = library): LibraryNodePickerSelection {
  return { node: { id, libraryId, name, parentId, type: 'dir' }, breadcrumb: [{ id, name }], pathLabel: `/${name}` };
}
const original = directory(345, 'Original');
const other = directory(567, 'Other');
let renderers: ReactTestRenderer[];
let values: Map<string, string>;
let storage: { getItem: ReturnType<typeof vi.fn>; setItem: ReturnType<typeof vi.fn> };

function mount(libraryId = library) {
  let hook!: ReturnType<typeof useMediaSaveDestination>;
  function Reader({ id }: { id: number }) {
    hook = useMediaSaveDestination(id);
    return null;
  }
  let view!: ReactTestRenderer;
  act(() => { view = create(<Reader id={libraryId} />); });
  renderers.push(view);
  return {
    get value() { return hook; },
    show: (id: number) => act(() => view.update(<Reader id={id} />)),
    close: () => { act(() => view.unmount()); renderers = renderers.filter(item => item !== view); },
  };
}

function remember(selection = original) {
  const first = mount();
  act(() => {
    first.value.setSaveTargetType('internal');
    first.value.confirmDirectory(selection);
  });
  first.close();
}

beforeEach(() => {
  renderers = [];
  values = new Map();
  storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
  };
  vi.stubGlobal('localStorage', storage);
  fixtures.user = { id: 23 };
  fixtures.api.BASE_URL = 'https://media.example/api';
  fixtures.root.mockResolvedValue(rootId);
  fixtures.detail.mockResolvedValue(original.node);
  fixtures.providers.mockResolvedValue({ providers: [{ alias: 'default' }, { alias: 'secondary' }], defaultProvider: 'default' });
});

afterEach(() => {
  act(() => renderers.forEach(view => view.unmount()));
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('starts in local mode and restores the latest directory name and ancestry on reopen', async () => {
  const empty = mount();
  expect(empty.value).toMatchObject({ saveTargetType: 'local', restoringDirectory: false, rememberedNodeId: null, internalDirectory: null });
  empty.close();
  remember();
  expect([...values.values()].sort()).toEqual(['345', 'internal']);
  const parent = directory(222, 'Moved');
  const renamed = directory(original.node.id, 'Renamed', parent.node.id);
  fixtures.detail.mockImplementation(async id => id === parent.node.id ? parent.node : renamed.node);
  const next = mount();
  expect(next.value).toMatchObject({ saveTargetType: 'internal', restoringDirectory: true, internalDirectory: null });
  await act(async () => {});
  expect(next.value.internalDirectory?.pathLabel).toBe('/Moved/Renamed');
  expect(next.value.restoringDirectory).toBe(false);
  expect(fixtures.detail.mock.calls).toEqual([[original.node.id], [parent.node.id]]);
});

it('keeps a confirmed directory while switching modes and only validates it when internal is used after remount', async () => {
  const tool = mount();
  act(() => tool.value.confirmDirectory(original));
  act(() => tool.value.setSaveTargetType('internal'));
  act(() => tool.value.setSaveTargetType('local'));
  expect(tool.value.internalDirectory).toEqual(original);
  tool.close();
  const reopened = mount();
  expect(reopened.value).toMatchObject({ saveTargetType: 'local', rememberedNodeId: 345, restoringDirectory: false });
  expect(fixtures.root).not.toHaveBeenCalled();
  await act(async () => reopened.value.setSaveTargetType('internal'));
  expect(reopened.value.internalDirectory?.pathLabel).toBe('/Original');
});

it('restores an explicitly confirmed root without querying a file detail', async () => {
  remember(directory(rootId, 'root', 0));
  const tool = mount();
  await act(async () => {});
  expect(tool.value.internalDirectory?.pathLabel).toBe('/');
  expect(tool.value.internalDirectory?.node.id).toBe(rootId);
  expect(fixtures.detail).not.toHaveBeenCalled();
});

it.each(['deleted', 'wrong id', 'other library', 'file', 'inaccessible root'])('never authorizes the picker fallback after %s', async reason => {
  remember();
  if (reason === 'deleted') fixtures.detail.mockRejectedValue(new Error('gone'));
  if (reason === 'wrong id') fixtures.detail.mockResolvedValue(other.node);
  if (reason === 'other library') fixtures.detail.mockResolvedValue({ ...original.node, libraryId: 4 });
  if (reason === 'file') fixtures.detail.mockResolvedValue({ ...original.node, type: 'file' });
  if (reason === 'inaccessible root') fixtures.root.mockRejectedValue(new Error('locked'));
  const tool = mount();
  await act(async () => {});
  expect(tool.value).toMatchObject({ saveTargetType: 'internal', rememberedNodeId: original.node.id, restoringDirectory: false, internalDirectory: null });
  act(() => tool.value.confirmDirectory(other));
  expect(tool.value.internalDirectory).toEqual(other);
});

it('protects a new picker confirmation while the previous directory restoration is in flight', async () => {
  remember();
  let release!: (value: number) => void;
  fixtures.root.mockReturnValue(new Promise<number>(resolve => { release = resolve; }));
  const tool = mount();
  act(() => tool.value.confirmDirectory(other));
  await act(async () => release(rootId));
  expect(tool.value.internalDirectory).toEqual(other);
  expect(tool.value.rememberedNodeId).toBe(other.node.id);
  expect([...values.values()]).toContain(String(other.node.id));
});

it.each(['library', 'account', 'backend'] as const)('isolates stale picker callbacks and restores across a %s switch', async axis => {
  remember();
  let release!: (value: number) => void;
  fixtures.root.mockReturnValueOnce(new Promise<number>(resolve => { release = resolve; }));
  const tool = mount();
  const stale = tool.value;
  if (axis === 'account') fixtures.user = { id: 77 };
  if (axis === 'backend') fixtures.api.BASE_URL = 'https://another.example/api';
  tool.show(axis === 'library' ? 4 : library);
  expect(tool.value).toMatchObject({ saveTargetType: 'local', rememberedNodeId: null, internalDirectory: null });
  act(() => {
    stale.confirmDirectory(other);
    stale.setSaveTargetType('local');
  });
  await act(async () => release(rootId));
  expect(tool.value.internalDirectory).toBeNull();
  fixtures.user = { id: 23 };
  fixtures.api.BASE_URL = 'https://media.example/api';
  tool.show(library);
  await act(async () => {});
  act(() => stale.confirmDirectory(other));
  expect(tool.value.internalDirectory?.node.id).toBe(original.node.id);
  expect(tool.value.saveTargetType).toBe('internal');
});

it('accepts only valid folder selections in this library', () => {
  const tool = mount();
  act(() => {
    tool.value.confirmDirectory(directory(345, 'foreign', rootId, 4));
    tool.value.confirmDirectory(directory(0, 'invalid'));
    tool.value.confirmDirectory({ ...original, node: { ...original.node, type: 'file' } });
  });
  expect(tool.value.rememberedNodeId).toBeNull();
  expect(storage.setItem).not.toHaveBeenCalled();
});

it('remembers the explicit bucket per scope and requires a new selection when it disappears', async () => {
  const tool = mount();
  expect(fixtures.providers).not.toHaveBeenCalled();
  await act(async () => tool.value.setSaveTargetType('internal'));
  expect(tool.value.storage.value).toBe('default');
  act(() => tool.value.storage.onSelect('secondary'));
  const staleSelection = tool.value.storage.onSelect;
  tool.show(4);
  await act(async () => tool.value.setSaveTargetType('internal'));
  act(() => staleSelection('secondary'));
  expect(tool.value.storage.value).toBe('default');
  tool.show(library);
  await act(async () => {});
  expect(tool.value.storage.value).toBe('secondary');
  fixtures.providers.mockResolvedValue({ providers: [{ alias: 'default' }], defaultProvider: 'default' });
  await act(async () => tool.value.storage.retry());
  expect(tool.value.storage.value).toBe('');
  await expect(tool.value.verifyStorageProvider()).rejects.toThrow();
  expect(fixtures.verify).not.toHaveBeenCalled();
  act(() => tool.value.storage.onSelect('default'));
  expect(tool.value.storage.value).toBe('default');
});

it('rejects a verified bucket if the owning library changes during the check', async () => {
  const tool = mount();
  await act(async () => tool.value.setSaveTargetType('internal'));
  let release!: () => void;
  fixtures.verify.mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve({ available: true, status: 'ok' });
  }));
  const pending = tool.value.verifyStorageProvider();
  tool.show(4);
  release();
  await expect(pending).rejects.toThrow();
});

it('keeps an unscoped session usable without accessing persistent storage', () => {
  fixtures.user = null;
  const tool = mount();
  act(() => {
    tool.value.confirmDirectory(original);
    tool.value.setSaveTargetType('internal');
  });
  expect(tool.value.internalDirectory).toEqual(original);
  tool.show(4);
  tool.show(library);
  expect(tool.value).toMatchObject({ saveTargetType: 'local', rememberedNodeId: null, internalDirectory: null });
  expect(storage.getItem).not.toHaveBeenCalled();
  expect(storage.setItem).not.toHaveBeenCalled();
});

it('uses in-memory selections even if this device refuses preference reads and writes', () => {
  storage.getItem.mockImplementation(() => { throw new Error('blocked'); });
  storage.setItem.mockImplementation(() => { throw new Error('quota'); });
  const tool = mount();
  act(() => {
    tool.value.confirmDirectory(original);
    tool.value.setSaveTargetType('internal');
  });
  expect(tool.value).toMatchObject({ saveTargetType: 'internal', rememberedNodeId: original.node.id, internalDirectory: original });
});

it('ignores malformed stored directory IDs without resolving another folder', () => {
  storage.getItem.mockImplementation((key: string) => key.endsWith(':mode') ? 'internal' : '0x159');
  const tool = mount();
  expect(tool.value).toMatchObject({ saveTargetType: 'internal', rememberedNodeId: null, internalDirectory: null });
  expect(fixtures.root).not.toHaveBeenCalled();
});

it('updates only the chosen preference when another mounted tool has changed the other field', async () => {
  const a = mount();
  const b = mount();
  act(() => a.value.confirmDirectory(original));
  act(() => b.value.setSaveTargetType('internal'));
  const reopened = mount();
  await act(async () => {});
  expect(reopened.value).toMatchObject({ saveTargetType: 'internal', rememberedNodeId: original.node.id });
  expect(reopened.value.internalDirectory?.pathLabel).toBe('/Original');
});
