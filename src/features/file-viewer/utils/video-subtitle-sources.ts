import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import { buildFileFullName, splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';

export interface VideoSubtitleSourceNode {
  id: number;
  name?: string;
  type?: string;
  ext?: string;
  mimeType?: string;
  sortOrder?: number;
  sort_order?: number;
}

const VIDEO_SUBTITLE_EXTENSIONS = new Set(['lrc', 'srt', 'vtt', 'ass', 'ssa', 'qrc']);

export function normalizeVideoSubtitleExtension(ext?: string): string {
  return String(ext || '').trim().toLowerCase().replace(/^\./, '');
}

export function getVideoSubtitleNodeSortOrder(item: VideoSubtitleSourceNode): number {
  const value = Number(item.sortOrder ?? item.sort_order ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export function isVideoSubtitleSourceNode(item: VideoSubtitleSourceNode): boolean {
  if (item.type !== 'file' || !item.name?.trim() || item.name.trim().startsWith('.')) return false;
  const ext = normalizeVideoSubtitleExtension(item.ext || splitFileBaseNameAndExt(item.name).ext);
  if (VIDEO_SUBTITLE_EXTENSIONS.has(ext)) return true;
  const fullName = buildFileFullName(String(item.name || ''), item.ext).toLowerCase();
  return ext === 'xml' && fullName.endsWith('.qrc.xml');
}

export function videoFileStem(item: VideoSubtitleSourceNode): string {
  const fullName = buildFileFullName(item.name ?? '', item.ext).trim();
  return splitFileBaseNameAndExt(fullName).name;
}

export function isMatchingVideoSubtitle(item: VideoSubtitleSourceNode, videoStem: string): boolean {
  if (!isVideoSubtitleSourceNode(item)) return false;
  const fullName = buildFileFullName(item.name ?? '', item.ext).trim();
  const stem = fullName.toLowerCase().endsWith('.qrc.xml')
    ? fullName.slice(0, -'.qrc.xml'.length) : videoFileStem(item);
  return stem.toLowerCase() === videoStem.toLowerCase();
}

function compareVideoSubtitleSourceNodes(
  left: VideoSubtitleSourceNode,
  right: VideoSubtitleSourceNode,
): number {
  const orderDiff = getVideoSubtitleNodeSortOrder(left) - getVideoSubtitleNodeSortOrder(right);
  if (orderDiff !== 0) return orderDiff;
  return Number(left.id || 0) - Number(right.id || 0);
}

function toVideoSubtitleSource(
  item: VideoSubtitleSourceNode,
  libraryId: number,
): FileViewerSubtitleSource | null {
  if (!item.id || item.id <= 0 || !libraryId) return null;
  return {
    id: `library:${libraryId}:${item.id}`,
    sourceType: 'library',
    fileName: buildFileFullName(String(item.name || '字幕'), item.ext),
    nodeId: item.id,
    libraryId,
    sortOrder: getVideoSubtitleNodeSortOrder(item),
  };
}

export function buildVideoSubtitleSources(
  items: VideoSubtitleSourceNode[],
  libraryId: number,
): FileViewerSubtitleSource[] {
  return items
    .filter(isVideoSubtitleSourceNode)
    .sort(compareVideoSubtitleSourceNodes)
    .map(item => toVideoSubtitleSource(item, libraryId))
    .filter((item): item is FileViewerSubtitleSource => Boolean(item));
}

export function buildVideoUnitSubtitleSources(children: VideoSubtitleSourceNode[], mediaId: number, libraryId: number) {
  const media = children.find(item => item.id === mediaId);
  if (!media) return [];
  const hasOtherVideo = children.some(item => item.id !== mediaId && item.type === 'file'
    && !item.name?.startsWith('.') && resolveNodeFileIdentity({ ...item, parentBuiltInType: 'VIDEO' }).previewKind === 'video');
  const stem = videoFileStem(media);
  return buildVideoSubtitleSources(hasOtherVideo ? children.filter(item => isMatchingVideoSubtitle(item, stem)) : children, libraryId);
}
