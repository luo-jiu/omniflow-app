import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import type { ActivitySummary } from '@/features/personal-activity';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { ArchiveActivity } from '../ArchiveActivity';
import { asmrWorkDetails } from '../format-archive-activity';
import { getTranslator } from '@/shared/i18n';
import AsmrArchiveViewer from './index';

const session = vi.hoisted(() => ({ capture: vi.fn(), waitForInitialRestore: vi.fn(async () => 'none') }));
const { openMenu, controlActivity, observeActivity, personal, unsubscribe, fetchPage, setFileUrl } = vi.hoisted(() => {
  const personal = new Map<number, ActivitySummary>();
  const unsubscribe = vi.fn();
  const observeActivity = vi.fn((_libraryId: number, _ids: number[], _parent: number | undefined,
    apply: (map: ReadonlyMap<number, ActivitySummary>) => void) => {
    apply(new Map(personal));
    return unsubscribe;
  });
  return {
    openMenu: vi.fn(), controlActivity: vi.fn(), observeActivity, personal, unsubscribe, setFileUrl: vi.fn(),
    fetchPage: vi.fn(async () => ({
      items: [{ id: 71, name: '长标题的 ASMR 集合', trackCount: 6, durationSeconds: 3240, viewMeta: JSON.stringify({ tag: '轻声' }) }],
      total: 1, offset: 0, hasMore: false,
    })),
  };
});
vi.mock('@/features/personal-activity/services/activity.api', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/personal-activity/services/activity.api')>(),
  activityScope: () => 'asmr-fixture',
}));
vi.mock('@/features/personal-activity/services/activity-store', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/personal-activity/services/activity-store')>(),
  observeActivity, controlActivity,
}));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu, closeMenu: vi.fn(), fallback: null }),
  ViewerContextMenu: () => null,
}));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: ({ onOk }: { onOk: () => void }) => onOk() }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => session }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), setFileUrl }) }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: async () => ({}),
  fetchArchiveCardsPage: fetchPage,
}));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({ softDeleteNodeSubtree: vi.fn() }));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Modal: () => null, Popover: () => null, Input: () => null, Spin: () => null,
  Toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({
  useViewerFileLabelBadges: (_libraryId: number, active: boolean) => ({
    containerRef: () => undefined,
    badgesByNode: new Map<number, FileLabelBadge[]>(active ? [[71, [{ id: 1, name: '待归档', color: '#FF6566' }]]] : []),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  personal.clear();
});

const renderArchive = (active = true) => <AsmrArchiveViewer
  accountScope="fixture" contentRevision={null} folderNodeId={70} libraryId={42} active={active}
  fileUrl="asmr-archive://library/42/node/70" tabId="archive"
/>;

it('shows cassette artwork and caption dots in icon view, preserving the detailed card and list layouts', async () => {
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    await act(async () => {
      viewer = TestRenderer.create(renderArchive());
    });
    for (const mode of ['卡片视图', '封面图标', '列表视图']) {
      const layoutButton = viewer.root.findAllByType('button').find(button => button.props['aria-label'] === mode)!;
      act(() => layoutButton.props.onClick());
      expect(layoutButton.props['aria-pressed']).toBe(true);
      const card = viewer.root.findByType('article');
      expect(card.props['data-file-label-node-id']).toBe(71);
      expect(card.findByType(ArchiveActivity).props.facts).toBe('6 轨 · 54 分钟');
      expect(card.findByType(ArchiveActivity).props.activity.status).toBe('none');
      expect(card.props['aria-description']).toBe('6 轨 · 54 分钟');
      if (mode === '列表视图') {
        expect(viewer.root.findByProps({ className: 'archive-position-head' }).children).toEqual(['进度']);
        expect(viewer.root.findByProps({ className: 'archive-list-head' }).findAllByType('span').at(-1)?.children)
          .toEqual(['轨数 / 时长']);
      }
      if (mode === '封面图标') {
        const preview = card.findByProps({ className: 'archive-icon-preview' });
        expect(preview.findByProps({ 'data-folder-tone': 'asmr' }).props['data-archive']).toBeUndefined();
        const caption = card.findByProps({ className: 'file-label-card-caption' });
        expect(caption.findByProps({ className: 'file-label-card-title' }).children).toEqual(['长标题的 ASMR 集合']);
        expect(caption.findAllByType('span').find(span => span.props['data-file-label-dots'] === '')?.props.title).toBe('待归档');
        expect(card.findAllByProps({ className: 'card-tag-slot' })).toHaveLength(0);
        continue;
      }
      const labels = mode === '列表视图' ? card.findByProps({ className: 'card-title-line' }) : card;
      expect(labels.findAllByType('span').find(span => span.props['data-file-label-dots'] === '')?.props.title).toBe('待归档');
      const visibleDots = card.findByProps({ className: 'card-meta' }).findAllByType('span')
        .filter(span => span.props['data-file-label-dots'] === '');
      expect(visibleDots).toHaveLength(mode === '列表视图' ? 1 : 0);
      expect(card.findAllByProps({ className: 'card-tag-slot' })).toHaveLength(0);
      expect(card.findAllByProps({ title: '轻声' })).toHaveLength(0);
    }
  } finally {
    act(() => viewer?.unmount());
  }
});

it('keeps work facts while updating personal progress after return, correction and clear', async () => {
  let viewer!: TestRenderer.ReactTestRenderer;
  const row = { workId: 71, version: 'fixture', clearVersion: 0, totalItems: 6 };
  personal.set(71, { ...row, touched: 2, itemId: 144, anchor: { kind: 'audio', index: 3, seconds: 756 } });
  const card = () => viewer.root.findByType('article');
  const status = () => card().findByType(ArchiveActivity).props.activity;
  const invoke = async (key: string) => {
    act(() => card().props.onContextMenu({}));
    const action = (openMenu.mock.lastCall?.[1] as ViewerMenuItem[]).find(item => item.key === key);
    if (!action || 'type' in action) throw new Error('Missing personal action');
    await act(async () => { await action.onClick(); });
  };
  const publish = async (summary: ActivitySummary) => {
    personal.set(71, summary);
    await act(async () => observeActivity.mock.lastCall?.[3](new Map(personal)));
  };
  try {
    await act(async () => { viewer = TestRenderer.create(renderArchive()); });
    expect(observeActivity.mock.lastCall?.slice(0, 3)).toEqual([42, [71], undefined]);
    for (const mode of ['卡片视图', '封面图标', '列表视图']) {
      act(() => viewer.root.findByProps({ 'aria-label': mode }).props.onClick());
      expect(status().primary).toBe('第 3 轨 · 12:36');
      expect(card().props['aria-description']).toContain('听过 2/6 轨 · 54 分钟');
    }
    act(() => card().props.onDoubleClick());
    expect(setFileUrl.mock.lastCall?.[3]).toBe(71);
    expect(setFileUrl.mock.lastCall?.[4].returnTarget.nodeId).toBe(70);
    await act(async () => viewer.update(renderArchive(false)));
    expect(unsubscribe).toHaveBeenCalledOnce();
    personal.set(71, { ...row, touched: 3 });
    await act(async () => viewer.update(renderArchive()));
    expect(status().primary).toBe('听过');
    expect(fetchPage).toHaveBeenCalledOnce();
    await invoke('activity-completion');
    await publish({ ...row, completed: true });
    expect(status().primary).toBe('已听完');
    expect(card().findByType(ArchiveActivity).props.facts).toBe('6 轨 · 54 分钟');
    await publish({ ...row, completed: true, completedItems: 6 });
    expect(card().findByType(ArchiveActivity).props.facts).toBe('6/6 轨 · 54 分钟');
    await invoke('activity-completion');
    await publish({ ...row, trialSeconds: 11 });
    expect(status().primary).toBe('听过');
    await publish({ ...row, trialSeconds: 11, anchor: { kind: 'audio', index: 2, seconds: 83 } });
    expect(status().primary).toBe('第 2 轨 · 01:23');
    await invoke('activity-clear');
    await vi.waitFor(() => expect(controlActivity.mock.calls).toEqual([
      [42, 'complete', 71], [42, 'uncomplete', 71], [42, 'clear', 71],
    ]));
    await publish({ ...row, clearVersion: 1 });
    expect(status().status).toBe('none');
    expect(card().props['aria-description']).toBe('6 轨 · 54 分钟');
    expect(card().findByProps({ 'data-file-label-dots': '' }).props.title).toBe('待归档');
  } finally {
    act(() => viewer?.unmount());
  }
});

it('only shows known work facts, including a short recording without zero-minute rounding', () => {
  const en = getTranslator('en-US');
  expect(asmrWorkDetails({ trackCount: 6, durationSeconds: 3240 }, en)).toBe('6 tracks · 54 minutes');
  expect(asmrWorkDetails({ trackCount: 1 }, en)).toBe('1 track');
  expect(asmrWorkDetails({ durationSeconds: 42 }, en)).toBe('42 seconds');
  expect(asmrWorkDetails({ trackCount: 0, durationSeconds: -1 }, en)).toBe('');
  expect(asmrWorkDetails({ trackCount: 1.5, durationSeconds: Infinity }, en)).toBe('');
  expect(asmrWorkDetails({}, en)).toBe('');
});
