import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import { readNodeFileLabelBadges } from '@/features/tag-management/services/tag.api';
import { notifyLibraryNodesMutated } from '../services/node-mutation-events';
import { useDirectoryFileLabelBadges } from './useDirectoryFileLabelBadges';

vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeFileLabelBadges: vi.fn() }));

class Row {
  dataset: { fileLabelNodeId: string };
  constructor(id: number) { this.dataset = { fileLabelNodeId: String(id) }; }
  matches() { return true; }
}
const node = new Row(15);
const mounted = new Set<Row>();
const container = { current: { querySelectorAll: () => mounted, contains: (row: Row) => mounted.has(row) } as unknown as HTMLDivElement };
const observe = vi.fn(), unobserve = vi.fn();
let reportIntersection: IntersectionObserverCallback;
let reportMutation: MutationCallback;
let view: ReactTestRenderer | undefined;

function TestBadges({ libraryId }: { libraryId: number }) {
  const badges = useDirectoryFileLabelBadges(container, libraryId, 'user:12', true);
  return <span>{badges.get(15)?.map(label => label.name).join('、')}</span>;
}

function intersect(target: Row, isIntersecting: boolean) {
  reportIntersection([{ target, isIntersecting } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
}

beforeEach(() => {
  mounted.clear();
  mounted.add(node);
  vi.stubGlobal('HTMLElement', Row);
  vi.stubGlobal('Element', Row);
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { reportIntersection = callback; }
    observe = observe;
    unobserve = unobserve;
    disconnect() {}
  });
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: MutationCallback) { reportMutation = callback; }
    observe() {}
    disconnect() {}
  });
});

afterEach(() => {
  act(() => view?.unmount());
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('batches near rows, invalidates changed badges, and discards reads from the previous library', async () => {
  const read = vi.mocked(readNodeFileLabelBadges);
  type Response = Awaited<ReturnType<typeof readNodeFileLabelBadges>>;
  let lateResponse!: (value: Response) => void;
  read.mockResolvedValueOnce([{ nodeId: 15, tags: [{ id: 3, name: '红色', color: '#de4444', enabled: 1 }] }]);
  read.mockImplementationOnce(() => new Promise(resolve => { lateResponse = resolve; }));
  read.mockResolvedValueOnce([{ nodeId: 15, tags: [{ id: 4, name: '蓝色', color: '#427fe5', enabled: 1 }] }]);

  act(() => { view = create(<TestBadges libraryId={42} />); });
  expect(read).not.toHaveBeenCalled();
  await act(async () => intersect(node, true));
  expect(read).toHaveBeenLastCalledWith(42, [15]);
  expect(view!.root.findByType('span').children).toEqual(['红色']);

  act(() => notifyLibraryNodesMutated({ accountScope: 'user:12', backendScope: API_CONFIG.BASE_URL,
    libraryId: 42, fileLabelsChanged: true, affectedParentIds: [], nodeId: 15 }));
  expect(read).toHaveBeenCalledTimes(2);
  expect(view!.root.findByType('span').children).toEqual(['红色']);
  act(() => view?.update(<TestBadges libraryId={43} />));
  expect(view!.root.findByType('span').children).toEqual([]);
  await act(async () => intersect(node, true));
  expect(read).toHaveBeenLastCalledWith(43, [15]);
  await act(async () => lateResponse([]));
  expect(view!.root.findByType('span').children).toEqual(['蓝色']);
});

it('observes the real rows replacing an expansion animation and keeps newer tag assignments when old reads finish', async () => {
  const read = vi.mocked(readNodeFileLabelBadges);
  let finishInitial!: (value: Awaited<ReturnType<typeof readNodeFileLabelBadges>>) => void;
  read.mockImplementationOnce(() => new Promise(resolve => { finishInitial = resolve; }));
  read.mockResolvedValueOnce([{ nodeId: 15, tags: [{ id: 3, name: '红色', color: '#de4444', enabled: 1 }] }]);
  act(() => { view = create(<TestBadges libraryId={42} />); });
  expect(observe.mock.calls.map(([target]) => target).includes(node)).toBe(true);
  const comic = new Row(15), sibling = new Row(16);
  mounted.delete(node);
  mounted.add(comic);
  mounted.add(sibling);
  act(() => reportMutation([{
    target: container.current, removedNodes: [node], addedNodes: [comic, sibling],
  } as unknown as MutationRecord], {} as MutationObserver));
  expect(unobserve.mock.calls.map(([target]) => target).includes(node)).toBe(true);
  expect(observe.mock.calls.map(([target]) => target).includes(comic)).toBe(true);
  expect(observe.mock.calls.map(([target]) => target).includes(sibling)).toBe(true);
  expect(read).not.toHaveBeenCalled();
  act(() => {
    intersect(comic, true);
    intersect(sibling, true);
    intersect(node, false);
  });
  expect(read).toHaveBeenCalledWith(42, [15, 16]);
  await act(async () => notifyLibraryNodesMutated({ accountScope: 'user:12', backendScope: API_CONFIG.BASE_URL,
    libraryId: 42, fileLabelsChanged: true, affectedParentIds: [], nodeId: 15 }));
  expect(read).toHaveBeenLastCalledWith(42, [15]);
  expect(view!.root.findByType('span').children).toEqual(['红色']);
  await act(async () => finishInitial([]));
  expect(view!.root.findByType('span').children).toEqual(['红色']);
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads the new label when a visible page slot is reused without moving', async () => {
  const read = vi.mocked(readNodeFileLabelBadges).mockResolvedValue([]);
  const reusedSlot = new Row(16);
  mounted.add(reusedSlot);
  act(() => { view = create(<TestBadges libraryId={42} />); });
  await act(async () => intersect(reusedSlot, true));
  expect(read).toHaveBeenLastCalledWith(42, [16]);

  reusedSlot.dataset.fileLabelNodeId = '17';
  await act(async () => reportMutation([{ type: 'attributes', target: reusedSlot } as unknown as MutationRecord], {} as MutationObserver));
  expect(read).toHaveBeenLastCalledWith(42, [17]);
});

it('retains displayed dots and retries a failed visible-row read after an external change', async () => {
  vi.useFakeTimers();
  const red = { nodeId: 15, tags: [{ id: 3, name: '红色', color: '#de4444', enabled: 1 }] };
  const read = vi.mocked(readNodeFileLabelBadges).mockResolvedValueOnce([red])
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  try {
    act(() => { view = create(<TestBadges libraryId={42} />); });
    await act(async () => intersect(node, true));
    await act(async () => notifyLibraryNodesMutated({ accountScope: 'user:12', backendScope: API_CONFIG.BASE_URL,
      libraryId: 42, fileLabelsChanged: true, affectedParentIds: [] }));
    expect(view!.root.findByType('span').children).toEqual(['红色']);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(read).toHaveBeenCalledTimes(3);
    expect(view!.root.findByType('span').children).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
