import { isDownloadExcluded, type DownloadSource } from '@/features/file-identity/download-policy';
import { normalizeDownloadFileName } from '@/features/file-transfer/model/download-file-name';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { downloadUrlToDesktopPath, ensureDesktopDirectory, pickDownloadDirectoryFromDesktop } from './desktop-download.api';
import { runLibraryDownloads } from './download-preference';
import { fetchNodeDetailById, getAllDescendantsByNodeId, getFileLink, type NodeDetailDTO } from './file.api';

export interface LibraryDownloadTarget {
  id: number;
  type?: 'file' | 'dir';
  source?: DownloadSource;
  /** Original full name, including extension. Omit it for display-only titles. */
  name?: string | null;
}

interface DownloadNode {
  id: number;
  name: string;
  children?: DownloadNode[];
}

export class MissingDownloadLink extends Error {}
export class ArchiveDownloadBlocked extends Error {}

function originalNode(node: NodeDetailDTO): DownloadNode {
  if (node.type === 'file') return { id: node.id, name: buildFileFullName(node.name, node.ext) };
  return { id: node.id, name: node.name, children: [] };
}

function buildFolder(rows: NodeDetailDTO[], target: LibraryDownloadTarget, libraryId: number): DownloadNode {
  // The descendants endpoint includes the root. Recheck the complete selection before writing anything.
  const nodes = new Map<number, DownloadNode>();
  for (const row of rows) {
    if (!Number.isSafeInteger(row.id) || row.id <= 0 || row.libraryId !== libraryId || nodes.has(row.id)) {
      throw new Error('Invalid download subtree');
    }
    if (row.type === 'dir' && isDownloadExcluded(row, target.source)) throw new ArchiveDownloadBlocked();
    nodes.set(row.id, originalNode(row));
  }
  const root = nodes.get(target.id);
  if (!root?.children) throw new Error('Download folder unavailable');
  for (const row of rows) {
    if (row.id === target.id) continue;
    const children = nodes.get(row.parentId)?.children;
    if (!children) throw new Error('Missing download parent');
    children.push(nodes.get(row.id)!);
  }
  return root;
}

async function resolveTarget(target: LibraryDownloadTarget, libraryId: number, current: () => boolean) {
  if (!Number.isSafeInteger(target.id) || target.id <= 0) throw new Error('Invalid download target');
  if (target.type === 'file' && target.name) return { id: target.id, name: target.name };
  if (target.type !== 'dir') {
    const detail = await fetchNodeDetailById(target.id);
    if (!current()) return;
    if (detail.id !== target.id || detail.libraryId !== libraryId || (target.type && target.type !== detail.type)) {
      throw new Error('Download target changed');
    }
    if (isDownloadExcluded(detail, target.source)) throw new ArchiveDownloadBlocked();
    if (detail.type === 'file') return originalNode(detail);
  }
  const rows = await getAllDescendantsByNodeId(target.id, libraryId);
  if (current()) return buildFolder(rows, target, libraryId);
}

// Two roots from different directories can share a name, even when one or both are folders.
function uniqueName(node: DownloadNode, used: Set<string>): string {
  const original = normalizeDownloadFileName(node.name || String(node.id));
  const dot = node.children ? -1 : original.lastIndexOf('.');
  const stem = dot > 0 ? original.slice(0, dot) : original;
  const ext = original.slice(stem.length);
  let name = original;
  for (let i = 1; used.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;
  used.add(name.toLowerCase());
  return name;
}

// Flat views can select the same node twice or select a descendant before its parent.
// Merge only after every target has passed its source's archive checks.
function outermostRoots(selection: DownloadNode[]) {
  if (selection.length < 2) return selection;
  const roots = new Map(selection.map(node => [node.id, node]));
  const pending = [...roots.values()];
  while (pending.length) {
    for (const child of pending.pop()!.children ?? []) {
      roots.delete(child.id);
      if (child.children) pending.push(child);
    }
  }
  return [...roots.values()];
}

export async function downloadLibraryNodes(
  libraryId: number, targets: readonly LibraryDownloadTarget[], current: () => boolean, sameAccount = current,
) {
  if (!targets.length || !current()) return;
  const { canceled, directoryPath } = await pickDownloadDirectoryFromDesktop();
  if (canceled || !directoryPath || !current()) return;

  const selection: DownloadNode[] = [];
  for (const target of targets) {
    const root = await resolveTarget(target, libraryId, current);
    if (!current() || !root) return;
    selection.push(root);
  }
  const roots = outermostRoots(selection);

  // After the first write a tab switch should not leave half a book on disk.
  let started = false;
  const canWrite = () => started ? sameAccount() : current();
  const files: { node: DownloadNode; path: string }[] = [];
  async function prepare(nodes: DownloadNode[], prefix: string): Promise<void> {
    const used = new Set<string>();
    for (const node of nodes) {
      if (!canWrite()) return;
      const path = prefix + uniqueName(node, used);
      if (node.children) {
        started = true;
        await ensureDesktopDirectory(directoryPath, path);
        await prepare(node.children, path + '/');
      } else {
        files.push({ node, path });
      }
    }
  }
  await prepare(roots, '');
  if (!canWrite()) return;
  await runLibraryDownloads(files, async ({ node, path }) => {
    if (!canWrite()) return;
    const link = await getFileLink(node.id, libraryId);
    if (!canWrite()) return;
    if (typeof link !== 'string' || !link) throw new MissingDownloadLink();
    started = true;
    const saved = await downloadUrlToDesktopPath(link, directoryPath, path);
    if (saved) node.name = saved.split(/[\\/]/).pop() || node.name;
  });
  if (canWrite()) return roots.map(node => node.name);
}
