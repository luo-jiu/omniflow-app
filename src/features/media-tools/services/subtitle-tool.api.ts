import { getFileLink } from '@/features/file-explorer/services/file.api';
import { localPreviewUrl, readLocalPreview, releaseLocalPreview } from '@/features/file-viewer/services/local-preview';
import { probeVideoTracks } from '@/features/file-viewer/services/video-tracks';
import { parseTimedText } from '@/features/file-viewer/timed-text/subtitle';
import { MAX_SUBTITLE_TOOL_BYTES, type SubtitleToolResult } from '@/shared/subtitle-tool';

export type SubtitleVideo = { name: string; url: string } | { name: string; nodeId: number };
type SubtitleAction = { operation: 'extract'; streamIndex: number }
  | { operation: 'add'; file: File; language: string };

export const videoExtensions = ['mkv', 'mp4', 'm4v', 'mov', 'webm'];
export const subtitleExtensions = ['srt', 'vtt', 'ass', 'ssa'] as const;

export function acceptsSubtitleVideo(name: string) {
  return videoExtensions.some(ext => name.toLowerCase().endsWith(`.${ext}`));
}

export async function openSubtitleVideo(file: File) {
  if (!acceptsSubtitleVideo(file.name)) throw new Error('Unsupported video');
  const path = window.electronAPI.getDroppedFilePath(file);
  if (!path) throw new Error('Local video unavailable');
  const preview = await readLocalPreview(localPreviewUrl(path));
  if (preview.type !== 'video' || !acceptsSubtitleVideo(preview.name)) {
    releaseLocalPreview(preview.url);
    throw new Error('Unsupported video');
  }
  return { name: preview.name, url: preview.url };
}

// Keep the local preview grant pinned. Library links are short-lived and must
// be resolved separately at selection and export time.
function sourceUrl(video: SubtitleVideo, libraryId: number) {
  return 'url' in video ? video.url : getFileLink(video.nodeId, libraryId, 120);
}

export async function probeSubtitleVideo(video: SubtitleVideo, libraryId: number, signal: AbortSignal) {
  const url = await sourceUrl(video, libraryId);
  signal.throwIfAborted();
  return (await probeVideoTracks(url, 'url' in video ? null : libraryId, signal)).subtitles;
}

export async function exportVideoSubtitles(video: SubtitleVideo, libraryId: number, action: SubtitleAction,
  signal: AbortSignal): Promise<SubtitleToolResult | { status: 'invalidSubtitle' }> {
  let operation: { operation: 'add'; format: typeof subtitleExtensions[number]; language: string; text: string }
    | { operation: 'extract'; streamIndex: number };
  if (action.operation === 'add') {
    const { file, language } = action;
    const format = subtitleExtensions.find(ext => file.name.toLowerCase().endsWith(`.${ext}`));
    if (!format || !file.size || file.size > MAX_SUBTITLE_TOOL_BYTES) return { status: 'invalidSubtitle' };
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      signal.throwIfAborted();
      if (text.includes('\0') || !parseTimedText(text).length) return { status: 'invalidSubtitle' };
      operation = { operation: 'add', format, language, text };
    } catch {
      signal.throwIfAborted();
      return { status: 'invalidSubtitle' };
    }
  } else operation = action;
  signal.throwIfAborted();
  const url = await sourceUrl(video, libraryId);
  signal.throwIfAborted();
  const taskId = crypto.randomUUID();
  const cancel = () => { void window.electronAPI.cancelVideoSubtitle(taskId).catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await window.electronAPI.saveVideoSubtitle({ url, fileName: video.name, libraryId, taskId, ...operation });
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
