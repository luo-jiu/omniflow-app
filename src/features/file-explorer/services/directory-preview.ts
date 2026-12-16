import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { isMediaDirectoryType, type ArchiveBuiltInType, type ArchiveFileType, type FileViewerFileType } from '@/shared/file-viewer-types';
import { buildVideoUnitSubtitleSources } from '@/features/file-viewer/utils/video-subtitle-sources';
import { fileCache } from '@/utils/fileCache';
import { isFileNodeType, isHiddenNodeName, isImageFileNode, isVideoFileNode } from '../hooks/use-repository-tree/tree-utils';
import type { NodeRespDTO } from '../hooks/use-repository-tree/types';
import { getChildrenByNodeId, getFileLink } from './file.api';

export interface DirectoryPreview {
  fileUrl: string;
  fileType: FileViewerFileType;
  tabTypeLabel: string;
  videoMediaNodeId?: number;
  videoCoverNodeId?: number;
  videoSubtitleSources?: FileViewerSubtitleSource[];
}

const archives: Record<ArchiveBuiltInType, ArchiveFileType> = {
  ASMR: 'asmr_archive', COMIC: 'comic_archive', VIDEO: 'video_archive', AUDIO: 'audio_archive', GALLERY: 'gallery_archive',
};

const folders = {
  ASMR: ['asmr', 'asmr'], COMIC: ['comic', 'comic'], GALLERY: ['gallery', 'gallery'],
  AUDIO: ['audio-folder', 'audio_archive'],
} as const;

/** Opening a folder and changing its configuration must select the same viewer and primary media. */
export function resolveDirectoryPreview(
  libraryId: number, nodeId: number, builtInType: string, archiveMode: number,
  isCurrent: () => boolean, fresh = false,
): DirectoryPreview | null | Promise<DirectoryPreview | null> {
  if (!isMediaDirectoryType(builtInType)) return null;
  const path = '://library/' + libraryId + '/node/' + nodeId;
  if (archiveMode === 1) {
    return {
      fileUrl: builtInType.toLowerCase() + '-archive' + path,
      fileType: archives[builtInType],
      tabTypeLabel: builtInType + '-ARCHIVE',
    };
  }
  if (builtInType === 'VIDEO') return loadVideoDirectory(libraryId, nodeId, isCurrent, fresh);
  const [scheme, fileType] = folders[builtInType];
  return { fileUrl: scheme + path, fileType, tabTypeLabel: builtInType };
}

async function loadVideoDirectory(libraryId: number, nodeId: number, isCurrent: () => boolean, fresh: boolean): Promise<DirectoryPreview | null> {
  const children = await getChildrenByNodeId(nodeId, libraryId) as NodeRespDTO[];
  if (!isCurrent()) return null;
  const visibleFiles = children.filter(item => isFileNodeType(item.type) && !isHiddenNodeName(item.name, item.ext));
  const video = visibleFiles.find(item => isVideoFileNode(item, { parentBuiltInType: 'VIDEO', parentArchiveMode: 0 }));
  if (!video) return null;
  let fileUrl = fresh ? null : fileCache.getLink(video.id, libraryId);
  if (!fileUrl) {
    fileUrl = await getFileLink(video.id, libraryId, 60);
    if (!fileUrl) throw new Error('Missing video link');
    if (!isCurrent()) return null;
    if (!fresh) fileCache.setLink(video.id, libraryId, fileUrl, 30);
  }
  return {
    fileUrl, fileType: 'video', tabTypeLabel: 'VIDEO', videoMediaNodeId: video.id,
    videoCoverNodeId: visibleFiles.find(isImageFileNode)?.id,
    videoSubtitleSources: buildVideoUnitSubtitleSources(children, video.id, libraryId),
  };
}
