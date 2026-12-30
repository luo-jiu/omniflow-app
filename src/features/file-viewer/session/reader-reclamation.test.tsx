import { useMemo } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { FileTabViewer } from '../components/file-dispatcher/FileTabViewer';
import { useReadingActivity } from '../hooks/useReadingActivity';
import { useRetainedViewers } from './use-retained-viewers';
import { useViewerSession } from './useViewerSession';
import { viewerSessionColdStore } from './viewer-session-cold-store';
import { createViewerResourceKey } from './viewer-session-identity';
import { viewerSessionRegistry, viewerSessionRuntime } from './viewer-session-runtime';

const api = vi.hoisted(() => ({
  load: vi.fn(), locate: vi.fn(), restart: vi.fn(), restore: vi.fn(), reclaimed: vi.fn(),
  jump: vi.fn(), consume: vi.fn(), refresh: vi.fn(), update: vi.fn(),
}));
vi.mock('@/features/tab-memory-saver/preferences', () => ({ useFileMemorySaver: () => ({ mode: 'maximum' }) }));
vi.mock('@/service/workspace-tab-windows', () => ({ isSystemMemoryLow: () => false }));
vi.mock('@/components/ui/theme-foundation', () => ({ ThemeButton: 'button' }));
vi.mock('../services/floating-video.service', () => ({ floatingVideoService: {} }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: api.refresh }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));
vi.mock('@/features/personal-activity', () => ({
  loadActivitySummary: api.load, useActivityJump: api.jump, consumeActivityJump: api.consume,
}));
vi.mock('@/features/personal-activity/services/changes', () => ({ subscribeActivity: () => () => {} }));
vi.mock('../components/file-dispatcher/index', () => ({ default: Reader }));

const accountScope = 'user:17';
const visible = new Set(['node:19']);
const hidden = new Set<string>();
let renderer: ReactTestRenderer | undefined;
let tab: FileViewerTab;

function Reader({ active, loading, fileType, reloadToken, contentRevision }: FileViewerTab & { active: boolean }) {
  return loading ? null : <MountedReader {...{ active, fileType, reloadToken, contentRevision }} />;
}

function MountedReader({ active, fileType, reloadToken = 0, contentRevision }:
  Pick<FileViewerTab, 'fileType' | 'reloadToken' | 'contentRevision'> & { active: boolean }) {
  const adapter = useMemo(() => ({
    capture: () => ({ page: 48 }), restore: api.restore, getPinReasons: () => [],
    estimateSnapshotBytes: () => 32, suspend: () => {}, resume: () => {},
  }), []);
  const { waitForInitialRestore } = useViewerSession({
    accountScope, libraryId: 7, nodeId: 19, tabId: 'node:19', viewerKind: fileType!, active,
    adapter, schemaVersion: 1, contentRevision, reloadToken,
  });
  useReadingActivity({
    accountScope, libraryId: 7, workId: 19, itemId: fileType === 'gallery' ? null : 19,
    generation: reloadToken, active, ready: true, waitForInitialRestore,
    pageKey: 48, viewport: () => null, read: () => undefined, locate: api.locate,
    restartComic: fileType === 'comic' ? api.restart : undefined,
  });
  return null;
}

function Workspace({ tabs, active }: { tabs: FileViewerTab[]; active: boolean }) {
  const mounted = useRetainedViewers(tabs, active ? visible : hidden, api.reclaimed);
  return <>{mounted.map(current => (
    <FileTabViewer key={current.id + ':' + current.reloadToken} accountScope={accountScope}
      tab={current} active={active} selectViewer={vi.fn()} updateFileTabResource={api.update} />
  ))}</>;
}

async function show(active: boolean, tabs = [tab]) {
  await act(async () => {
    const tree = <Workspace active={active} tabs={tabs} />;
    if (renderer) renderer.update(tree);
    else renderer = create(tree);
  });
}

async function reclaim() {
  await show(true);
  await show(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
  expect(api.reclaimed).toHaveBeenCalledWith(tab);
  expect(viewerSessionRegistry.getState().liveInstanceCount).toBe(0);
  api.load.mockClear();
  api.locate.mockClear();
  const anchor = tab.fileType === 'text' ? { kind: 'text', line: 2 }
    : { kind: tab.fileType === 'gallery' ? 'image' : tab.fileType, page: 2 };
  api.load.mockResolvedValue({ workId: 19, itemId: tab.fileType === 'gallery' || tab.fileType === 'comic' ? 22 : 19, anchor });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
  viewerSessionRuntime.start();
  vi.spyOn(viewerSessionColdStore, 'readSnapshot').mockResolvedValue(null);
  vi.spyOn(viewerSessionColdStore, 'deleteResources').mockResolvedValue();
  tab = { id: 'node:19', libraryId: 7, nodeId: 19, fileType: 'pdf', fileName: 'sample.pdf',
    fileUrl: 'fixture:sample', loading: false, contentRevision: 'v1', reloadToken: 0 };
  api.load.mockResolvedValue(undefined);
  api.locate.mockReturnValue('located');
});
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  viewerSessionRuntime.dispose();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.useRealTimers();
});

it.each(['comic', 'gallery', 'pdf', 'text'] as const)('keeps the %s session on wake despite an older personal position', async kind => {
  tab.fileType = kind;
  await reclaim();
  await show(true);
  expect(api.restore).toHaveBeenCalledWith({ page: 48 });
  expect(api.locate).not.toHaveBeenCalled();
  expect(api.load).not.toHaveBeenCalled();
  expect(api.restart).not.toHaveBeenCalled();
});

it('honors an explicit mark even when waking the same tab', async () => {
  await reclaim();
  const mark = { workId: 19, itemId: 19, anchor: { kind: 'pdf', page: 7 } };
  api.jump.mockReturnValue(mark);
  api.consume.mockImplementation(() => api.jump.mockReturnValue(undefined));
  await show(true);
  expect(api.locate).toHaveBeenCalledWith(19, mark.anchor, true);
  expect(api.consume).toHaveBeenCalledWith(mark);
});

it('keeps the wake decision through renewal of a signed URL that expired while asleep', async () => {
  const expires = Math.floor(Date.now() / 1000) + 60;
  tab.fileUrl = 'https://files.invalid/fixture?Signature=a&AWSAccessKeyId=b&Expires=' + expires;
  api.refresh.mockResolvedValue('https://files.invalid/renewed');
  await reclaim();
  await show(true);
  expect(api.refresh).toHaveBeenCalledOnce();
  const update = api.update.mock.lastCall![1];
  await show(true, [{ ...tab, fileUrl: update.fileUrl }]);
  expect(api.restore).toHaveBeenCalledWith({ page: 48 });
  expect(api.load).not.toHaveBeenCalled();
  expect(api.locate).not.toHaveBeenCalled();
});

it.each(['close', 'reload', 'revision', 'eviction'])('checks personal progress after %s', async action => {
  await reclaim();
  if (action === 'close') {
    await show(false, []);
    tab = { ...tab };
  } else if (action === 'reload') tab = { ...tab, reloadToken: 1 };
  else if (action === 'revision') tab = { ...tab, contentRevision: 'v2' };
  else viewerSessionRegistry.invalidateSnapshot(createViewerResourceKey({ accountScope, libraryId: 7, nodeId: 19, viewerKind: 'pdf' })!);
  await show(true);
  expect(api.locate).toHaveBeenCalledWith(19, { kind: 'pdf', page: 2 }, false);
});
