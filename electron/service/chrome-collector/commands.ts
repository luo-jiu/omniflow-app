import {
  CollectorFailure, collectorErrors, isCollectorTreeName, type CollectorCommand, type CollectorLocation,
  type CollectorError, type CollectorReply, type CollectorTask, type CollectorTreeEntry,
} from '../../../src/shared/chrome-collector';
import { DIRECTORY_MENU_FOLDER_ICONS, DIRECTORY_MENU_ICON_THEMES } from '../../../src/shared/directory-menu';

type NativeRequest =
  | { action: 'connect'; profileId: string }
  | { action: 'disconnect'; profileId: string; connectionId: string }
  | { action: 'dispatch'; profileId: string; connectionId: string; command: CollectorCommand };

export function isCollectorId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
}
function id(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new CollectorFailure('invalidRequest');
  return value;
}
function label(value: unknown, max = 512): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new CollectorFailure('invalidRequest');
  return value;
}

function readCommand({ action, libraryId, parentId, cursor, requestId, source, includeFiles }: Record<string, unknown>): CollectorCommand {
  switch (action) {
    case 'libraries': return { action, ...(cursor !== undefined && { cursor: id(cursor) }) };
    case 'folders': return {
      action, libraryId: id(libraryId), ...(parentId !== undefined && { parentId: id(parentId) }),
      ...(cursor !== undefined && { cursor: label(cursor, 4096) }),
      ...(includeFiles === true && { includeFiles }),
    };
    case 'resolve': return { action, libraryId: id(libraryId), parentId: id(parentId) };
    case 'tasks': return { action };
  }
  if (!isCollectorId(requestId)) throw new CollectorFailure('invalidRequest');
  if (action === 'save') {
    if (typeof source !== 'string' || source.length > 8192 || !/^https?:\/\//iu.test(source)) {
      throw new CollectorFailure('invalidSource');
    }
    return { action, libraryId: id(libraryId), parentId: id(parentId), source, requestId };
  }
  if (action === 'cancel' || action === 'recheck' || action === 'locate') return { action, requestId };
  throw new CollectorFailure('invalidRequest');
}

export function parseCollectorRequest(raw: unknown): NativeRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CollectorFailure('invalidRequest');
  const value = raw as Record<string, unknown>;
  const { action, profileId, connectionId } = value;
  if (value.v !== 1) throw new CollectorFailure('versionMismatch');
  if (!isCollectorId(profileId)) throw new CollectorFailure('invalidRequest');
  if (action === 'connect') return { action, profileId };
  if (!isCollectorId(connectionId)) throw new CollectorFailure('notConnected');
  if (action === 'disconnect') return { action, profileId, connectionId };
  return { action: 'dispatch', profileId, connectionId, command: readCommand(value) };
}

function errorCode(error: CollectorError) {
  return collectorErrors.includes(error) ? error : 'internalError';
}

function location({ libraryId, parentId, libraryName, path }: CollectorLocation) {
  return { libraryId: id(libraryId), parentId: id(parentId), libraryName: label(libraryName), path: label(path, 2048) };
}

const folderIcons = new Set(DIRECTORY_MENU_FOLDER_ICONS.map(type =>
  type === 'DEF' ? 'folder-base' : 'folder-' + type.toLowerCase()));

function treeEntry(item: CollectorTreeEntry): CollectorTreeEntry {
  if (!item || !isCollectorTreeName(item.name, item.type)) throw new CollectorFailure('internalError');
  if (item.type === 'dir' && folderIcons.has(item.icon)) {
    return { type: 'dir', id: id(item.id), name: item.name, icon: item.icon };
  }
  if (item.type === 'file' && typeof item.icon === 'string' && /^[a-z0-9_-]{1,48}$/u.test(item.icon)
    && !item.icon.startsWith('folder-')) {
    return { type: 'file', name: item.name, icon: item.icon };
  }
  throw new CollectorFailure('internalError');
}

function projectTask(task: CollectorTask): CollectorTask {
  const { state, requestId, createdAt, libraryId, parentId, percent, fileName, error } = task;
  if (!isCollectorId(requestId) || !['queued', 'reading', 'uploading', 'saved', 'failed', 'unknown', 'cancelled'].includes(state)) {
    throw new CollectorFailure('internalError');
  }
  return {
    state, requestId, createdAt: id(createdAt), libraryId: id(libraryId), parentId: id(parentId),
    ...(task.location && { location: location(task.location) }), ...(fileName && { fileName: label(fileName) }),
    ...(error && { error: errorCode(error) }),
    ...(typeof percent === 'number' && Number.isFinite(percent) && { percent: Math.min(100, Math.max(0, Math.round(percent))) }),
  };
}

// Whitelist replies as well as requests. A file path, URL, receipt or exception supplied
// by a workspace must never be forwarded to a browser profile.
export function projectCollectorReply(command: CollectorCommand, result: CollectorReply): CollectorReply {
  if (result?.ok === false) return { ok: false, error: errorCode(result.error) };
  if (result?.ok !== true) throw new CollectorFailure('internalError');
  const entry = (item: { id: number; name: string }) => ({ id: id(item.id), name: label(item.name) });
  switch (command.action) {
    case 'libraries':
      if ('libraries' in result) return {
        ok: true, libraries: result.libraries.map(entry), ...(result.next !== undefined && { next: id(result.next) }),
      };
      break;
    case 'folders': {
      if (!('location' in result)) break;
      const target = location(result.location);
      if (target.libraryId !== command.libraryId || (command.parentId !== undefined && target.parentId !== command.parentId)) break;
      const page = { location: target, ...(result.next !== undefined && { next: label(result.next, 4096) }) };
      if (command.includeFiles && 'entries' in result) {
        const { entries, iconTheme } = result;
        if (!Array.isArray(entries) || entries.length > 50 ||
          (iconTheme !== undefined && !DIRECTORY_MENU_ICON_THEMES.includes(iconTheme))) break;
        return { ok: true, ...page, entries: Array.from(entries, treeEntry), ...(iconTheme && { iconTheme }) };
      }
      // A legacy folder page has no discriminator. Never strip a file's type and grant it a directory ID.
      if ('folders' in result && Array.isArray(result.folders) && result.folders.length <= 50) {
        const folders = Array.from(result.folders, item => {
          if (!item || typeof item !== 'object' || 'type' in item || !isCollectorTreeName(item.name)) {
            throw new CollectorFailure('internalError');
          }
          return { id: id(item.id), name: item.name };
        });
        return { ok: true, ...page, folders };
      }
      break;
    }
    case 'resolve':
      if ('location' in result) return { ok: true, location: location(result.location) };
      break;
    case 'locate': return { ok: true };
    case 'tasks':
      if ('tasks' in result) return { ok: true, tasks: result.tasks.map(projectTask) };
      break;
    default:
      if ('task' in result && result.task.requestId === command.requestId) return { ok: true, task: projectTask(result.task) };
  }
  throw new CollectorFailure('internalError');
}
