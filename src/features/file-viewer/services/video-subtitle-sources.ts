import type { FileViewerSubtitleSource, FileViewerVideoPlaylistItem } from '@/contexts/file-viewer.context';
import { fetchNodeDetailById, getChildrenByNodeId } from '@/features/file-explorer/services/file.api';
import { queryLibraryChildFiles } from '@/features/file-labels/services/file-label-results.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  buildVideoSubtitleSources, buildVideoUnitSubtitleSources, isMatchingVideoSubtitle, videoFileStem,
  type VideoSubtitleSourceNode,
} from '../utils/video-subtitle-sources';

export async function loadSameNameVideoSubtitleSources(mediaNodeId: number, libraryId: number): Promise<FileViewerSubtitleSource[]> {
  try {
    const media = await fetchNodeDetailById(mediaNodeId);
    if (media.id !== mediaNodeId || media.libraryId !== libraryId || media.type !== 'file' || media.parentId <= 0) return [];
    const stem = videoFileStem(media);
    if (!stem) return [];
    const matches: VideoSubtitleSourceNode[] = [];
    let cursor: string | undefined;
    do {
      const page = await queryLibraryChildFiles(libraryId, media.parentId, stem, cursor);
      matches.push(...page.entries.filter(item => item.id !== mediaNodeId && isMatchingVideoSubtitle(item, stem)));
      cursor = page.nextCursor;
    } while (cursor);
    return buildVideoSubtitleSources(matches, libraryId);
  } catch (error) {
    runtimeLogger.warn('查找视频同名字幕失败', error);
    return [];
  }
}

export async function loadVideoPlaylistItemSubtitleSources(item: FileViewerVideoPlaylistItem): Promise<FileViewerSubtitleSource[]> {
  if (item.subtitleSources?.length) return item.subtitleSources;
  if (!item.subtitleCardNodeId) return loadSameNameVideoSubtitleSources(item.nodeId, item.libraryId);
  try {
    const children = await getChildrenByNodeId(item.subtitleCardNodeId, item.libraryId);
    return buildVideoUnitSubtitleSources(children, item.nodeId, item.libraryId);
  } catch (error) {
    runtimeLogger.warn('读取视频单元字幕失败', error);
    return [];
  }
}
