import { API_CONFIG } from '@/config/api';
import { fetchNodeDetailById, updateNodeConfig, type NodeDetailDTO } from '@/features/file-explorer/services/file.api';
import { readEditableNodeViewMeta } from '@/features/file-explorer/services/node-view-meta';
import { createUserViewerAccountScope } from '@/features/file-viewer/session/viewer-session-identity';
import { ApiResponseError } from '@/service/request/api-error';
import { auth } from '@/utils/auth';

const VIEW_META_VIEWER_STATE_KEY = '__omniflowViewerStateV1';
const VIEW_META_VIEWER_STATE_LEGACY_KEY = '__omniflow_viewer_state_v1';
const keys = {
  ASMR: ['asmrArchiveReader', 'asmr_archive_reader'],
  COMIC: ['comicArchiveReader', 'comic_archive_reader'],
} as const;

type Kind = keyof typeof keys;

export interface ArchiveReaderProgress {
  anchorCardId: number | null;
  anchorOffsetRatio: number;
  scrollTop: number;
  scrollRatio: number;
  updatedAt: string;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseViewMetaObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function parsePositiveNumber(value: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function parseRatio(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return clamp(parsed, 0, 1);
}

function parseRemoteArchiveProgress(kind: Kind, viewMetaRaw: string | null | undefined): ArchiveReaderProgress | null {
  const meta = parseViewMetaObject(viewMetaRaw);
  const viewerState = meta[VIEW_META_VIEWER_STATE_KEY] ?? meta[VIEW_META_VIEWER_STATE_LEGACY_KEY];
  if (!isPlainObject(viewerState)) return null;
  const [key, legacyKey] = keys[kind];
  const readerState = viewerState[key] ?? viewerState[legacyKey];
  if (!isPlainObject(readerState)) return null;

  const anchorCardId = parsePositiveNumber(readerState.anchorCardId);
  const scrollTop = Number(readerState.scrollTop ?? 0);
  const currentScrollTop = Number.isFinite(scrollTop) && scrollTop > 0 ? scrollTop : 0;
  const currentScrollRatio = parseRatio(readerState.scrollRatio);
  if (!anchorCardId && currentScrollTop <= 0 && currentScrollRatio <= 0) {
    return null;
  }

  return {
    anchorCardId,
    anchorOffsetRatio: parseRatio(readerState.anchorOffsetRatio),
    scrollTop: currentScrollTop,
    scrollRatio: currentScrollRatio,
    updatedAt: String(readerState.updatedAt || ''),
  };
}

function viewerState(value: unknown): Record<string, unknown> {
  if (value == null) return {};
  const { isRawJSON } = JSON as JSON & { isRawJSON?: (input: unknown) => boolean };
  if (!isPlainObject(value) || isRawJSON?.(value)) throw new Error('Invalid archive viewer metadata');
  return value;
}

function withProgress(raw: string | null | undefined, kind: Kind, progress: ArchiveReaderProgress) {
  const meta = readEditableNodeViewMeta(raw);
  const [key, legacyKey] = keys[kind];
  const state = { ...viewerState(meta[VIEW_META_VIEWER_STATE_LEGACY_KEY]), ...viewerState(meta[VIEW_META_VIEWER_STATE_KEY]) };
  state[key] = { ...viewerState(state[legacyKey]), ...viewerState(state[key]), ...progress };
  delete state[legacyKey];
  delete meta[VIEW_META_VIEWER_STATE_LEGACY_KEY];
  meta[VIEW_META_VIEWER_STATE_KEY] = state;
  return JSON.stringify(meta);
}

// The initial restore and first scroll share one node read, including while
// that read is pending. A successful PUT has no body with a new version.
// Retire its base immediately and defer the next GET until a position changes.
export function openArchiveProgress(kind: Kind, libraryId: number, nodeId: number,
  accountScope: string | null, current: () => boolean) {
  const backend = API_CONFIG.BASE_URL;
  let base: Promise<NodeDetailDTO> | undefined;
  function ownsNode() {
    return current() && backend === API_CONFIG.BASE_URL && !!accountScope && typeof localStorage !== 'undefined'
      && accountScope === createUserViewerAccountScope(Number(auth.getUserInfo()?.id));
  }

  function read() {
    if (!base) {
      base = fetchNodeDetailById(nodeId).then(node => {
        if (node.id !== nodeId || node.libraryId !== libraryId || node.type !== 'dir'
          || (node.builtInType && node.builtInType !== kind) || node.archiveMode !== 1) {
          throw new Error('Archive identity changed');
        }
        return node;
      }).catch(error => {
        base = undefined;
        throw error;
      });
    }
    return base;
  }

  async function restore() {
    if (!ownsNode()) return null;
    const node = await read();
    return ownsNode() ? parseRemoteArchiveProgress(kind, node.viewMeta) : null;
  }

  async function save(progress: ArchiveReaderProgress) {
    for (let attempt = 0; attempt < 2 && ownsNode(); attempt++) {
      const node = await read();
      if (!ownsNode()) return false;
      base = undefined;
      if (!node.updatedAt) throw new Error('Archive version unavailable');
      const viewMeta = withProgress(node.viewMeta, kind, progress);
      try {
        await updateNodeConfig({ id: nodeId, libraryId, expectedUpdatedAt: node.updatedAt, viewMeta });
        return ownsNode();
      } catch (error) {
        if (attempt || !(error instanceof ApiResponseError) || error.status !== 409) throw error;
      }
    }
    return false;
  }

  return { restore, save };
}
