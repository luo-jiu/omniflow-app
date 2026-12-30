import type { NavigateFunction } from 'react-router-dom';
import { queryLibraryMetadata, type LibraryMetadataQuery } from '@/features/agent/services/agent-library.api';
import { fetchLibrary, fetchRepositories, type Library } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { resolveTreeFileIconName, resolveTreeFolderIconName } from '@/features/file-explorer/utils/file-node-icon-name';
import { confirmLocalEdits } from '@/features/file-viewer/services/local-text-edits';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import { libraryAccessApi } from '@/service/library-access.api';
import { ApiResponseError } from '@/service/request/api-error';
import type { AgentLibraryNode } from '@/shared/agent/agent-library-query';
import {
  CollectorFailure, isCollectorTreeName, type CollectorFolder, type CollectorLibrary, type CollectorLocation,
  type CollectorTarget, type CollectorTreeEntry,
} from '@/shared/chrome-collector';
import { auth } from '@/utils/auth';
import { buildFileFullName, buildTreeNodeLabel } from '@/utils/fileTreeSettings';

const PAGE_SIZE = 50;
const MAX_DEPTH = 64;
const CURSOR = /^[A-Za-z0-9_-]{1,256}$/;

function validId(id: unknown): id is number {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
}

function validName(name: string) {
  return name.length <= 512 && !!name.trim() && !/\p{Cc}/u.test(name);
}

function openCatalog() {
  const owner = captureUploadOwner();
  const userId = Number(auth.getUserInfo()?.id);
  if (!validId(userId) || !auth.getToken() || !auth.getUsername()) throw new CollectorFailure('sessionChanged');

  function checkSession() {
    if (!owner.current() || userId !== Number(auth.getUserInfo()?.id)) throw new CollectorFailure('sessionChanged');
  }

  async function read<T>(request: () => Promise<T>) {
    checkSession();
    try {
      return await request();
    } catch (error) {
      if (error instanceof ApiResponseError) {
        if (error.status === 401) throw new CollectorFailure('sessionChanged');
        if (error.status === 403 || error.status === 423) throw new CollectorFailure('accessDenied');
        if (error.status === 400 || error.status === 404) throw new CollectorFailure('targetInvalid');
      }
      throw new CollectorFailure('catalogUnavailable');
    } finally {
      checkSession();
    }
  }

  function available(library: Library) {
    return library.userId === userId && library.delFlag === 0 && library.accessLocked === false && validName(library.name);
  }

  return { read, available, checkSession };
}

export async function listCollectorLibraries(cursor?: number): Promise<{ libraries: CollectorLibrary[]; next?: number }> {
  if (cursor !== undefined && !validId(cursor)) throw new CollectorFailure('targetInvalid');
  const catalog = openCatalog();
  // The numeric cursor is itself a library ID. Never send the ID of a protected last row.
  let after = cursor;
  // Match the broker's dispatch timeout; a fixed page cap would hide later eligible libraries.
  const deadline = Date.now() + 25_000;
  do {
    const page = await catalog.read(() => fetchRepositories(after, PAGE_SIZE));
    if (page.length > PAGE_SIZE) throw new CollectorFailure('catalogUnavailable');
    const libraries: CollectorLibrary[] = [];
    for (const library of page) {
      if (!validId(library.id) || library.id <= (after ?? 0)) throw new CollectorFailure('catalogUnavailable');
      after = library.id;
      if (catalog.available(library)) libraries.push({ id: library.id, name: library.name });
    }
    if (page.length < PAGE_SIZE) return { libraries };
    if (libraries.length) return { libraries, next: libraries[libraries.length - 1].id };
  } while (Date.now() < deadline);
  throw new CollectorFailure('timeout');
}

function directory(node: AgentLibraryNode | undefined) {
  if (!node || node.type !== 'dir' || node.archiveMode !== 0 || !node.path || node.path.length > 2048) {
    throw new CollectorFailure('targetInvalid');
  }
  const { id, parentId, name, path, builtInType, archiveMode } = node;
  return { id, parentId, name, path, builtInType, archiveMode };
}

function join(parent: string, name: string) {
  return parent === '/' ? `/${name}` : `${parent}/${name}`;
}

async function openLibrary(libraryId: number) {
  if (!validId(libraryId)) throw new CollectorFailure('targetInvalid');
  const { read, available, checkSession } = openCatalog();
  const library = await read(() => fetchLibrary(libraryId));
  if (!available(library)) throw new CollectorFailure('accessDenied');

  // A temporary desktop unlock must never authorize the extension. Recheck after the last read.
  async function confirmAccess() {
    const access = await read(() => libraryAccessApi.status(libraryId, 'picker-target'));
    if (access.accessLocked !== false || access.unlocked !== true) throw new CollectorFailure('accessDenied');
    checkSession();
  }

  // Metadata queries are read-only. The workspace root endpoint can create or repair nodes.
  let rootId: number | undefined;
  async function metadata(query: LibraryMetadataQuery) {
    const page = await read(() => queryLibraryMetadata(libraryId, query));
    const root = directory(page.root);
    rootId ??= root.id;
    if (root.path !== '/' || root.parentId !== 0 || root.id !== rootId) throw new CollectorFailure('targetInvalid');
    return { ...page, root };
  }

  async function node(id: number) {
    if (!validId(id)) throw new CollectorFailure('targetInvalid');
    const { entries, root, hasMore } = await metadata({ mode: 'node', nodeId: id, limit: 1 });
    if (entries.length !== 1 || entries[0].id !== id || hasMore) throw new CollectorFailure('targetInvalid');
    return { entry: entries[0], root };
  }

  // IDs arrive from outside the tree. An ordinary child under an archive is not a drop target either.
  async function folder(id: number) {
    const { entry, root } = await node(id);
    const selected = directory(entry);
    if (selected.id === root.id) {
      if (selected.parentId !== 0 || selected.path !== '/') throw new CollectorFailure('targetInvalid');
      return root;
    }
    if (selected.path.split('/').length - 1 > MAX_DEPTH) throw new CollectorFailure('targetInvalid');
    let current = selected;
    const seen = new Set<number>();
    while (current.id !== root.id) {
      if (seen.size >= MAX_DEPTH) throw new CollectorFailure('targetInvalid');
      seen.add(current.id);
      if (seen.has(current.parentId)) throw new CollectorFailure('targetInvalid');
      const parent = current.parentId === root.id ? root : directory((await node(current.parentId)).entry);
      if (!validName(current.name) || current.name.includes('/') || join(parent.path, current.name) !== current.path) {
        throw new CollectorFailure('targetInvalid');
      }
      current = parent;
    }
    return selected;
  }

  function location(parent: { id: number; path: string }): CollectorLocation {
    return { libraryId, libraryName: library.name, parentId: parent.id, path: parent.path };
  }
  return { metadata, node, folder, location, confirmAccess, checkSession, read };
}

type CollectorPage = { location: CollectorLocation; next?: string } &
  ({ folders: CollectorFolder[] } | { entries: CollectorTreeEntry[] });

export async function listCollectorFolders(
  libraryId: number, parentId?: number, cursor?: string, includeFiles?: true,
): Promise<CollectorPage> {
  if ((parentId !== undefined && !validId(parentId))
    || (cursor !== undefined && (typeof cursor !== 'string' || !CURSOR.test(cursor)))) {
    throw new CollectorFailure('targetInvalid');
  }
  const library = await openLibrary(libraryId);
  const selected = parentId === undefined ? undefined : await library.folder(parentId);
  const showFiles = includeFiles === true;
  const page = await library.metadata({
    mode: 'children', parentId, cursor, limit: PAGE_SIZE, ...(!showFiles && { nodeType: 'dir' }),
  });
  if (page.entries.length > PAGE_SIZE) throw new CollectorFailure('catalogUnavailable');
  if (page.hasMore && (page.nextCursor === cursor || !CURSOR.test(page.nextCursor ?? ''))) throw new CollectorFailure('catalogUnavailable');
  const parent = selected ?? page.root;
  const folders: CollectorFolder[] = [];
  const entries: CollectorTreeEntry[] = [];
  let last = 0;
  for (const item of page.entries) {
    if (item.parentId !== parent.id || item.id === parent.id || item.id <= last) throw new CollectorFailure('targetInvalid');
    last = item.id;
    if (item.archiveMode !== 0) continue;
    if (!showFiles) {
      if (item.type === 'dir' && validName(item.name) && !item.name.includes('/') && item.path === join(parent.path, item.name)) {
        folders.push({ id: item.id, name: item.name });
      }
      continue;
    }
    if (!isCollectorTreeName(item.name, item.type)) continue;
    if (item.type === 'dir' && item.path === join(parent.path, item.name)) {
      entries.push({ type: 'dir', id: item.id, name: item.name, icon: resolveTreeFolderIconName(item.builtInType) });
    } else if (item.type === 'file') {
      // Check the raw suffix before the desktop's display helpers trim whitespace.
      if (item.ext && !isCollectorTreeName(item.ext, 'file')) continue;
      const fullName = buildFileFullName(item.name, item.ext);
      if (!isCollectorTreeName(fullName, 'file') || item.path !== join(parent.path, fullName)) continue;
      entries.push({
        type: 'file', name: buildTreeNodeLabel(item),
        icon: resolveTreeFileIconName(item.ext, parent.builtInType, parent.archiveMode, item.name, { mimeType: item.mimeType }),
      });
    }
  }
  await library.confirmAccess();
  return { location: library.location(parent), ...(showFiles ? { entries } : { folders }), ...(page.hasMore && { next: page.nextCursor }) };
}

export async function resolveCollectorLocation({ libraryId, parentId }: CollectorTarget): Promise<CollectorLocation> {
  if (!validId(parentId)) throw new CollectorFailure('targetInvalid');
  const library = await openLibrary(libraryId);
  const selected = await library.folder(parentId);
  await library.confirmAccess();
  return library.location(selected);
}

export async function locateCollectedImage({ libraryId, parentId }: CollectorTarget, nodeId: number, navigate: NavigateFunction) {
  if (!validId(parentId) || !validId(nodeId) || nodeId === parentId) throw new CollectorFailure('targetInvalid');
  const library = await openLibrary(libraryId);
  const selected = await library.folder(parentId);
  const { entry } = await library.node(nodeId);
  if (entry.type !== 'file' || entry.parentId !== parentId || !entry.path
    || (entry.path.slice(0, entry.path.lastIndexOf('/')) || '/') !== selected.path) {
    throw new CollectorFailure('targetInvalid');
  }
  await library.confirmAccess();
  const target = { libraryId, nodeId };
  if (window.location.hash.slice(1).split(/[?#]/u, 1)[0] === `/libraries/${libraryId}`) {
    locateNodeInDirectoryTree(target);
    return;
  }
  if (!await library.read(confirmLocalEdits)) throw new CollectorFailure('cancelled');
  library.checkSession();
  navigate(`/libraries/${libraryId}`, { state: { revealBrowserDownload: target } });
}
