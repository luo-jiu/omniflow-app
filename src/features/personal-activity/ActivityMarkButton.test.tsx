import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { WorkspaceViewerInputProvider } from '@/features/workspace-tabs/viewer-input-scope';
import { queryActivityMarks, requestActivityJump } from '@/features/personal-activity';
import { saveActivityMark } from './controls';
import { ActivityMarkButton } from './ActivityMarkButton';
import type { ActivityMark, ActivityMarkGroup } from './types';

vi.mock('@/features/file-viewer/session/useViewerAccountScope', () => ({ useViewerAccountScope: () => 'user:7' }));
vi.mock('@/components/ui/compact-modal', () => ({
  CompactModal: ({ children }: { children: ReactNode }) => <dialog>{children}</dialog>,
}));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: vi.fn() }));
vi.mock('@/features/file-explorer/utils/file-node-icon', () => ({
  getDirectoryBuiltInIcon: () => null, getFileNodeIcon: () => null,
}));
vi.mock('./services/activity.api', () => ({ activityScope: (id: number) => 'scope:' + id }));
vi.mock('./services/activity-store', () => ({ loadActivitySummary: async () => ({ version: 'current' }) }));
vi.mock('./controls', () => ({ saveActivityMark: vi.fn(async () => {}) }));
vi.mock('@/features/personal-activity', () => ({
  queryActivityMarks: vi.fn(), subscribeActivityMarks: vi.fn(() => vi.fn()),
  requestActivityJump: vi.fn(() => vi.fn()), formatActivityAnchor: () => 'Track 3',
}));

const mark: ActivityMark = { id: 9, workId: 10, itemId: 35, revision: 2, version: 'v1',
  itemName: 'Track 3', anchor: { kind: 'audio', seconds: 588 }, note: 'Rain' };
const group: ActivityMarkGroup = { workId: mark.workId, name: 'Night', type: 'dir', path: '/Sound', marks: [mark] };
const read = vi.mocked(queryActivityMarks);
const toolbar = (workId = 10) => <I18nProvider locale="en-US">
  <WorkspaceViewerInputProvider tabId={'node:' + workId} window={null} focused>
    <ActivityMarkButton target={{ libraryId: 3, workId, itemId: 37 }} anchor={() => ({ kind: 'audio', seconds: 3 })} />
  </WorkspaceViewerInputProvider>
</I18nProvider>;
let view: ReactTestRenderer;
async function click(title: string) {
  const button = view.root.findAllByType('button').find(el => el.props.title === title)!;
  await act(async () => button.props.onClick({ stopPropagation: vi.fn() }));
  await act(async () => vi.dynamicImportSettled());
}
afterEach(() => { act(() => view?.unmount()); vi.clearAllMocks(); read.mockReset(); });

it('keeps single-click save and loads this work only when opening the marks dialog', async () => {
  read.mockResolvedValue({ groups: [group], hasMore: false });
  await act(async () => { view = create(toolbar()); });
  await click('Add mark');
  expect(saveActivityMark).toHaveBeenCalledWith({ libraryId: 3, workId: 10, itemId: 37 },
    { kind: 'audio', seconds: 3 }, expect.any(Function), 'current');
  expect(read).not.toHaveBeenCalled();
  await click('Marks in this work');
  expect(read).toHaveBeenCalledWith(3, { workId: 10 });
  expect(read).toHaveBeenCalledTimes(1);
  const link = view.root.findByProps({ className: 'mark-link' });
  await act(async () => link.props.onClick());
  expect(read).toHaveBeenCalledTimes(2);
  expect(requestActivityJump).toHaveBeenCalledWith(3, mark, 'node:10');
  expect(view.root.findAllByType('dialog')).toHaveLength(0);
});

it('dismisses the dialog on work change and ignores the pending seek', async () => {
  let finish!: (result: { groups: ActivityMarkGroup[]; hasMore: boolean }) => void;
  read.mockResolvedValueOnce({ groups: [group], hasMore: false })
    .mockImplementationOnce(() => new Promise(done => { finish = done; }));
  await act(async () => { view = create(toolbar()); });
  await click('Marks in this work');
  act(() => view.root.findByProps({ className: 'mark-link' }).props.onClick());
  act(() => view.update(toolbar(99)));
  await act(async () => finish({ groups: [group], hasMore: false }));
  expect(view.root.findAllByType('dialog')).toHaveLength(0);
  expect(requestActivityJump).not.toHaveBeenCalled();
});
