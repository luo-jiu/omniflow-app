import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Button, Progress, Spin } from '@douyinfe/semi-ui';
import { I18nProvider } from '@/shared/i18n/react';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { listVisibleCopyTasks, readCopyTask, type CopyTask } from '../services/copy-task.api';
import CopyTaskList from './CopyTaskList';

vi.mock('../services/copy-task.api', () => ({ listVisibleCopyTasks: vi.fn(), readCopyTask: vi.fn() }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { onRelock: vi.fn() } }));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: () => null, Progress: () => null, Spin: () => null, Tag: () => null, Empty: () => null,
}));

const copy: CopyTask = {
  operationId: 'source', sourceLibraryId: 7, targetLibraryId: 8, sourceNodeId: 22, parentId: 42,
  displayName: 'sample.txt', state: 'running', totalFiles: 1, completedFiles: 0, totalBytes: 125, transferredBytes: 75,
};
let view: ReactTestRenderer;
const onShowAll = vi.fn();
async function render(operationId?: string) {
  await act(async () => {
    view = create(<I18nProvider locale="en-US">
      <CopyTaskList operationId={operationId} libraryId={7} targetLibraryId={8} onShowAll={onShowAll} />
    </I18nProvider>);
  });
  return view.root;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('document', { hidden: false });
});
afterEach(() => {
  act(() => view.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it('summarizes only visible tasks for this library and removes rows while rechecking access', async () => {
  vi.mocked(listVisibleCopyTasks).mockResolvedValue([
    copy, { ...copy, sourceLibraryId: 8, targetLibraryId: 7, operationId: 'target', state: 'failed',
      transferredBytes: 0, errorMessage: 'Name conflict' },
    { ...copy, operationId: 'elsewhere', sourceLibraryId: 9 },
  ]);
  const root = await render();
  expect(root.findByType('b').children).toEqual(['2 tasks']);
  expect(root.findAllByType(Progress).map(el => el.props.percent)).toEqual([60, 0]);
  expect(root.findByProps({ className: 'error' }).children).toEqual(['Name conflict']);
  act(() => { window.dispatchEvent(new Event(LIBRARY_ACCESS_RECHECK_EVENT)); });
  expect(root.findAllByType('article')).toHaveLength(0);
  expect(root.findByType(Spin)).toBeDefined();
  expect(listVisibleCopyTasks).toHaveBeenCalledOnce();
});

it('keeps the single-receipt action and does not infer progress before the source size is known', async () => {
  vi.mocked(readCopyTask).mockResolvedValue({ ...copy, displayName: '', totalBytes: 0, transferredBytes: 0 });
  const root = await render(copy.operationId);
  expect(readCopyTask).toHaveBeenCalledWith(copy.operationId, 7, 8);
  expect(root.findAllByType(Progress)).toHaveLength(0);
  expect(root.findByProps({ className: 'metrics' }).children).toEqual(['Checking the source files…']);
  act(() => root.findByType(Button).props.onClick());
  expect(onShowAll).toHaveBeenCalledOnce();
});
