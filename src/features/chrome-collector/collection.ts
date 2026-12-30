import type { NavigateFunction } from 'react-router-dom';
import { workspaceReleaseSignal } from '@/features/workspace-resource-release/dispose-markers';
import {
  CollectorFailure, type ChromeCollectorBridge, type CollectorCommand, type CollectorProof,
  type CollectorReply, type CollectorSave, type CollectorTarget, type CollectorTask, type CollectorUploadResult,
} from '@/shared/chrome-collector';
import {
  listCollectorFolders, listCollectorLibraries, locateCollectedImage, resolveCollectorLocation,
} from './catalog';
import { reconcileCollectedImage, uploadCollectedImage } from './upload';

interface Entry {
  accountScope: string;
  task: CollectorTask;
  target: CollectorTarget;
  operationId: string;
  fingerprint: string;
  controller: AbortController;
  signal: AbortSignal;
  nodeId?: number;
  admission?: Promise<void>;
  proof?: CollectorProof;
  checking?: Promise<void>;
}

const finished = (entry: Entry) => ['saved', 'failed', 'cancelled'].includes(entry.task.state);

async function fingerprint({ source, libraryId, parentId }: CollectorSave) {
  const bytes = new TextEncoder().encode(JSON.stringify([source, libraryId, parentId]));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).join('.');
}

// Bound temporary disk use across reads and uploads. UploadManager still
// schedules the transfers alongside other desktop tasks.
export function createCollection(
  bridge: ChromeCollectorBridge, current: () => boolean, getNavigate: () => NavigateFunction,
) {
  const entries = new Map<string, Entry>();
  const expired = new Set<string>();
  const waiting = new Map<Entry, string>();
  let active = 0;
  let disposed = false;

  function guard() {
    if (disposed || !current()) throw new CollectorFailure('sessionChanged');
  }

  function settle(entry: Entry, result: CollectorUploadResult) {
    const { task } = entry;
    task.state = result.state;
    delete task.percent;
    if (result.state === 'unknown') {
      if (result.proof) entry.proof = result.proof;
      return;
    }
    delete entry.proof;
    if (result.state === 'saved') {
      entry.nodeId = result.nodeId;
      task.fileName = result.fileName;
    } else if (result.state === 'failed') task.error = result.error;
  }

  async function checkTarget(entry: Entry) {
    guard();
    entry.signal.throwIfAborted();
    entry.task.location = await resolveCollectorLocation(entry.target);
    guard();
    entry.signal.throwIfAborted();
  }

  async function run(entry: Entry, source: string) {
    const { task, operationId, signal, target } = entry;
    let cleanupPath: string | undefined;
    const cancelRead = () => { void bridge.cancelRead(task.requestId).catch(() => false); };
    try {
      guard();
      signal.throwIfAborted();
      task.state = 'reading';
      signal.addEventListener('abort', cancelRead, { once: true });
      const image = await bridge.stageDroppedImage(source, task.requestId);
      signal.removeEventListener('abort', cancelRead);
      if (!image.ok) throw new CollectorFailure(image.error);
      cleanupPath = image.cleanupPath;
      guard();
      signal.throwIfAborted();
      task.state = 'uploading';
      task.fileName = image.fileName;
      const result = await uploadCollectedImage({
        image, target, operationId, signal, checkTarget: () => checkTarget(entry),
        onProgress: percent => { task.percent = percent; },
      });
      settle(entry, result);
    } catch (error) {
      // An unexpected failure after handing off to the uploader cannot prove non-commit.
      if (task.state === 'uploading') settle(entry, { state: 'unknown' });
      else if (signal.aborted) settle(entry, { state: 'cancelled' });
      else settle(entry, { state: 'failed', error: error instanceof CollectorFailure ? error.code : 'unavailable' });
    } finally {
      signal.removeEventListener('abort', cancelRead);
      // Reconciliation only needs the operation and receipt, never the original file.
      if (cleanupPath) await window.electronAPI.cleanupTempImportPath(cleanupPath).catch(() => false);
    }
  }

  function drain() {
    for (const [entry, source] of waiting) {
      if (active >= 3 || disposed) break;
      waiting.delete(entry);
      active++;
      void run(entry, source).finally(() => { active--; drain(); });
    }
  }

  async function admit(entry: Entry, source: string) {
    try {
      await checkTarget(entry);
      waiting.set(entry, source);
      drain();
    } catch (error) {
      if (entry.signal.aborted) settle(entry, { state: 'cancelled' });
      else {
        entries.delete(entry.task.requestId);
        throw error;
      }
    } finally {
      delete entry.admission;
    }
  }

  async function save(accountScope: string, command: CollectorSave) {
    const { requestId, libraryId, parentId } = command;
    const hash = await fingerprint(command);
    guard();
    const found = entries.get(requestId);
    if (found) {
      if (found.accountScope !== accountScope || found.fingerprint !== hash) throw new CollectorFailure('conflict');
      await found.admission;
      return found.task;
    }
    // Lock the ID before awaiting permissions. No second caller may start the same source.
    if (expired.has(requestId)) throw new CollectorFailure('taskMissing');
    if (entries.size >= 64) {
      const oldest = [...entries.values()].find(finished);
      if (!oldest || expired.size >= 4096) throw new CollectorFailure('busy');
      expired.add(oldest.task.requestId);
      entries.delete(oldest.task.requestId);
    }
    if ([...entries.values()].filter(entry => !finished(entry)).length >= 24) throw new CollectorFailure('busy');
    const target = { libraryId, parentId };
    const task: CollectorTask = { ...target, requestId, createdAt: Date.now(), state: 'queued' };
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, workspaceReleaseSignal(libraryId)]);
    const entry: Entry = {
      target, task, accountScope, fingerprint: hash, operationId: 'chrome-' + crypto.randomUUID(), controller, signal,
    };
    entries.set(requestId, entry);
    entry.admission = admit(entry, command.source);
    await entry.admission;
    return task;
  }

  async function recheck(entry: Entry, proof: CollectorProof) {
    // Cancellation can race with complete. Its aborted read signal must not block receipt checks.
    entry.task.location = await resolveCollectorLocation(entry.target);
    guard();
    const result = await reconcileCollectedImage(entry.target, entry.operationId, proof);
    guard();
    settle(entry, result);
  }

  async function dispatch(scope: string, command: CollectorCommand): Promise<CollectorReply> {
    guard();
    switch (command.action) {
      case 'libraries': return { ok: true, ...await listCollectorLibraries(command.cursor) };
      case 'folders': return {
        ok: true, ...await listCollectorFolders(command.libraryId, command.parentId, command.cursor, command.includeFiles),
      };
      case 'resolve': return { ok: true, location: await resolveCollectorLocation(command) };
      case 'tasks': return {
        ok: true, tasks: [...entries.values()].filter(entry => entry.accountScope === scope && !entry.admission)
          .map(entry => entry.task).reverse(),
      };
      case 'save': return { ok: true, task: await save(scope, command) };
    }
    const entry = entries.get(command.requestId);
    if (!entry || entry.accountScope !== scope) throw new CollectorFailure('taskMissing');
    if (command.action === 'locate') {
      if (entry.task.state !== 'saved' || !entry.nodeId) throw new CollectorFailure('taskMissing');
      await locateCollectedImage(entry.target, entry.nodeId, getNavigate());
      return { ok: true };
    }
    if (command.action === 'cancel' && !finished(entry) && entry.task.state !== 'unknown') {
      entry.controller.abort();
      if (waiting.delete(entry)) settle(entry, { state: 'cancelled' });
    }
    if (command.action === 'recheck' && entry.task.state === 'unknown' && entry.proof) {
      entry.checking ??= recheck(entry, entry.proof).finally(() => { delete entry.checking; });
      await entry.checking;
    }
    return { ok: true, task: entry.task };
  }

  return {
    async handle(scope: string, command: CollectorCommand): Promise<CollectorReply> {
      try {
        const reply = await dispatch(scope, command);
        guard();
        return reply;
      } catch (error) {
        return { ok: false, error: error instanceof CollectorFailure ? error.code : 'unavailable' };
      }
    },
    dispose() {
      disposed = true;
      waiting.clear();
      for (const entry of entries.values()) entry.controller.abort();
      entries.clear();
      expired.clear();
    },
  };
}
