import type { FileViewerContextType, FileViewerTab } from '@/contexts/file-viewer.context';
import { defaultViewerId, resolveViewerContribution } from '@/features/file-viewer/contributions/viewer-registry';
import type { ViewerResourceKey } from '@/features/file-viewer/session/viewer-session.types';
import { viewerSessionRegistry, viewerSessionRuntime } from '@/features/file-viewer/session/viewer-session-runtime';
import { getViewerSessionPolicy } from '@/features/file-viewer/session/viewer-session-policies';
import { queueMediaSession } from '@/features/file-viewer/services/media-activity';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { floatingVideoService } from '@/features/file-viewer/services/floating-video.service';
import { isBuiltInViewerId, resourceViewerId } from '@/shared/viewer-contribution-id';
import type { TransferredFile } from '@/shared/workspace-file-transfer';

interface Destination {
  account: string | null;
  libraryId: number;
  files: FileViewerContextType;
}
function blocked(reason: string) { return { reason, capture: (): TransferredFile | null => null }; }

// The file type stays text for CSV, while its selected built-in viewer owns the snapshot.
function transferViewerKind(tab: FileViewerTab) {
  const { selected, missingRequested } = resolveViewerContribution(tab, tab.viewerId);
  return selected && !missingRequested && isBuiltInViewerId(selected.id) ? selected.fileTypes[0] : null;
}

function matchesViewer(identity: ViewerResourceKey, kind: ViewerResourceKey['viewerKind']) {
  return (identity.viewerKind === kind || (kind === 'audio' && identity.viewerKind === 'audio_archive'))
    && resourceViewerId(identity.viewerId, identity.viewerKind) === undefined;
}

export function describeTransferFile(tab: FileViewerTab | undefined) {
  if (!tab?.libraryId || !tab.nodeId || !tab.fileType) return blocked('此页签需留在原工作区');
  const kind = transferViewerKind(tab);
  if (!kind) return blocked('扩展查看器的会话需留在原工作区');
  if (tab.loading || /^(?:blob|data):/i.test(tab.fileUrl)) return blocked('当前预览尚不能交接');
  const audio = globalAudioPlayer.getState();
  const video = floatingVideoService.getState();
  const ownsAudio = audio.libraryId === tab.libraryId && audio.tabId === tab.id;
  if (ownsAudio && audio.isPlaying) return blocked('请先暂停音频，再移动此页');
  const paused = ownsAudio && audio.src && (audio.hasStarted || audio.currentTime > 0) ? {
    src: audio.src, currentTime: audio.currentTime, sourceNodeId: audio.sourceNodeId, trackName: audio.trackName,
    ownerKey: audio.ownerKey, ownerType: audio.ownerType, thumbnailUrl: audio.thumbnailUrl,
    artist: audio.artist, album: audio.album, coverNodeId: audio.coverNodeId,
  } : undefined;
  if (paused && /^(?:blob|data):/i.test(paused.src)) return blocked('此音轨仅在原窗口可用');
  const ownsVideo = video.libraryId === tab.libraryId && video.tabId === tab.id;
  if (ownsVideo && (video.isPlaying || video.hostMode !== 'inline'))
    return blocked('请先暂停视频并收起浮窗');
  const session = viewerSessionRegistry.getTabTransferSession(tab.libraryId, tab.id);
  if (session?.blocked) return blocked(session.blocked);
  if (session ? !matchesViewer(session.identity, kind) : getViewerSessionPolicy(kind).warm === 'memory')
    return blocked('请待预览加载完成后再移动');
  return { reason: null, capture(): TransferredFile | null {
    const snapshot = session?.capture() ?? null;
    const mediaSession = paused ? globalAudioPlayer.captureMediaSession()
      : ownsVideo ? floatingVideoService.captureMediaSession() : undefined;
    return session && !snapshot ? null : { tab, snapshot, audio: paused, mediaSession };
  } };
}

export function canReceiveTransferFile(file: TransferredFile, target: Destination) {
  const { tab, snapshot, audio } = file;
  if (tab.fileName != null && typeof tab.fileName !== 'string') return false;
  const kind = transferViewerKind(tab);
  if (!kind) return false;
  if (audio) {
    const playing = globalAudioPlayer.getState();
    if (!audio.src || /^(?:blob|data):/i.test(audio.src) || !Number.isFinite(audio.currentTime)
      || playing.isPlaying || playing.hasStarted || playing.currentTime > 0) return false;
  }
  return !!target.account && tab.libraryId === target.libraryId && !!tab.nodeId && tab.id === 'node:' + tab.nodeId
    && !!tab.fileType && !!tab.fileUrl && !/^(?:blob|data):/i.test(tab.fileUrl)
    && !target.files.tabs.some(open => open.id === tab.id)
    && (!snapshot || (snapshot.identity.libraryId === target.libraryId && snapshot.identity.accountScope === target.account
      && snapshot.identity.resourceIdentity === tab.id
      && matchesViewer(snapshot.identity, kind)));
}

export function receiveTransferFile({ tab, snapshot, audio, mediaSession }: TransferredFile, { files }: Destination) {
  if (mediaSession && mediaSession.libraryId === tab.libraryId) queueMediaSession(tab.id, mediaSession);
  if (snapshot) {
    viewerSessionRuntime.prepareResource(snapshot.identity, 0);
    viewerSessionRegistry.writeSnapshot(snapshot);
  }
  if (audio) {
    const activity = mediaSession?.kind === 'audio' && mediaSession.libraryId === tab.libraryId
      && mediaSession.itemId === audio.sourceNodeId ? {
        kind: mediaSession.kind, libraryId: mediaSession.libraryId, workId: mediaSession.workId, itemId: mediaSession.itemId,
      } : undefined;
    globalAudioPlayer.ensureSource(audio.src, audio.trackName, { ...audio, tabId: tab.id, libraryId: tab.libraryId, activity });
    globalAudioPlayer.seekTo(audio.currentTime);
  }
  files.setFileUrl(tab.fileUrl, tab.fileName, tab.fileType, tab.nodeId, {
    recordRecent: false,
    viewerId: tab.viewerId ?? defaultViewerId(tab), contentRevision: tab.contentRevision,
    returnTarget: tab.returnTarget, tabTypeLabel: tab.tabTypeLabel,
    videoMediaNodeId: tab.videoMediaNodeId,
    videoCoverNodeId: tab.videoCoverNodeId,
    videoPlaylist: tab.videoPlaylist, videoSubtitleSources: tab.videoSubtitleSources, videoAutoPlay: false,
  });
}
