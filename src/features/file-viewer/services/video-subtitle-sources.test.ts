import { beforeEach, expect, it, vi } from 'vitest';
import { loadSameNameVideoSubtitleSources, loadVideoPlaylistItemSubtitleSources } from './video-subtitle-sources';

const { detail, children, request } = vi.hoisted(() => ({
  detail: vi.fn(), children: vi.fn(), request: vi.fn(),
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: detail, getChildrenByNodeId: children,
}));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }));

const libraryId = 3;
const parentId = 20;
const videoId = 31;
const file = (id: number, name: string, ext?: string) => ({ id, libraryId, parentId, type: 'file', name, ext });
const video = file(videoId, 'Lesson.01.MP4', 'mp4');
const playlistItem = { nodeId: videoId, title: 'Lesson 1', libraryId, subtitleCardNodeId: parentId };

beforeEach(() => {
  vi.resetAllMocks();
  detail.mockResolvedValue(video);
});

it('searches the video file’s own folder across pages, keeping only matching subtitle stems', async () => {
  request.mockResolvedValueOnce({ data: {
    entries: [video, file(40, 'Lesson.010', 'srt'), file(41, 'Lesson.01', 'jpg')],
    hasMore: true, nextCursor: 'second-page',
  } });
  request.mockResolvedValueOnce({ data: {
    entries: [file(43, 'Lesson.01', '.SRT'), file(44, 'Lesson.01.VTT')], hasMore: false,
  } });

  const sources = await loadSameNameVideoSubtitleSources(videoId, libraryId);
  expect(detail.mock.calls).toEqual([[videoId]]);
  expect(children).not.toHaveBeenCalled();
  const query = { libraryId, parentId, nodeType: 'file', mode: 'children', includeCovers: false, keyword: 'Lesson.01', limit: 60 };
  expect(request.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(init.body)])).toEqual([
    ['/v1/nodes/metadata/query', 'POST', query],
    ['/v1/nodes/metadata/query', 'POST', { ...query, cursor: 'second-page' }],
  ]);
  expect(sources).toEqual([
    { id: 'library:3:43', sourceType: 'library', libraryId, nodeId: 43, fileName: 'Lesson.01.SRT', sortOrder: 0 },
    { id: 'library:3:44', sourceType: 'library', libraryId, nodeId: 44, fileName: 'Lesson.01.VTT', sortOrder: 0 },
  ]);
});

it.each([{ libraryId: 9 }, { id: 99 }, { type: 'dir' }])('ignores a mismatched source video %o', async mismatch => {
  detail.mockResolvedValue({ ...video, ...mismatch });
  await expect(loadSameNameVideoSubtitleSources(videoId, libraryId)).resolves.toEqual([]);
  expect(request).not.toHaveBeenCalled();
});

it('rejects a matching subtitle returned for another folder', async () => {
  request.mockResolvedValueOnce({ data: {
    entries: [{ ...file(50, 'Lesson.01', 'srt'), parentId: 99 }], hasMore: false,
  } });
  await expect(loadSameNameVideoSubtitleSources(videoId, libraryId)).resolves.toEqual([]);
});

it('allows opening the video when the subtitle lookup fails', async () => {
  request.mockRejectedValueOnce(new Error('offline'));
  await expect(loadSameNameVideoSubtitleSources(videoId, libraryId)).resolves.toEqual([]);
  children.mockRejectedValueOnce(new Error('offline'));
  await expect(loadVideoPlaylistItemSubtitleSources(playlistItem)).resolves.toEqual([]);
});

it('keeps independently named tracks in a single-video unit in folder order', async () => {
  children.mockResolvedValue([video, { ...file(50, 'English', 'srt'), sortOrder: 20 }, { ...file(51, '中文', 'vtt'), sortOrder: 10 }]);
  const sources = await loadVideoPlaylistItemSubtitleSources(playlistItem);
  expect(sources.map(source => source.fileName)).toEqual(['中文.vtt', 'English.srt']);
  expect(children.mock.calls).toEqual([[parentId, libraryId]]);
  expect(detail).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('limits subtitles in a multi-video unit to the selected video', async () => {
  children.mockResolvedValue([
    video, file(32, 'Lesson.02', 'mp4'), file(41, 'Lesson.02', 'srt'), file(42, 'Lesson.01', 'srt'), file(43, 'English', 'vtt'),
  ]);
  const sources = await loadVideoPlaylistItemSubtitleSources(playlistItem);
  expect(sources.map(source => source.nodeId)).toEqual([42]);
  expect(children.mock.calls).toEqual([[parentId, libraryId]]);
  expect(request).not.toHaveBeenCalled();
});
