import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import AsmrArchiveViewer from './index';

const session = vi.hoisted(() => ({ capture: vi.fn(), waitForInitialRestore: vi.fn(async () => 'none') }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => session }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), setFileUrl: vi.fn() }) }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: async () => ({}),
  fetchArchiveCardsPage: async () => ({
    items: [{ id: 71, name: '长标题的 ASMR 集合', viewMeta: JSON.stringify({ tag: '轻声' }) }],
    total: 1, offset: 0, hasMore: false,
  }),
}));
vi.mock('@/features/tag-management/services/tag.api', () => ({ fetchTags: async () => [] }));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({ softDeleteNodeSubtree: vi.fn() }));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Modal: () => null, Popover: () => null, Input: () => null, Spin: () => null }));
vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({
  useViewerFileLabelBadges: (_libraryId: number, active: boolean) => ({
    containerRef: () => undefined,
    badgesByNode: new Map<number, FileLabelBadge[]>(active ? [[71, [{ id: 1, name: '待归档', color: '#FF6566' }]]] : []),
  }),
}));

it('shows cassette artwork and caption dots in icon view, preserving the detailed card and list layouts', async () => {
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    await act(async () => {
      viewer = TestRenderer.create(
        <AsmrArchiveViewer
          accountScope="fixture"
          contentRevision={null}
          folderNodeId={70}
          libraryId={42}
          fileUrl="asmr-archive://library/42/node/70"
          tabId="archive"
        />,
      );
    });
    for (const mode of ['卡片视图', '封面图标', '列表视图']) {
      const layoutButton = viewer.root.findAllByType('button').find(button => button.props['aria-label'] === mode)!;
      act(() => layoutButton.props.onClick());
      expect(layoutButton.props['aria-pressed']).toBe(true);
      const card = viewer.root.findByType('article');
      expect(card.props['data-file-label-node-id']).toBe(71);
      if (mode === '封面图标') {
        const preview = card.findByProps({ className: 'archive-icon-preview' });
        expect(preview.findByProps({ 'data-folder-tone': 'asmr' }).props['data-archive']).toBeUndefined();
        const caption = card.findByProps({ className: 'file-label-card-caption' });
        expect(caption.findByProps({ className: 'file-label-card-title' }).children).toEqual(['长标题的 ASMR 集合']);
        expect(caption.findAllByType('span').find(span => span.props['data-file-label-dots'] === '')?.props.title).toBe('待归档');
        expect(card.findAllByProps({ className: 'card-tag-slot' })).toHaveLength(0);
        continue;
      }
      const labels = mode === '列表视图' ? card.findByProps({ className: 'card-file-labels' }) : card;
      expect(labels.findAllByType('span').find(span => span.props['data-file-label-dots'] === '')?.props.title).toBe('待归档');
      expect(card.findByProps({ className: 'card-meta' }).findAllByProps({ 'data-file-label-dots': '' })).toHaveLength(0);
      expect(card.findByProps({ className: 'card-tag-slot' }).findAllByProps({ title: '轻声' })).toHaveLength(1);
    }
  } finally {
    act(() => viewer?.unmount());
  }
});
