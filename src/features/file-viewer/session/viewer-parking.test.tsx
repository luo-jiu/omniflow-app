import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { useRetainedViewers } from './use-retained-viewers';
import { useViewerSession } from './useViewerSession';
import { ViewerParking, ViewerParkingContext } from './viewer-parking';
import { viewerSessionColdStore } from './viewer-session-cold-store';
import { createViewerResourceKey } from './viewer-session-identity';
import { viewerSessionRegistry, viewerSessionRuntime } from './viewer-session-runtime';
import type { ViewerSessionAdapter, ViewerSessionSnapshot } from './viewer-session.types';

vi.mock('@/features/tab-memory-saver/preferences', () => ({ useFileMemorySaver: () => ({ mode: 'maximum' }) }));
vi.mock('@/service/workspace-tab-windows', () => ({ isSystemMemoryLow: () => false }));

const options = {
  accountScope: 'user:17', libraryId: 7, nodeId: 19, tabId: 'node:19', viewerKind: 'pdf' as const,
  schemaVersion: 1, contentRevision: null, reloadToken: 0,
};
const tabs: FileViewerTab[] = [{
  id: options.tabId, fileType: 'pdf', fileName: 'sample.pdf', nodeId: 19, libraryId: 7,
  fileUrl: 'https://example.test/sample.pdf', loading: false, contentRevision: null,
}];
const identity = createViewerResourceKey(options)!;
const visible = new Set([options.tabId]);
const hidden = new Set<string>();
let renderer: TestRenderer.ReactTestRenderer | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  viewerSessionRuntime.start();
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  viewerSessionRuntime.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('keeps a late cold reading position through parking, reclamation, cleanup and a warm remount', async () => {
  let complete!: (value: ViewerSessionSnapshot) => void;
  const cold = new Promise<ViewerSessionSnapshot>(resolve => { complete = resolve; });
  const read = vi.spyOn(viewerSessionColdStore, 'readSnapshot').mockReturnValue(cold);
  const restored = vi.fn();
  const reclaimed = vi.fn();
  function Reader({ active }: { active: boolean }) {
    const page = useRef(1);
    const adapter = useMemo<ViewerSessionAdapter<{ currentPage: number }>>(() => ({
      capture: () => ({ currentPage: page.current }),
      restore: snapshot => { page.current = snapshot.currentPage; restored(page.current); },
      getPinReasons: () => [], estimateSnapshotBytes: () => 32,
      suspend: () => {}, resume: () => {},
    }), []);
    useViewerSession({ ...options, adapter, active });
    return null;
  }
  function Surface({ active }: { active: boolean }) {
    const [parking] = useState(() => new ViewerParking());
    useLayoutEffect(() => parking.setParked(!active), [active, parking]);
    return <ViewerParkingContext.Provider value={parking}><Reader active={active} /></ViewerParkingContext.Provider>;
  }
  function Workspace({ active }: { active: boolean }) {
    const mounted = useRetainedViewers(tabs, active ? visible : hidden, reclaimed);
    return mounted.length ? <Surface active={active} /> : null;
  }

  await act(async () => { renderer = TestRenderer.create(<Workspace active />); });
  await act(async () => { renderer!.update(<Workspace active={false} />); });
  await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
  expect(reclaimed).not.toHaveBeenCalled();
  expect(viewerSessionRegistry.getState().liveInstanceCount).toBe(1);
  await act(async () => {
    complete({ identity, schemaVersion: 1, contentRevision: null, savedAt: 100, payload: { currentPage: 48 } });
  });
  expect(restored).toHaveBeenCalledWith(48);
  expect(reclaimed).toHaveBeenCalledOnce();
  expect(viewerSessionRegistry.getState().liveInstanceCount).toBe(0);
  expect(viewerSessionRegistry.readSnapshot(identity)?.payload).toEqual({ currentPage: 48 });
  await act(async () => { renderer!.update(<Workspace active />); });
  expect(read).toHaveBeenCalledOnce();
  expect(restored.mock.calls).toEqual([[48], [48]]);
});

it('keeps a warm restore bound in a hidden pane until the live reader is visible again', async () => {
  const parking = new ViewerParking();
  parking.setParked(true);
  viewerSessionRegistry.writeSnapshot({
    identity, schemaVersion: 1, contentRevision: null, savedAt: 100, payload: { currentPage: 48 },
  });
  // The viewer only applies its pending scroll anchor when the viewport regains layout.
  let measuredPage = 1;
  const adapter: ViewerSessionAdapter<{ currentPage: number }> = {
    capture: () => ({ currentPage: measuredPage }), restore: vi.fn(),
    getPinReasons: () => [], estimateSnapshotBytes: () => 32,
    suspend: () => {}, resume: () => {},
  };
  function Reader({ active }: { active: boolean }) {
    useViewerSession({ ...options, adapter, active });
    return null;
  }
  const render = (active: boolean) => (
    <ViewerParkingContext.Provider value={parking}><Reader active={active} /></ViewerParkingContext.Provider>
  );
  await act(async () => { renderer = TestRenderer.create(render(false)); });
  expect(adapter.restore).toHaveBeenCalledWith({ currentPage: 48 });
  expect(viewerSessionRegistry.readSnapshot(identity)?.payload).toEqual({ currentPage: 48 });
  parking.setParked(false);
  await act(async () => { renderer!.update(render(true)); });
  measuredPage = 79;
  parking.setParked(true);
  measuredPage = 1;
  await act(async () => { renderer!.update(render(false)); });
  expect(viewerSessionRegistry.readSnapshot(identity)?.payload).toEqual({ currentPage: 79 });
});
