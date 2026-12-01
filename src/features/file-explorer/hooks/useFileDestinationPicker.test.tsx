import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import LibraryNodePickerModal, { type LibraryNodePickerModalProps } from '../components/library-node-picker-modal';
import { useFileDestinationPicker, type PickFileDestination } from './useFileDestinationPicker';

const { list, status, verify } = vi.hoisted(() => ({
  list: vi.fn(),
  status: vi.fn(),
  verify: vi.fn(),
}));
vi.mock('../services/file.api', () => ({ fetchRepositories: list }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { status, verify, canVerify: () => true } }));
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

it('allows selecting a locked foreign repository before checking its status on confirmation', async () => {
  list.mockResolvedValue([{ id: 3, name: 'win' }, { id: 9, name: '私密仓库', accessLocked: true }]);
  status.mockResolvedValue({ supported: true, accessLocked: true, unlocked: false });
  await act(async () => { view = create(<PickerFixture />); });
  let result!: ReturnType<PickFileDestination>;
  await act(async () => { result = pick({ operation: 'copy', currentParentId: 10, sourceName: 'file.txt' }); });
  await act(async () => modal().pathNavigation!.onLibrarySelect(9));
  expect(modal()).toMatchObject({ libraryId: 9, pathNavigation: { deferTree: true } });
  expect(status).not.toHaveBeenCalled();
  expect(verify).not.toHaveBeenCalled();

  await act(async () => modal().pathNavigation!.onConfirmDeferred?.({ libraryId: 9, segments: ['视频'], pathLabel: '/视频' }));
  expect(status.mock.calls).toEqual([[9]]);
  expect(modal().pathNavigation?.confirmationError).toContain('目标仓库需要解锁');
  expect(verify).not.toHaveBeenCalled();
  await act(async () => modal().onCancel());
  await expect(result).resolves.toBeNull();
});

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
  expect(status.mock.calls).toEqual([[3]]);
  expect(verify.mock.calls).toEqual([[3, 'unlock']]);
  await expect(result).resolves.toEqual({ id: 10, pathLabel: '/' });
});
