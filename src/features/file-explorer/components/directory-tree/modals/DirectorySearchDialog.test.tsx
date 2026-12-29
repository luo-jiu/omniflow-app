import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DirectorySearchOverlayAdapter } from '@/overlay/components/DirectorySearchOverlayAdapter';
import DirectorySearchDialog from './DirectorySearchDialog';

const fixture = vi.hoisted(() => ({ query: vi.fn(), summaries: vi.fn(), labels: vi.fn() }));
vi.mock('@/features/file-labels/services/file-label-results.api', () => ({ queryLibraryNames: fixture.query }));
vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeFileLabelBadges: fixture.labels }));
vi.mock('@/features/personal-activity/hooks', () => ({ useActivitySummaries: fixture.summaries }));

const first = { id: 8, type: 'file', name: '笔记', ext: 'pdf', path: '/测试/笔记.pdf' };
const second = { id: 9, type: 'dir', name: '旅行', path: '/测试/旅行', builtInType: 'VIDEO', archiveMode: 0, previewVideoNodeId: 19 };
const locate = vi.fn(), close = vi.fn();
let view: ReactTestRenderer;
const input = () => view.root.findByType('input');
const type = (value: string) => act(() => input().props.onChange({ currentTarget: { value } }));
const advance = () => act(async () => { await vi.advanceTimersByTimeAsync(205); });
const options = () => view.root.findAllByProps({ role: 'option' });
const key = (key: string, isComposing = false) => act(() => input().props.onKeyDown({
  key, nativeEvent: { isComposing }, preventDefault: vi.fn(), stopPropagation: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fixture.labels.mockResolvedValue([{ nodeId: 8, tags: [{ id: 5, name: '蓝', color: '#336699' }] }]);
  fixture.summaries.mockReturnValue(new Map([
    [8, { anchor: { kind: 'pdf', page: 46, totalPages: 128 } }],
    [19, { anchor: { kind: 'video', seconds: 83 } }],
  ]));
  act(() => { view = create(<DirectorySearchDialog libraryId={3} onClose={close} onLocate={locate} />); });
});
afterEach(() => {
  act(() => view.unmount());
  vi.useRealTimers();
});

it('queries only a committed keyword, preserves file dots and selects matching rows by mouse or keyboard', async () => {
  fixture.query.mockResolvedValueOnce({ entries: [first, second] });
  type('  ');
  await advance();
  expect(fixture.query).not.toHaveBeenCalled();
  type('旧');
  type('  笔记  ');
  await advance();
  expect(fixture.query.mock.calls).toEqual([[3, '笔记', undefined]]);
  expect(fixture.summaries).toHaveBeenLastCalledWith(3, [8, 19]);
  expect(fixture.labels).toHaveBeenCalledWith(3, [8, 9]);
  expect(options()[0].findByProps({ title: '第 46 / 128 页' }).children).toEqual(['第 46 / 128 页']);
  expect(options()[1].findByProps({ title: '01:23' }).children).toEqual(['01:23']);
  expect(options()[0].findAllByProps({ 'data-file-label-dots': '' }).length).toBeGreaterThan(0);
  key('Enter', true);
  expect(locate).not.toHaveBeenCalled();
  key('ArrowDown');
  key('Enter');
  expect(locate).toHaveBeenCalledWith(9);
  act(() => options()[0].props.onClick());
  expect(locate).toHaveBeenLastCalledWith(8);
});

it('ignores a late page after a changed term, resets paging and never locates a stale option', async () => {
  let resolve!: (value: unknown) => void;
  fixture.query.mockReturnValueOnce(new Promise(done => { resolve = done; }))
    .mockResolvedValueOnce({ entries: [second], nextCursor: 'c123' })
    .mockResolvedValueOnce({ entries: [first] });
  type('旧');
  await advance();
  type('新');
  await advance();
  await act(async () => resolve({ entries: [first] }));
  expect(options()).toHaveLength(1);
  const next = view.root.findAllByType('button').find(button => button.children.includes('下一页'));
  act(() => next!.props.onClick());
  expect(options()).toHaveLength(0);
  key('Enter');
  expect(locate).not.toHaveBeenCalled();
  await advance();
  expect(fixture.query).toHaveBeenLastCalledWith(3, '新', 'c123');
  key('Enter');
  expect(locate).toHaveBeenCalledWith(8);
  type(' ');
  expect(options()).toHaveLength(0);
});

it('uses the native adapter to return only an ID and leaves search usable if reading dots fails', async () => {
  fixture.query.mockResolvedValueOnce({ entries: [first] });
  fixture.labels.mockRejectedValueOnce(new Error('unavailable'));
  act(() => view.update(<DirectorySearchOverlayAdapter props={{ libraryId: 4 }} onCancel={close} onResolve={locate} />));
  type('笔记');
  await advance();
  expect(fixture.query).toHaveBeenLastCalledWith(4, '笔记', undefined);
  key('Enter');
  expect(locate.mock.calls).toEqual([[{ type: 'locate', nodeId: 8 }]]);
});
