import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { access, link, lstat, open, realpath, rename, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import {
  LOCAL_TEXT_COPY_BYTES, LOCAL_TEXT_EDITOR_BYTES, type LocalFilePreviewSource, type LocalTextSaveResult,
} from '../../src/shared/local-file-preview';

interface LocalTextDocument {
  file: string;
  target: string;
  version: BigIntStats;
  bom: boolean;
  writable: boolean;
}

export interface LocalPreviewFile {
  handle: FileHandle;
  source: LocalFilePreviewSource;
  mtimeMs: number;
  lifetime: AbortController;
  text?: LocalTextDocument;
}

const writing = new Set<string>();

function sameFile(a: BigIntStats, b: BigIntStats) {
  return a.dev === b.dev && a.ino === b.ino;
}

function sameVersion(a: BigIntStats, b: BigIntStats) {
  return sameFile(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

// Resolve the containing directory only. Replacing a final symlink breaks the link.
async function canonicalTarget(file: string) {
  return path.join(await realpath(path.dirname(file)), path.basename(file));
}

async function canReplace(target: string, version: BigIntStats) {
  const mode = Number(version.mode);
  if (!version.isFile() || version.nlink !== 1n || !(mode & 0o222) || (mode & 0o7000)) return false;
  try {
    await access(target, constants.W_OK);
    await access(path.dirname(target), constants.W_OK);
    return true;
  } catch { return false; }
}

async function readBounded(handle: FileHandle, size: number) {
  if (size > LOCAL_TEXT_EDITOR_BYTES) throw new Error('Local text grew beyond the editor limit');
  const bytes = Buffer.alloc(size);
  for (let offset = 0; offset < size;) {
    const { bytesRead } = await handle.read(bytes, offset, size - offset, offset);
    if (!bytesRead) throw new Error('Local text changed');
    offset += bytesRead;
  }
  return bytes;
}

export async function prepareLocalText(file: string, handle: FileHandle, size: number): Promise<LocalTextDocument | undefined> {
  if (size > LOCAL_TEXT_EDITOR_BYTES) return;
  const version = await handle.stat({ bigint: true });
  if (version.size !== BigInt(size)) return;
  const bytes = await readBounded(handle, size);
  if (bytes.includes(0) || !isUtf8(bytes)) return;
  const target = await canonicalTarget(file);
  const writable = sameVersion(version, await lstat(target, { bigint: true })) && await canReplace(target, version);
  return { file, target, version, bom: bytes.subarray(0, 3).equals(Buffer.from('\uFEFF')), writable };
}

async function destinationVersion(target: string) {
  try { return await lstat(target, { bigint: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

function pathKey(file: string) {
  return process.platform === 'linux' ? file : file.normalize().toLowerCase();
}

export type ChooseTextCopy = (name: string) => Promise<string | null>;

// A copy gets a destination exclusively from the native dialog. It never retargets
// the original preview, and remains available after external edits or deletion.
export async function writeLocalText(
  entry: LocalPreviewFile, original: unknown, content: unknown, chooseCopy?: ChooseTextCopy,
): Promise<LocalTextSaveResult | 'cancelled'> {
  const text = entry.text;
  if (!text || (!chooseCopy && !text.writable)) return 'readonly';
  if (typeof content !== 'string' || content.includes('\0')) return 'failed';
  const prefix = text.bom ? '\uFEFF' : '';
  const limit = chooseCopy ? LOCAL_TEXT_COPY_BYTES : LOCAL_TEXT_EDITOR_BYTES;
  if (Buffer.byteLength(content) + Buffer.byteLength(prefix) > limit) return 'large';
  const bytes = Buffer.from(prefix + content);
  if (bytes.toString('utf8') !== prefix + content) return 'failed';

  const file = chooseCopy ? await chooseCopy(entry.source.name) : text.file;
  if (!file) return 'cancelled';
  if (entry.lifetime.signal.aborted) return 'readonly';
  const target = await canonicalTarget(file);
  const before = await destinationVersion(target);
  if (chooseCopy) {
    if (pathKey(file) === pathKey(text.file) || pathKey(target) === pathKey(text.target)
      || (before && sameFile(before, text.version))) return 'conflict';
  } else {
    if (typeof original !== 'string' || original.length > LOCAL_TEXT_EDITOR_BYTES) return 'failed';
    if (!before || target !== text.target || !sameVersion(before, text.version)) return 'conflict';
  }
  const key = before ? `${before.dev}:${before.ino}` : pathKey(target);
  if (writing.has(key)) return 'conflict';
  writing.add(key);
  const temporary = path.join(path.dirname(target), `.omniflow-${randomUUID()}.tmp`);
  let staged: FileHandle | undefined;
  let removeTemp = false;
  try {
    if (before && !await canReplace(target, before)) return 'readonly';
    staged = await open(temporary, 'wx+', 0o600);
    removeTemp = true;
    await staged.writeFile(bytes);
    if (before && process.platform !== 'win32') {
      const created = await staged.stat({ bigint: true });
      if (created.uid !== before.uid || created.gid !== before.gid) await staged.chown(Number(before.uid), Number(before.gid));
      await staged.chmod(Number(before.mode) & 0o777);
    }
    await staged.sync();
    // Compare the exact, BOM-aware input and the pathname immediately before
    // replacement. External writers cannot be locked across the final rename.
    if (!chooseCopy && !(await readBounded(entry.handle, Number(text.version.size))).equals(Buffer.from(prefix + original))) {
      return 'conflict';
    }
    if (target !== await canonicalTarget(file)) return 'conflict';
    const stagedVersion = await staged.stat({ bigint: true });
    if (!sameVersion(stagedVersion, await lstat(temporary, { bigint: true })) || stagedVersion.nlink !== 1n) return 'conflict';
    if (before) {
      const latest = await destinationVersion(target);
      if (!latest || !sameVersion(latest, before)) return 'conflict';
      if (entry.lifetime.signal.aborted) return 'readonly';
      await rename(temporary, target);
      removeTemp = false;
    } else {
      if (entry.lifetime.signal.aborted) return 'readonly';
      await link(temporary, target); // A concurrent creator wins without being overwritten.
    }
    if (!chooseCopy) {
      const version = await staged.stat({ bigint: true });
      const { mtimeMs } = await staged.stat();
      if (!entry.lifetime.signal.aborted) {
        const previous = entry.handle;
        entry.handle = staged;
        staged = undefined;
        entry.source.size = bytes.length;
        entry.mtimeMs = mtimeMs;
        text.version = version;
        await previous.close().catch(() => undefined);
      }
    }
    return 'saved';
  } finally {
    writing.delete(key);
    await staged?.close().catch(() => undefined);
    if (removeTemp) await unlink(temporary).catch(() => undefined);
  }
}
