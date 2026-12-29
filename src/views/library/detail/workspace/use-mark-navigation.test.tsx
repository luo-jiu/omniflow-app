import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import type { DirectorySidebarHandle } from '@/features/file-explorer';
import { marksId } from '@/features/library-workspace/panel-tabs';
import type { ActivityMark } from '@/features/personal-activity';
import { useMarkNavigation } from './use-mark-navigation';

const mark: ActivityMark = { id: 9, workId: 21, itemId: 25, version: 'v1', revision: 3, anchor: { kind: 'video', seconds: 71 } };

function setup() {
  const cancel = vi.fn();
  const prepare = vi.fn(() => cancel);
  const route = vi.fn(() => 'aux');
  const open = vi.fn(async () => {});
  const returnToPanel = vi.fn();
  const activate = vi.fn();
  const sidebar = { current: { openNodePreviewById: vi.fn<DirectorySidebarHandle['openNodePreviewById']>() } };
  let navigation!: ReturnType<typeof useMarkNavigation>;
  function Probe({ files = [] }: { files?: FileViewerTab[] }) {
    navigation = useMarkNavigation('main', 'scope', [marksId, 'node:25', 'node:21'], files, sidebar,
      route, returnToPanel, open, activate);
    return null;
  }
  let view!: ReturnType<typeof create>;
  act(() => { view = create(<Probe />); });
  return { view, sidebar: sidebar.current.openNodePreviewById, prepare, cancel, route, open, activate, returnToPanel,
    go: (item = mark, builtInType?: string) => navigation.open(item, () => true, prepare, builtInType),
    back: () => navigation.back('node:25', 'aux'),
    update: (files: FileViewerTab[]) => act(() => view.update(<Probe files={files} />)) };
}

it('opens a mixed gallery for a video mark so its image marks remain reachable', async () => {
  const probe = setup();
  probe.sidebar.mockImplementation(async (id, _valid, open) => open?.('gallery', 'Photos', 'gallery', id));
  await act(async () => { expect(await probe.go(mark, 'GALLERY')).toBe(true); });
  expect(probe.open).toHaveBeenCalledWith('gallery', 'Photos', 'gallery', mark.workId,
    expect.objectContaining({ viewerId: 'omniflow.viewer.gallery', videoAutoPlay: false }), 'main');
  act(() => probe.view.unmount());
});

it('opens the exact video instead of the folder default, without autoplay, and returns through the owning window', async () => {
  const probe = setup();
  probe.sidebar.mockImplementation(async (id, valid, open) => {
    expect(valid()).toBe(true);
    expect(probe.prepare).not.toHaveBeenCalled();
    open?.('fresh', 'Part 3', 'video', id);
  });
  await act(async () => { expect(await probe.go()).toBe(true); });
  expect(probe.prepare).toHaveBeenCalledWith('node:25');
  expect(probe.sidebar).toHaveBeenCalledWith(25, expect.any(Function), expect.any(Function), 'recent');
  expect(probe.open).toHaveBeenCalledWith('fresh', 'Part 3', 'video', 25, {
    viewerId: 'omniflow.viewer.video', videoAutoPlay: false, recordRecent: false,
  }, 'main');
  act(() => probe.back()!());
  expect(probe.cancel).toHaveBeenCalledOnce();
  expect(probe.returnToPanel).toHaveBeenCalledWith('aux');
  act(() => probe.view.unmount());
});

it('reuses an existing ASMR viewer and never publishes a jump for an incompatible original', async () => {
  const probe = setup();
  probe.update([{ id: 'node:21', fileType: 'asmr', fileUrl: 'work', nodeId: 21, libraryId: 3,
    loading: false, fileName: 'Night', contentRevision: null }]);
  probe.sidebar.mockImplementation(async (id, _valid, open) => open?.('work', 'Night', 'asmr', id));
  await act(async () => { expect(await probe.go()).toBe(false); });
  expect(probe.prepare).not.toHaveBeenCalled();
  await act(async () => { expect(await probe.go({ ...mark, anchor: { kind: 'audio', seconds: 1 } })).toBe(true); });
  expect(probe.activate).toHaveBeenCalledWith('node:21', 'aux');
  expect(probe.open).not.toHaveBeenCalled();
  act(() => probe.view.unmount());
  expect(probe.cancel).toHaveBeenCalledOnce();
});
