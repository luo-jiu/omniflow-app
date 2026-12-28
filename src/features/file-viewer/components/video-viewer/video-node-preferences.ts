import { API_CONFIG } from '@/config/api';
import { fetchNodeDetailById, updateNodeConfig, type NodeDetailDTO } from '@/features/file-explorer/services/file.api';
import { createUserViewerAccountScope } from '@/features/file-viewer/session/viewer-session-identity';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { auth } from '@/utils/auth';
import type { VideoPlaybackProgress } from './video-viewer-session';

const VIEWER_STATE = '__omniflowViewerStateV1';
const LEGACY_VIEWER_STATE = '__omniflow_viewer_state_v1';

type JsonObject = Record<string, unknown>;
export interface VideoSubtitlePreferencePatch {
  sourceNodeId?: number | null;
  embeddedTrackIndex?: number | null;
  enabled?: boolean;
  fontSize?: number;
  bottomOffset?: number;
}

interface VideoStateChange {
  progress?: VideoPlaybackProgress;
  subtitles?: VideoSubtitlePreferencePatch;
  removeSourceIf?: number;
}

export interface VideoNodeOwner {
  accountScope: string;
  backend: string;
  libraryId: number;
  nodeId: number;
}

export function videoNodeOwner(accountScope: string | null, libraryId: number | null, nodeId?: number | null): VideoNodeOwner | null {
  return accountScope && libraryId && nodeId ? { accountScope, libraryId, nodeId, backend: API_CONFIG.BASE_URL } : null;
}

function object(value: unknown): JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as JsonObject : {};
}

function parseMeta(raw: string | null | undefined): JsonObject {
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid video node metadata');
  return parsed as JsonObject;
}

function videoState(meta: JsonObject) {
  const viewer = { ...object(meta[LEGACY_VIEWER_STATE]), ...object(meta[VIEWER_STATE]) };
  const video = { ...object(viewer.video_player), ...object(viewer.videoPlayer) };
  return { viewer, video };
}

export function readVideoPlayerState(raw: string | null | undefined) {
  return videoState(parseMeta(raw)).video;
}

export function readSubtitlePreferences(raw: string | null | undefined) {
  return object(readVideoPlayerState(raw).subtitles);
}

export function mergeVideoStateChange(raw: string | null | undefined, change: VideoStateChange): string | undefined {
  const meta = parseMeta(raw);
  const { viewer, video } = videoState(meta);
  const before = JSON.stringify(video);
  if (change.progress) Object.assign(video, change.progress);
  if (change.subtitles) {
    const subtitles = { ...object(video.subtitles) };
    if (change.removeSourceIf !== undefined && subtitles.sourceNodeId !== change.removeSourceIf) return;
    Object.assign(subtitles, change.subtitles);
    if (subtitles.sourceNodeId === null) delete subtitles.sourceNodeId;
    if (subtitles.embeddedTrackIndex === null) delete subtitles.embeddedTrackIndex;
    if (Object.keys(subtitles).length) video.subtitles = subtitles;
    else delete video.subtitles;
  }
  if (JSON.stringify(video) === before) return;
  delete viewer.video_player;
  delete meta[LEGACY_VIEWER_STATE];
  return JSON.stringify({ ...meta, [VIEWER_STATE]: { ...viewer, videoPlayer: video } });
}

function assertOwner(owner: VideoNodeOwner) {
  if (owner.backend !== API_CONFIG.BASE_URL || owner.accountScope !== createUserViewerAccountScope(Number(auth.getUserInfo()?.id))) {
    throw new Error('Video viewer account or server changed');
  }
}

const writes = new Map<string, Promise<void>>();
const reads = new Map<string, Promise<NodeDetailDTO>>();

async function readNode(owner: VideoNodeOwner) {
  assertOwner(owner);
  const node = await fetchNodeDetailById(owner.nodeId);
  assertOwner(owner);
  if (node.libraryId !== owner.libraryId || node.id !== owner.nodeId) throw new Error('Video node scope changed');
  return node;
}

/** An immediate reopen waits for the previous edit; progress and subtitles can share the opening read. */
export function readVideoNode(owner: VideoNodeOwner): Promise<NodeDetailDTO> {
  const key = JSON.stringify(owner);
  const existing = reads.get(key);
  if (existing) return existing;
  const pending = Promise.resolve(writes.get(key)).catch(() => {}).then(() => readNode(owner));
  reads.set(key, pending);
  const release = () => { if (reads.get(key) === pending) reads.delete(key); };
  void pending.then(release, release);
  return pending;
}

export function changeVideoNode(owner: VideoNodeOwner, change: VideoStateChange): Promise<void> {
  const key = JSON.stringify(owner);
  reads.delete(key);
  const request = Promise.resolve(writes.get(key)).catch(() => {}).then(async () => {
    for (let attempt = 0; ; attempt++) {
      const node = await readNode(owner);
      if (!node.updatedAt || (change.subtitles && node.type !== 'file')) throw new Error('Cannot verify video node version');
      const viewMeta = mergeVideoStateChange(node.viewMeta, change);
      if (viewMeta === undefined) return;
      try {
        await updateNodeConfig({ id: owner.nodeId, libraryId: owner.libraryId, expectedUpdatedAt: node.updatedAt, viewMeta });
        return;
      } catch (error) {
        if (attempt >= 2 || !(error instanceof IpcRequestError) || error.status !== 409) throw error;
      }
    }
  });
  writes.set(key, request);
  const release = () => { if (writes.get(key) === request) writes.delete(key); };
  void request.then(release, release);
  return request;
}
