import { subscribeLibraryWindowChanges } from '@/service/library-window-changes';
import type { LibraryTreeRevision } from './file.api';

const CHECK_INTERVAL_MS = 5000;
const MAX_RETRY_MS = 60000;

/** Watch one mounted library. Stop the watcher before using another account, server or library. */
export function watchLibraryTreeRevision({
  readRevision, refreshTree, refreshLabels, refreshOpenPreviews, windowScope, auxiliaryWindows = [],
}: {
  windowScope?: string;
  readRevision: () => Promise<LibraryTreeRevision>;
  refreshTree: (isCurrent: () => boolean) => Promise<boolean>;
  refreshLabels: () => Promise<void>;
  refreshOpenPreviews?: (isCurrent: () => boolean, treeRevision: string) => Promise<boolean>;
  auxiliaryWindows?: readonly Window[];
}): () => void {
  let stopped = false;
  let checking = false;
  let pendingReceipt = false;
  let receiptScheduled = false;
  let timer: number | undefined;
  let delay = CHECK_INTERVAL_MS;
  let treeRevision: string | undefined;
  let labelRevision: string | undefined;
  let previewRevision: string | undefined;
  const isCurrent = () => !stopped && (!document.hidden || auxiliaryWindows.some(host => !host.closed && !host.document.hidden));

  async function check() {
    window.clearTimeout(timer);
    receiptScheduled = false;
    if (!isCurrent() || checking) return;
    checking = true;
    try {
      const revision = await readRevision();
      if (!isCurrent()) return;
      // The initial tree can come from a snapshot read before either version was observed.
      const results = await Promise.allSettled([
        treeRevision !== revision.treeRevision && refreshTree(isCurrent).then(applied => {
          if (applied && isCurrent()) treeRevision = revision.treeRevision;
        }),
        labelRevision !== revision.labelRevision && refreshLabels().then(() => {
          if (isCurrent()) labelRevision = revision.labelRevision;
        }),
        refreshOpenPreviews && previewRevision !== revision.treeRevision && refreshOpenPreviews(isCurrent, revision.treeRevision).then(applied => {
          if (applied && isCurrent()) previewRevision = revision.treeRevision;
        }),
      ]);
      delay = results.some(result => result.status === 'rejected')
        ? Math.min(delay * 2, MAX_RETRY_MS) : CHECK_INTERVAL_MS;
    } catch {
      // A disconnected backend or an older server can be retried without interrupting the workspace.
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    } finally {
      checking = false;
      if (isCurrent()) timer = window.setTimeout(check, pendingReceipt ? 40 : delay);
      pendingReceipt = false;
    }
  }

  const unsubscribe = subscribeLibraryWindowChanges(windowScope ?? null, () => {
    if (!isCurrent()) return;
    if (checking) { pendingReceipt = true; return; }
    if (receiptScheduled) return;
    receiptScheduled = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(check, 40);
  });
  void check();
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  for (const host of auxiliaryWindows) {
    host.addEventListener('focus', check);
    host.document.addEventListener('visibilitychange', check);
  }
  return () => {
    stopped = true;
    unsubscribe();
    window.clearTimeout(timer);
    window.removeEventListener('focus', check);
    window.removeEventListener('online', check);
    document.removeEventListener('visibilitychange', check);
    for (const host of auxiliaryWindows) {
      if (host.closed) continue;
      host.removeEventListener('focus', check);
      host.document.removeEventListener('visibilitychange', check);
    }
  };
}
