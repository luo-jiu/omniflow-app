import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryCliSessionModal } from './LibraryCliSessionModal';

const api = vi.hoisted(() => ({
  cliStatus: vi.fn<() => Promise<{ active: boolean }>>(),
  revokeCli: vi.fn(),
  onCliChanged: vi.fn<(_listener: (id: number) => void) => () => void>(),
}));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: api }));
vi.mock('@/components/ui/compact-modal', () => ({
  CompactModal: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => <>{children}{footer}</>,
}));
vi.mock('@douyinfe/semi-ui', () => ({ Typography: { Text: 'span' }, Button: 'button' }));

let view: ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.resetAllMocks(); });

it('displays the library command and follows approvals or revocation for exactly that library', async () => {
  let changed!: (id: number) => void;
  const unsubscribe = vi.fn();
  api.onCliChanged.mockImplementation(fn => { changed = fn; return unsubscribe; });
  let stale!: (state: { active: boolean }) => void;
  api.cliStatus.mockImplementationOnce(() => new Promise(resolve => { stale = resolve; }));
  await act(async () => { view = create(<LibraryCliSessionModal library={{ id: 72, name: 'Fixture' }} onClose={vi.fn()} />); });
  await act(async () => changed(73));
  expect(api.cliStatus).toHaveBeenCalledTimes(1);
  api.cliStatus.mockResolvedValueOnce({ active: true });
  await act(async () => changed(72));
  await act(async () => stale({ active: false }));
  const end = view.root.findByType('button');
  api.cliStatus.mockResolvedValueOnce({ active: false });
  await act(async () => { await end.props.onClick(); });
  expect(api.revokeCli).toHaveBeenCalledWith(72);
  expect(view.root.findAllByType('button')).toHaveLength(0);
  expect(JSON.stringify(view.toJSON())).toContain('of lib session --library-id 72');
  act(() => view.unmount());
  expect(unsubscribe).toHaveBeenCalled();
});
