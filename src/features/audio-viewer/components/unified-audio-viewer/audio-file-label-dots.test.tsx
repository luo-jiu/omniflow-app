import TestRenderer, { act } from 'react-test-renderer';
import { afterAll, expect, it, vi } from 'vitest';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import UnifiedAudioViewer from './index';

const mocks = vi.hoisted(() => {
  vi.stubGlobal('Audio', class extends EventTarget {});
  return {
    fileLabels: vi.fn(),
    setViewport: vi.fn(),
    session: { capture: vi.fn(), notifyRetentionChanged: vi.fn() },
  };
});

vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({
  useViewerFileLabelBadges: mocks.fileLabels.mockImplementation(() => ({
    containerRef: mocks.setViewport,
    badgesByNode: new Map<number, FileLabelBadge[]>([[12, [{ id: 1, name: '待整理', color: '#FF6566' }]]]),
  })),
}));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => mocks.session }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchArchiveCardsPage: async () => ({
    items: [{ id: 12, mediaNodeId: 22, name: '这是一首名称很长的归档歌曲', durationSeconds: 120 }],
    total: 1, offset: 0, hasMore: false,
  }),
  getChildrenByNodeId: async () => [{ id: 22, name: '歌曲', ext: 'mp3', type: 'file' }],
  getFileLink: async () => '',
}));
vi.mock('@douyinfe/semi-ui', () => ({ Button: () => null, Popover: () => null, Spin: () => null }));
vi.mock('@douyinfe/semi-icons', () => ({
  IconMore: () => null,
  IconMusic: () => null,
  IconPause: () => null,
  IconPlay: () => null,
  IconSort: () => null,
}));

afterAll(() => vi.unstubAllGlobals());

it('places file labels between name and album only for archive song rows', async () => {
  const render = (kind: 'archive' | 'folder') => (
    <UnifiedAudioViewer
      accountScope={null}
      contentRevision={null}
      folderNodeId={12}
      libraryId={3}
      fileUrl={`audio-${kind}://library/3/node/12`}
      tabId="audio-label-dots"
    />
  );
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    await act(async () => { viewer = TestRenderer.create(render('archive')); });
    expect(mocks.fileLabels).toHaveBeenLastCalledWith(3, true);
    const row = viewer.root.findByProps({ role: 'listitem' });
    expect(row.props['data-file-label-node-id']).toBe(12);
    const dotColumn = row.findByProps({ className: 'song-labels' });
    const children = row.children;
    expect(children[children.indexOf(dotColumn) - 1]).toMatchObject({ props: { className: 'song-primary' } });
    expect(children[children.indexOf(dotColumn) + 1]).toMatchObject({ props: { className: 'song-album' } });
    expect(dotColumn.findAllByProps({ title: '待整理' })).not.toHaveLength(0);
    const header = viewer.root.findByProps({ className: 'song-list-header' });
    expect(header.children[3]).toMatchObject({ children: [] });

    await act(async () => { viewer.update(render('folder')); });
    expect(mocks.fileLabels).toHaveBeenLastCalledWith(3, false);
    expect(viewer.root.findAllByProps({ className: 'song-labels' })).toHaveLength(0);
    expect(viewer.root.findByProps({ role: 'listitem' }).props['data-file-label-node-id']).toBeUndefined();
  } finally {
    act(() => viewer?.unmount());
  }
});
