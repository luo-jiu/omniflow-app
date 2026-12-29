import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { openCompactConfirm } from '@/components/ui/compact-confirm';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { fetchGalleryThumbnail } from '@/features/file-viewer/services/gallery-thumbnail.api';
import {
  deleteActivityMark, queryActivityMarks, requestActivityJump, subscribeActivityMarks, updateActivityMark,
  type ActivityMark, type ActivityMarkGroup,
} from '@/features/personal-activity';
import { I18nProvider } from '@/shared/i18n/react';
import { markTime, parseMarkTime } from './mark-time';
import MarksPage from './MarksPage';

vi.mock('@/features/file-viewer/session/useViewerAccountScope', () => ({ useViewerAccountScope: () => 'user:7' }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: vi.fn() }));
vi.mock('@/features/file-viewer/services/gallery-thumbnail.api', () => ({ fetchGalleryThumbnail: vi.fn() }));
vi.mock('@/components/ui/compact-confirm', () => ({
  openCompactConfirm: vi.fn(() => ({ destroy: vi.fn(), update: vi.fn() })),
}));
vi.mock('@/features/file-explorer/utils/file-node-icon', () => ({
  getDirectoryBuiltInIcon: () => 'directory-icon', getFileNodeIcon: () => 'file-icon',
}));
vi.mock('@/features/personal-activity', () => ({
  deleteActivityMark: vi.fn(), updateActivityMark: vi.fn(),
  queryActivityMarks: vi.fn(), subscribeActivityMarks: vi.fn(() => vi.fn()),
  requestActivityJump: vi.fn(() => vi.fn()),
  formatActivityAnchor: ({ page }: { page: number }) => 'Page ' + page,
}));

const point: ActivityMark = { id: 8, workId: 10, itemId: 35, revision: 2, version: 'version-1',
  itemName: 'Track 3', anchor: { kind: 'audio', seconds: 588 }, note: 'Drops' };
const interval: ActivityMark = { ...point, id: 9, anchor: { kind: 'audio', seconds: 912.1254, endSeconds: 944 }, note: '' };
const audio: ActivityMarkGroup = { workId: 10, name: 'Night', type: 'dir', path: '/Sound', marks: [point, interval] };
const pdf: ActivityMarkGroup = { workId: 22, name: 'Photography', ext: 'pdf', type: 'file', marks: [
  { ...point, id: 11, workId: 22, itemId: 22, anchor: { kind: 'pdf', page: 41, excerpt: 'Sky' }, note: 'Blue hour' },
] };
const read = vi.mocked(queryActivityMarks);
const opened = vi.fn(async (_mark: ActivityMark, _isCurrent, prepare) => { prepare('node:10'); return true; });
let view: ReactTestRenderer;
const page = (active = true, revision = 0) => <I18nProvider locale="en-US">
  <MarksPage libraryId={3} active={active} revision={revision} onOpen={opened} />
</I18nProvider>;
const items = () => view.root.findAllByType('button').filter(button => button.props.className === 'mark-link');
const buttons = (title: string) => view.root.findAllByType('button').filter(button => button.props.title === title);
const text = () => JSON.stringify(view.toJSON());
const start = async () => { await act(async () => { view = create(page()); }); };
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  read.mockReset();
});

it('requests only nearby thumbnails, retries broken images once, and drops artwork on lost access', async () => {
  const card = { dataset: { coverNodeId: '87' } };
  const viewport = { querySelectorAll: () => [card] };
  let emit!: (visible: boolean) => void;
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    disconnect() {}
    constructor(callback: IntersectionObserverCallback) {
      emit = visible => callback([{ target: card, isIntersecting: visible }] as unknown as IntersectionObserverEntry[],
        this as unknown as IntersectionObserver);
    }
  });
  const covered = { ...audio, coverNodeId: 87, coverUpdatedAt: '2026-12-12T01:00:00Z' };
  read.mockResolvedValue({ groups: [covered, pdf], hasMore: false });
  vi.mocked(fetchGalleryThumbnail).mockResolvedValue(new Blob(['fixture'], { type: 'image/jpeg' }));
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const thumbnail = () => view.root.findByProps({ className: 'mark-thumbnail' });
  await act(async () => {
    view = create(page(), { createNodeMock: el => el.type === 'section' ? viewport : null });
  });
  expect(view.root.findAllByProps({ className: 'mark-cover' }).map(el => el.props['data-cover-node-id']))
    .toEqual([87, undefined]);
  expect(fetchGalleryThumbnail).not.toHaveBeenCalled();
  await act(async () => emit(true));
  expect(fetchGalleryThumbnail).toHaveBeenCalledWith(3, 87);
  expect(text()).toContain('file-icon');
  expect(text()).not.toContain('directory-icon');
  const url = thumbnail().props.src;
  await act(async () => emit(false));
  expect(text()).toContain('directory-icon');
  await act(async () => emit(true));
  expect(thumbnail().props.src).toBe(url);
  expect(fetchGalleryThumbnail).toHaveBeenCalledTimes(1);
  await act(async () => thumbnail().props.onError());
  expect(revoke).toHaveBeenCalledWith(url);
  await act(async () => thumbnail().props.onError());
  expect(text()).toContain('directory-icon');
  expect(fetchGalleryThumbnail).toHaveBeenCalledTimes(2);

  read.mockResolvedValueOnce({ groups: [{ ...covered, coverUpdatedAt: '2026-12-13T01:00:00Z' }], hasMore: false });
  await act(async () => vi.mocked(subscribeActivityMarks).mock.lastCall![1]());
  await act(async () => emit(true));
  const updated = thumbnail().props.src;
  expect(updated).not.toBe(url);
  expect(fetchGalleryThumbnail).toHaveBeenCalledTimes(3);
  read.mockRejectedValueOnce(new Error('forbidden'));
  await act(async () => vi.mocked(subscribeActivityMarks).mock.lastCall![1]());
  expect(view.root.findAllByProps({ className: 'mark-cover' })).toHaveLength(0);
  expect(revoke).toHaveBeenCalledWith(updated);
  expect(getFileLink).not.toHaveBeenCalled();
});

it('loads groups on demand, keeps collapse state, and rechecks the visible range on return and change', async () => {
  read.mockResolvedValueOnce({ groups: [audio], hasMore: true })
    .mockResolvedValueOnce({ groups: [pdf], hasMore: false })
    .mockResolvedValueOnce({ groups: [audio, pdf], hasMore: false })
    .mockResolvedValueOnce({ groups: [], hasMore: false });
  await start();
  expect(read).toHaveBeenCalledWith(3, { offset: 0, limit: 20 });
  expect(text()).toContain('09:48');
  expect(text()).toContain('15:12.125–15:44');
  expect(text()).toContain('Track 3');
  expect(items()).toHaveLength(2);
  act(() => view.root.findByProps({ className: 'mark-heading' }).props.onClick());
  await act(async () => view.root.findByType('section').findAllByType('button')
    .find(button => button.props.className?.includes('mark-more'))!.props.onClick());
  expect(read).toHaveBeenLastCalledWith(3, { offset: 1, limit: 20 });
  expect(text()).toContain('Photography.pdf');
  expect(text()).toContain('Sky');
  act(() => view.update(page(false)));
  await act(async () => view.update(page()));
  expect(view.root.findAllByType('ul').map(list => list.props.hidden)).toEqual([true, false]);
  await act(async () => vi.mocked(subscribeActivityMarks).mock.lastCall![1]());
  expect(items()).toHaveLength(0);
  expect(text()).toContain('Add mark');
});

it('publishes only the freshly checked target, rejects changed anchors and masks names on loss of access', async () => {
  read.mockResolvedValue({ groups: [audio], hasMore: false });
  await start();
  await act(async () => items()[0].props.onClick());
  expect(read).toHaveBeenLastCalledWith(3, { workId: 10 });
  expect(requestActivityJump).toHaveBeenCalledWith(3, point, 'node:10');
  expect(opened).toHaveBeenCalledOnce();
  read.mockResolvedValue({ groups: [{ ...audio, marks: [{ ...point, invalid: true }] }], hasMore: false });
  await act(async () => items()[0].props.onClick());
  expect(items()[0].props.disabled).toBe(true);
  expect(opened).toHaveBeenCalledOnce();
  expect(text()).toContain('Drops');
  read.mockRejectedValueOnce(new Error('forbidden'));
  await act(async () => view.update(page(true, 1)));
  expect(text()).not.toContain('Night');
  expect(text()).not.toContain('Drops');
  expect(text()).toContain('Check your connection');
});

it('does not jump after leaving the page while the original is being verified', async () => {
  let resolve!: (result: { groups: ActivityMarkGroup[]; hasMore: boolean }) => void;
  read.mockResolvedValueOnce({ groups: [audio], hasMore: false })
    .mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await start();
  act(() => items()[0].props.onClick());
  act(() => view.update(page(false)));
  await act(async () => resolve({ groups: [audio], hasMore: false }));
  expect(requestActivityJump).not.toHaveBeenCalled();
  expect(opened).not.toHaveBeenCalled();
});

it('prevents backwards ranges, preserves exact boundaries, submits a revision, and confirms single deletion', async () => {
  read.mockResolvedValue({ groups: [audio], hasMore: false });
  await start();
  act(() => buttons('Edit mark')[1].props.onClick());
  act(() => view.root.findByType('textarea').props.onChange({ target: { value: 'Rustle' } }));
  const end = () => view.root.findAllByType('input')[1];
  act(() => end().props.onChange({ target: { value: '15:11' } }));
  const submit = () => view.root.findByType('form').props.onSubmit({ preventDefault: vi.fn() });
  await act(submit);
  expect(updateActivityMark).not.toHaveBeenCalled();
  expect(text()).toContain('after the start');
  act(() => end().props.onChange({ target: { value: '15:45.5' } }));
  await act(submit);
  expect(updateActivityMark).toHaveBeenCalledWith(3, interval, {
    note: 'Rustle', anchor: { kind: 'audio', seconds: 912.1254, endSeconds: 945.5 },
  });
  act(() => buttons('Delete mark')[0].props.onClick());
  expect(deleteActivityMark).not.toHaveBeenCalled();
  await act(async () => { await vi.mocked(openCompactConfirm).mock.lastCall![0].onOk?.({} as never); });
  expect(deleteActivityMark).toHaveBeenCalledWith(3, point);
});

it('distinguishes absent times from zero and handles long, fractional and malformed positions', () => {
  expect(markTime(0)).toBe('00:00');
  expect(markTime(3599.9999)).toBe('1:00:00');
  expect(parseMarkTime('1:02:03.012')).toBeCloseTo(3723.012);
  expect(parseMarkTime('00:00')).toBe(0);
  expect(parseMarkTime('', 60)).toBeUndefined();
  for (const value of ['0:99', '2:60:03', '20', '-1:00', 'NaN']) expect(parseMarkTime(value)).toBeUndefined();
});

it('keeps CSV positions in the other viewer editable without sending an incompatible seek', async () => {
  read.mockResolvedValue({ groups: [{ workId: 10, name: 'Report', type: 'file', ext: 'csv', marks: [
    { ...point, itemId: 10, anchor: { kind: 'sheet', cell: 'B2' } },
    { ...interval, itemId: 10, anchor: { kind: 'text', line: 2 } },
  ] }], hasMore: false });
  await act(async () => {
    view = create(<I18nProvider locale="en-US">
      <MarksPage libraryId={3} workId={10} mode="sheet" active revision={0} onOpen={opened} />
    </I18nProvider>);
  });
  expect(items().map(item => item.props.disabled)).toEqual([false, true]);
  expect(text()).toContain('from My marks');
  act(() => buttons('Edit mark')[1].props.onClick());
  expect(view.root.findByType('textarea')).toBeDefined();
});
