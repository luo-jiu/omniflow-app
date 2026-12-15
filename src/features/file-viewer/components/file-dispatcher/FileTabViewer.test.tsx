import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { FileTabViewer } from './FileTabViewer';

const link = vi.hoisted(() => vi.fn<(node: number, library: number) => Promise<string>>());
const retained = vi.hoisted(() => vi.fn(() => false));
vi.mock('../../services/floating-video.service', () => ({ floatingVideoService: { retainsPlaybackSource: retained } }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: link }));
vi.mock('@/components/ui/theme-foundation', () => ({ ThemeButton: 'button' }));
vi.mock('@/shared/i18n/react', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock('./index', () => ({ default: ({ loading }: { loading: boolean }) => <div aria-busy={loading} /> }));

const tab: FileViewerTab = {
  id: 'video:122', nodeId: 122, videoMediaNodeId: 123, libraryId: 602, fileType: 'video', fileName: 'video',
  loading: false, contentRevision: 'v2', fileUrl: 'https://files.example/clip?Expires=1&Signature=a&AWSAccessKeyId=b',
};
const update = vi.fn();
const select = vi.fn();
const viewer = (active: boolean, current = tab) =>
  <FileTabViewer active={active} tab={current} accountScope="user" selectViewer={select} updateFileTabResource={update} />;
let root: ReactTestRenderer;
afterEach(() => {
  act(() => root.unmount());
  vi.resetAllMocks();
});

it('keeps the signed URL of a player that is still hosted outside its viewer', () => {
  retained.mockReturnValueOnce(true);
  act(() => { root = create(viewer(true)); });
  expect(retained).toHaveBeenCalledWith(tab.id, tab.libraryId, tab.fileUrl);
  expect(root.root.findByType('div').props['aria-busy']).toBe(false);
  expect(link).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it('renews the media node only on wake, keeping the resource identity for the commit', async () => {
  link.mockResolvedValue('https://files.example/current');
  act(() => { root = create(viewer(false)); });
  expect(link).not.toHaveBeenCalled();
  expect(root.root.findByType('div').props['aria-busy']).toBe(true);
  await act(async () => root.update(viewer(true)));
  expect(link).toHaveBeenCalledWith(123, 602);
  expect(update).toHaveBeenCalledWith(tab.id, {
    expectedSource: tab, expectedNodeId: 122, fileUrl: 'https://files.example/current', contentRevision: 'v2',
  });
  act(() => root.update(viewer(true, { ...tab, fileUrl: 'https://files.example/current' })));
  expect(root.root.findByType('div').props['aria-busy']).toBe(false);
  expect(link).toHaveBeenCalledTimes(1);
});

it('ignores renewal after a newer edit or unmount', async () => {
  let complete!: (url: string) => void;
  link.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  act(() => { root = create(viewer(true)); });
  act(() => root.update(viewer(true, { ...tab, fileUrl: 'https://files.example/saved', contentRevision: 'v3' })));
  await act(async () => complete('https://files.example/obsolete'));
  expect(update).not.toHaveBeenCalled();
  act(() => root.update(viewer(true)));
  act(() => root.unmount());
  await act(async () => complete('https://files.example/obsolete'));
  expect(update).not.toHaveBeenCalled();
});

it('shows a retry action on failure without opening the expired resource', async () => {
  link.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('https://files.example/retry');
  await act(async () => { root = create(viewer(true)); });
  expect(root.root.findByProps({ role: 'alert' })).toBeDefined();
  expect(update).not.toHaveBeenCalled();
  await act(async () => root.root.findByType('button').props.onClick());
  expect(update).toHaveBeenCalledOnce();
});
