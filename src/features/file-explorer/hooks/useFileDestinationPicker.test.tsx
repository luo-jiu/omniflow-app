import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import LibraryNodePickerModal, { type LibraryNodePickerModalProps } from '../components/library-node-picker-modal';
import { useFileDestinationPicker, type PickFileDestination } from './useFileDestinationPicker';

const { list, status, verify, onRelock } = vi.hoisted(() => ({
  list: vi.fn(),
  status: vi.fn(),
  verify: vi.fn(),
  onRelock: vi.fn(),
}));
vi.mock('../services/file.api', () => ({ fetchRepositories: list }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { status, verify, canVerify: () => true, onRelock } }));
vi.mock('../components/library-node-picker-modal', () => ({ default: () => null }));

let view: ReactTestRenderer;
let pick: PickFileDestination;
const createFolder = vi.fn();
function PickerFixture({ owner = 'workspace' }: { owner?: string }) {
  const picker = useFileDestinationPicker(3, owner, 'win', createFolder);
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

const targetNode = { id: 91, parentId: 90, libraryId: 9, name: '素材', type: 'dir' } as const;
const choice = { node: targetNode, breadcrumb: [], pathLabel: '/素材' };
const locked = { supported: true, accessLocked: true, unlocked: false };
const granted = { ...locked, unlocked: true };
const unlock = () => modal().pathNavigation!.onUnlock!();
const confirm = () => modal().onConfirm(choice);
const relock = (id: number) => onRelock.mock.calls.at(-1)![0]([id]);

it.each(['copy', 'move'] as const)('%s unlocks only the tree and requires a separate confirmation of the browsed folder', async operation => {
  status.mockResolvedValue(locked);
  const { result } = await openForeignDestination(true, operation);
  const resolved = vi.fn();
  void result.then(resolved);
  const stale = modal();
  await act(async () => confirm());
  expect(verify).not.toHaveBeenCalled();
  verify.mockResolvedValueOnce(null).mockResolvedValueOnce(granted);
  await act(async () => unlock());
  expect(modal().pathNavigation).toMatchObject({ deferTree: true, confirming: false });
  await act(async () => { unlock(); unlock(); });
  expect(modal().pathNavigation).toMatchObject({ deferTree: false, confirming: false });
  await act(async () => stale.onConfirm(choice));
  expect(resolved).not.toHaveBeenCalled();
  expect(status.mock.calls).toEqual([[9, 'picker-target'], [9, 'picker-target'], [9, 'picker-target']]);
  expect(verify.mock.calls).toEqual([[9, 'unlock', 'picker-target'], [9, 'unlock', 'picker-target']]);
  status.mockResolvedValue(granted);
  await act(async () => { confirm(); confirm(); });
  await expect(result).resolves.toEqual({ libraryId: 9, id: 91, pathLabel: '备份:///素材' });
  expect(status.mock.calls.slice(3)).toEqual([[3, undefined], [9, 'picker-target']]);
});

it('fails closed when target checks fail or verification is unsupported, denied or interrupted', async () => {
  status.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ ...locked, supported: false }).mockResolvedValue(locked);
  const { result } = await openForeignDestination(true);
  expect(modal().pathNavigation).toMatchObject({ deferTree: true, checkingAccess: false, confirmationError: '无法确认仓库访问状态' });
  await act(async () => unlock());
  expect(verify).not.toHaveBeenCalled();
  expect(modal().pathNavigation?.confirmationError).toContain('Mac');
  verify.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(locked);
  await act(async () => unlock());
  expect(modal().pathNavigation).toMatchObject({ deferTree: true, confirming: false, confirmationError: '无法确认仓库访问状态' });
  await act(async () => unlock());
  expect(modal().pathNavigation).toMatchObject({ deferTree: true, confirming: false });
  await act(async () => modal().onCancel());
  await expect(result).resolves.toBeNull();
});

it('accepts a browsed destination and checks a relocked source before the target', async () => {
  const { result } = await openForeignDestination(false);
  status.mockImplementation(async id => ({ supported: true, unlocked: id === 9 }));
  verify.mockResolvedValueOnce({ unlocked: true });
  await act(async () => modal().onConfirm({ node: targetNode, breadcrumb: [], pathLabel: '/素材' }));
  expect(verify.mock.calls).toEqual([[3, 'unlock', undefined]]);
  await expect(result).resolves.toEqual({ libraryId: 9, id: 91, pathLabel: '备份:///素材' });
});

it.each(['dismiss', 'owner', 'relock', 'replace'])('ignores a late target authorization after %s', async reason => {
  status.mockResolvedValue(locked);
  const { result } = await openForeignDestination(true);
  let grant!: (value: { unlocked: boolean }) => void;
  verify.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
  await act(async () => { unlock(); unlock(); });
  expect(verify).toHaveBeenCalledTimes(1);
  expect(modal().pathNavigation).toMatchObject({ confirming: true, deferTree: true });
  await act(async () => {
    if (reason === 'dismiss') modal().onCancel();
    if (reason === 'owner') view.update(<PickerFixture owner="other" />);
    if (reason === 'relock') relock(9);
    if (reason === 'replace') void pick({ operation: 'move', sourceName: 'other', currentParentId: 10 });
  });
  if (reason === 'replace') await act(async () => modal().pathNavigation!.onLibrarySelect(9));
  await act(async () => grant(granted));
  if (reason === 'relock' || reason === 'replace') {
    expect(modal().pathNavigation).toMatchObject({ deferTree: true, confirming: false });
    await act(async () => modal().onCancel());
  }
  await expect(result).resolves.toBeNull();
  expect(view.root.findAllByType(LibraryNodePickerModal)).toHaveLength(0);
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

it('returns to the lock screen on an expired grant at confirmation and requires an explicit retry', async () => {
  status.mockResolvedValueOnce(granted).mockResolvedValueOnce(granted).mockResolvedValue(locked);
  const { result } = await openForeignDestination(true);
  const stale = modal();
  await act(async () => confirm());
  expect(verify).not.toHaveBeenCalled();
  expect(modal().pathNavigation).toMatchObject({ deferTree: true, confirming: false });
  await act(async () => stale.onConfirm(choice));
  expect(status).toHaveBeenCalledTimes(3);
  verify.mockResolvedValue(granted);
  await act(async () => unlock());
  expect(modal().pathNavigation?.deferTree).toBe(false);
  await act(async () => modal().onCancel());
  await expect(result).resolves.toBeNull();
});

it('rechecks a newly protected library after switching away and back even when the catalog listed it as open', async () => {
  const { result } = await openForeignDestination(false);
  const createHere = modal().pathNavigation!.onCreateFolder!;
  await act(async () => { relock(9); });
  expect(modal().pathNavigation?.deferTree).toBe(true);
  await expect(createHere(91, '旧目录')).rejects.toThrow();
  expect(createFolder).not.toHaveBeenCalled();
  await act(async () => modal().pathNavigation!.onLibrarySelect(3));
  status.mockResolvedValue(locked);
  await act(async () => modal().pathNavigation!.onLibrarySelect(9));
  expect(status).toHaveBeenCalledWith(9, 'picker-target');
  expect(modal().pathNavigation?.deferTree).toBe(true);
  await act(async () => modal().onCancel());
  await expect(result).resolves.toBeNull();
});

it.each([3, 9])('discards a late final status when library %i relocks during confirmation', async id => {
  let respond!: (value: typeof granted) => void;
  status.mockResolvedValueOnce(granted).mockResolvedValueOnce(granted)
    .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  const { result } = await openForeignDestination(true);
  await act(async () => confirm());
  expect(modal().pathNavigation?.confirming).toBe(true);
  await act(async () => { relock(id); respond(granted); });
  if (id === 9) {
    expect(modal().pathNavigation).toMatchObject({ deferTree: true, confirming: false });
    await act(async () => modal().onCancel());
  }
  await expect(result).resolves.toBeNull();
});

it('only creates folders in the current unlocked target and discards results from a previous grant', async () => {
  status.mockResolvedValue(locked);
  verify.mockResolvedValue(granted);
  const { result } = await openForeignDestination(true);
  await expect(modal().pathNavigation!.onCreateFolder!(91, '测试')).rejects.toThrow();
  expect(createFolder).not.toHaveBeenCalled();
  await act(async () => unlock());
  const createHere = modal().pathNavigation!.onCreateFolder!;
  createFolder.mockResolvedValueOnce(92);
  await expect(createHere(91, '测试')).resolves.toBe(92);
  expect(createFolder).toHaveBeenCalledWith(9, 91, '测试');
  let respond!: (id: number) => void;
  createFolder.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  const late = createHere(91, '旧');
  await act(async () => { relock(9); });
  respond(93);
  await expect(late).rejects.toThrow();
  await act(async () => unlock());
  await expect(createHere(91, '过期')).rejects.toThrow();
  expect(createFolder).toHaveBeenCalledTimes(2);
  await act(async () => modal().onCancel());
  await expect(result).resolves.toBeNull();
});
