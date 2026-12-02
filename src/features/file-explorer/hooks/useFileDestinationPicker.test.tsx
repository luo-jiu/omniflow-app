import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import LibraryNodePickerModal, { type LibraryNodePickerModalProps } from '../components/library-node-picker-modal';
import { useFileDestinationPicker, type PickFileDestination } from './useFileDestinationPicker';

const { list, status, verify, root, children } = vi.hoisted(() => ({
  list: vi.fn(),
  root: vi.fn(),
  children: vi.fn(),
  status: vi.fn(),
  verify: vi.fn(),
}));
vi.mock('../services/file.api', () => ({ fetchRepositories: list, getLibraryRootNodeId: root, getChildrenByNodeId: children }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { status, verify, canVerify: () => true, onRelock: vi.fn() } }));
vi.mock('../components/library-node-picker-modal', () => ({ default: () => null }));

let view: ReactTestRenderer;
let pick: PickFileDestination;
function PickerFixture() {
  const picker = useFileDestinationPicker(3, 'workspace', 'win');
  pick = picker.pickFileDestination;
  return picker.destinationPicker;
}

afterEach(() => {
  if (view) act(() => view.unmount());
  vi.resetAllMocks();
});

function modal(): LibraryNodePickerModalProps {
  return view.root.findByType(LibraryNodePickerModal).props as LibraryNodePickerModalProps;
}

it('verifies a protected current library at confirmation before returning a writable destination', async () => {
  list.mockResolvedValue([{ id: 3, name: 'win', accessLocked: true }]);
  status.mockResolvedValue({ supported: true, accessLocked: true, unlocked: false });
  verify.mockResolvedValue({ supported: true, accessLocked: true, unlocked: true });
  await act(async () => { view = create(<PickerFixture />); });
  let result!: ReturnType<PickFileDestination>;
  await act(async () => { result = pick({ operation: 'copy', currentParentId: 10, sourceName: 'file.txt' }); });
  expect(status).not.toHaveBeenCalled();
  await act(async () => modal().onConfirm({
    node: { id: 10, parentId: 0, libraryId: 3, name: 'root', type: 'dir' },
    breadcrumb: [{ id: 10, name: 'root' }],
    pathLabel: '/',
  }));
  expect(status.mock.calls).toEqual([[3, undefined]]);
  expect(verify.mock.calls).toEqual([[3, 'unlock', undefined]]);
  await expect(result).resolves.toEqual({ libraryId: 3, id: 10, pathLabel: '/' });
});

async function openForeignDestination(locked: boolean, operation: 'copy' | 'move' = 'copy') {
  list.mockResolvedValue([{ id: 3, name: 'win' }, { id: 9, name: '备份', accessLocked: locked }]);
  await act(async () => { view = create(<PickerFixture />); });
  let result!: ReturnType<PickFileDestination>;
  await act(async () => { result = pick({ operation, currentParentId: 10, sourceName: 'file.txt' }); });
  await act(async () => modal().pathNavigation!.onLibrarySelect(9));
  return { result };
}

const deferred = { libraryId: 9, segments: ['素材'], pathLabel: '/素材' };
const targetNode = { id: 91, parentId: 90, libraryId: 9, name: '素材', type: 'dir' } as const;

it.each(['copy', 'move'] as const)('%s authenticates both libraries before resolving the exact deferred destination, preserving the draft on cancellation or miss', async operation => {
  status.mockImplementation(async id => ({ supported: true, accessLocked: true, unlocked: id === 3 }));
  const { result } = await openForeignDestination(true, operation);
  expect(status.mock.calls).toEqual([[9, 'picker-target']]);
  expect(verify).not.toHaveBeenCalled();
  verify.mockResolvedValueOnce(null).mockResolvedValue({ unlocked: true });
  root.mockResolvedValue(90);
  children.mockResolvedValueOnce([]).mockResolvedValue([targetNode]);

  const confirm = () => act(async () => modal().pathNavigation!.onConfirmDeferred!(deferred));
  await confirm();
  expect(root).not.toHaveBeenCalled();
  expect(modal().pathNavigation?.confirming).toBeFalsy();
  await confirm();
  expect(modal().pathNavigation?.confirmationError).toContain('找不到目录「素材」');
  await confirm();
  await expect(result).resolves.toEqual({ libraryId: 9, id: 91, pathLabel: '备份:///素材' });
  expect(status.mock.calls).toEqual([[9, 'picker-target'], [3, undefined], [9, 'picker-target'], [3, undefined], [9, 'picker-target'], [3, undefined], [9, 'picker-target']]);
  expect(verify.mock.calls).toEqual([[9, 'unlock', 'picker-target'], [9, 'unlock', 'picker-target'], [9, 'unlock', 'picker-target']]);
  expect(children.mock.calls).toEqual([[90, 9], [90, 9]]);
});

it('accepts a browsed destination and checks a relocked source before the target', async () => {
  const { result } = await openForeignDestination(false);
  status.mockImplementation(async id => ({ supported: true, unlocked: id === 9 }));
  verify.mockResolvedValueOnce({ unlocked: true });
  await act(async () => modal().onConfirm({ node: targetNode, breadcrumb: [], pathLabel: '/素材' }));
  expect(verify.mock.calls).toEqual([[3, 'unlock', undefined]]);
  await expect(result).resolves.toEqual({ libraryId: 9, id: 91, pathLabel: '备份:///素材' });
});

it('ignores a late target authorization after the picker is dismissed', async () => {
  status.mockResolvedValueOnce({ unlocked: false });
  const { result } = await openForeignDestination(true);
  let grant!: (value: { unlocked: boolean }) => void;
  status.mockImplementation(async id => ({ supported: true, unlocked: id === 3 }));
  verify.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
  await act(async () => modal().pathNavigation!.onConfirmDeferred!(deferred));
  expect(verify).toHaveBeenCalled();
  await act(async () => modal().onCancel());
  await act(async () => grant({ unlocked: true }));
  await expect(result).resolves.toBeNull();
  expect(root).not.toHaveBeenCalled();
});

it('ignores an old status response after switching away and selecting a protected target again', async () => {
  let first!: (value: { unlocked: boolean }) => void;
  status.mockImplementationOnce(() => new Promise(resolve => { first = resolve; })).mockResolvedValue({ unlocked: false });
  const { result } = await openForeignDestination(true);
  expect(modal().pathNavigation).toMatchObject({ checkingAccess: true, deferTree: true });
  await act(async () => modal().pathNavigation!.onLibrarySelect(3));
  await act(async () => modal().pathNavigation!.onLibrarySelect(9));
  await act(async () => first({ unlocked: true }));
  expect(modal().pathNavigation).toMatchObject({ checkingAccess: false, deferTree: true });
  expect(verify).not.toHaveBeenCalled();
  await act(async () => modal().onCancel());
  await expect(result).resolves.toBeNull();
});
