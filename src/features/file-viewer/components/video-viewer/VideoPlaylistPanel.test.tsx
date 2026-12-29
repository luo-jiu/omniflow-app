import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FileViewerVideoPlaylist } from '@/contexts/file-viewer.context';
import { queryActivity } from '@/features/personal-activity/services/activity.api';
import { changedActivity } from '@/features/personal-activity/services/activity-store';
import { invalidate } from '@/features/personal-activity/services/activity-cache';
import { I18nProvider } from '@/shared/i18n/react';
import { VideoPlaylistPanel } from './VideoPlaylistPanel';

vi.mock('@/features/personal-activity/services/activity.api', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/personal-activity/services/activity.api')>(),
  activityScope: (libraryId: number) => 'account/' + libraryId,
  queryActivity: vi.fn(),
}));

const playlist: FileViewerVideoPlaylist = {
  id: 'series', title: 'Series', source: { kind: 'video_archive_collection', libraryId: 3, nodeId: 77 },
  items: [25, 22, 23, 24].map(nodeId => ({ libraryId: 3, nodeId, subtitleCardNodeId: nodeId + 100, title: 'EP ' + nodeId })),
};
const page = {
  enabled: true, generation: 0, summaries: [
    { workId: 22, version: 'a', clearVersion: 0, completed: true },
    { workId: 23, version: 'b', clearVersion: 0, trialSeconds: 5 },
    { workId: 25, version: 'c', clearVersion: 0, anchor: { kind: 'video' as const, seconds: 413 } },
  ],
};
const props = { libraryId: 3, currentId: 22, formatTime: String, onSelect: vi.fn(), onContextMenu: vi.fn(), loadingMore: false };
let view: ReactTestRenderer;
const labels = () => view.root.findAllByProps({ className: 'playlist-panel-progress' }).map(row => row.children.join(''));

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.mocked(queryActivity).mockReset().mockResolvedValue(page);
});
afterEach(() => {
  act(() => view.unmount());
  invalidate('account/3');
  vi.unstubAllGlobals();
});

it('batches by file ID under the collection and refreshes on clear without changing row order', async () => {
  await act(async () => {
    view = create(<VideoPlaylistPanel {...props} playlist={playlist} active />);
  });
  expect(vi.mocked(queryActivity).mock.calls).toEqual([[3, [25, 22, 23, 24], 77, 'account/3']]);
  expect(labels()).toEqual(['看到 06:53', '已看完', '试看过', '']);
  expect(view.root.findByProps({ 'aria-current': true }).props.title).toBe('EP 22');
  vi.mocked(queryActivity).mockResolvedValueOnce({ ...page, summaries: [] });
  await act(async () => changedActivity('account/3', 77, 'clear'));
  expect(labels()).toEqual(['', '', '', '']);
});

it('skips inactive, unscoped and cross-library rows and loads only a nearby page in a long playlist', async () => {
  const episodes = Array.from({ length: 200 }, (_, n) => ({ nodeId: 22 + n, libraryId: 3, title: String(n) }));
  const series = { ...playlist, items: [{ ...episodes[0], libraryId: 8 }, ...episodes] };
  await act(async () => {
    view = create(<VideoPlaylistPanel {...props} playlist={series} active={false} />);
  });
  await act(async () => view.update(<VideoPlaylistPanel {...props} playlist={{ ...series, source: null }} active />));
  expect(queryActivity).not.toHaveBeenCalled();
  expect(labels()).toEqual([]);
  await act(async () => view.update(
    <I18nProvider locale="en-US"><VideoPlaylistPanel {...props} playlist={series} active /></I18nProvider>,
  ));
  expect(vi.mocked(queryActivity).mock.calls).toEqual([[3, episodes.slice(0, 48).map(item => item.nodeId), 77, 'account/3']]);
  expect(labels().slice(0, 5)).toEqual(['', 'Finished watching', 'Previewed', '', 'Watched to 06:53']);
});
