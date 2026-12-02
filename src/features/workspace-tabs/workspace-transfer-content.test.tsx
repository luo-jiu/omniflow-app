import { act, create } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { FileViewerContextType, FileViewerTab } from '@/contexts/file-viewer.context';
import { FileLabelTransferSessions } from '@/features/file-labels/services/file-label-transfer';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import type { FileTransferPayload } from '@/shared/workspace-file-transfer';
import { createWorkspaceTabLayout, type WorkspaceTabLayout } from './layout';
import type { WorkspaceWindows } from './WorkspaceWindowView';
import { useWorkspaceTransferContent } from './workspace-transfer-content';

vi.mock('./workspace-transfer-file', () => ({
  describeTransferFile: (tab: FileViewerTab) => ({ reason: tab.loading ? '正在编辑' : null, capture: () => ({ tab, snapshot: null }) }),
  canReceiveTransferFile: ({ tab }: { tab: FileViewerTab }, { files }: { files: FileViewerContextType }) => !files.tabs.some(item => item.id === tab.id),
  receiveTransferFile: ({ tab }: { tab: FileViewerTab }, { files }: { files: FileViewerContextType }) => { files.tabs.push(tab); },
}));
const group = { id: 'file-label:51', left: 'node:9', right: 'file-label:51', split: true, ratio: 37, focus: 'right' as const };
const tag: TagItem = { name: '封面', color: '#396', libraryId: 2, id: 51, sortOrder: 0, enabled: 1, usage: 'file_label' };
const tagState = { index: 0, locations: [{ folder: null, expanded: ['/2'], filter: '雨', scroll: 26, selected: '/2' }], pageLengths: [] };
function mount(filled: boolean) {
  const tabs: FileViewerTab[] = filled ? [{ id: 'node:9', fileName: 'note' } as FileViewerTab] : [];
  const files = { tabs, releaseTransferredTab: vi.fn(), activateTab: vi.fn() } as unknown as FileViewerContextType;
  const current = { current: createWorkspaceTabLayout(filled ? [] : ['node:1', 'node:2']) };
  if (filled) current.current.windows.main = { tabs: [group], activeId: group.id };
  const workspace = { current, change: (update: (state: WorkspaceTabLayout) => WorkspaceTabLayout) => { current.current = update(current.current); } } as WorkspaceWindows;
  const labelSessions = new FileLabelTransferSessions('scope');
  if (filled) labelSessions.register(51, () => tagState);
  const options = { account: 'user:7', libraryId: 2, files, workspace, labelSessions, labels: new Map([[51, tag]]),
    addLabel: vi.fn(), removeLabels: vi.fn(), showMain: vi.fn() };
  let api!: ReturnType<typeof useWorkspaceTransferContent>;
  function Host() { api = useWorkspaceTransferContent(options); return null; }
  const renderer = create(<Host />);
  return { api, options, current, close: () => renderer.unmount() };
}

describe('跨工作区整组交接', () => {
  it('restores both sides, ratio, focus, original group id and requested insertion slot before releasing the source', () => {
    const a = mount(true), b = mount(false);
    try {
      const offer = a.api.describe(group.id);
      expect(offer.blocked).toBeNull();
      const payload = structuredClone(offer.capture()!);
      expect(a.options.files.releaseTransferredTab).not.toHaveBeenCalled();
      expect(b.api.receive(payload, 'main', 'node:2')).toBe(true);
      expect(b.current.current.windows.main.tabs.map(tab => tab.id)).toEqual(['node:1', group.id, 'node:2']);
      expect(b.current.current.windows.main.tabs[1]).toEqual(group);
      expect(b.options.labelSessions.initial(51)).toEqual(tagState);
      expect(b.options.showMain).toHaveBeenCalledWith(true);
      expect(offer.release()).toBe(true);
      expect(a.options.files.releaseTransferredTab).toHaveBeenCalledWith('node:9');
      expect(a.options.removeLabels).toHaveBeenCalledWith([51], new Set([group.left, group.right]));
      expect(b.api.receive(payload, 'main', null)).toBe(false);
    } finally { act(() => { a.close(); b.close(); }); }
  });

  it('rejects a whole group when the second pane is invalid, either side is already open or the library differs', () => {
    const a = mount(true), b = mount(false);
    try {
      const payload = a.api.describe(group.id).capture()!;
      const invalid = structuredClone(payload);
      if (invalid.contents[1].kind === 'label') invalid.contents[1].state.index = 4;
      expect(b.api.receive(invalid, 'main', null)).toBe(false);
      expect(b.api.receive({ ...payload, libraryId: 55 }, 'main', null)).toBe(false);
      b.current.current = createWorkspaceTabLayout([group.right]);
      expect(b.api.receive(payload, 'main', null)).toBe(false);
      expect(b.options.files.tabs).toEqual([]);
      expect(b.options.addLabel).not.toHaveBeenCalled();
      a.options.files.tabs[0].loading = true;
      expect(a.api.describe(group.id).blocked).toBe('正在编辑');
      expect(a.api.describe(group.id).capture()).toBeNull();
      expect(a.options.removeLabels).not.toHaveBeenCalled();
    } finally { act(() => { a.close(); b.close(); }); }
  });

  it('refuses a stale offer if editing starts or its partner changes during the release probe', () => {
    const a = mount(true);
    try {
      const offer = a.api.describe(group.id);
      a.options.files.tabs[0].loading = true;
      expect(offer.capture()).toBeNull();
      expect(offer.release()).toBe(false);
      a.options.files.tabs[0].loading = false;
      a.current.current = createWorkspaceTabLayout([group.left, group.right]);
      expect(offer.capture()).toBeNull();
      expect(a.options.removeLabels).not.toHaveBeenCalled();
      expect(a.options.files.releaseTransferredTab).not.toHaveBeenCalled();
    } finally { act(() => a.close()); }
  });

  it('retains a pending split and leaves local root selection alone when docking in an auxiliary window', () => {
    const a = mount(true), b = mount(false);
    try {
      const paired = a.api.describe(group.id).capture()!;
      const pending: FileTransferPayload = { ...paired, group: { ...group, left: group.id, right: null, focus: 'left' }, contents: [paired.contents[1]] };
      b.current.current.windows.aux = { activeId: null, tabs: [] };
      expect(b.api.receive(pending, 'aux', null)).toBe(true);
      expect(b.current.current.windows.aux.tabs).toEqual([pending.group]);
      expect(b.current.current.windows.main.activeId).toBe('node:1');
      expect(b.options.showMain).not.toHaveBeenCalled();
    } finally { act(() => { a.close(); b.close(); }); }
  });
});
