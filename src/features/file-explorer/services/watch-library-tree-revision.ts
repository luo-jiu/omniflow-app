import type { LibraryTreeRevision } from './file.api';

const CHECK_INTERVAL_MS = 5000;
const MAX_RETRY_MS = 60000;

/** Watch one mounted library. Stop the watcher before using another account, server or library. */
export function watchLibraryTreeRevision({
  readRevision, refreshTree, refreshLabels,
}: {
  readRevision: () => Promise<LibraryTreeRevision>;
  refreshTree: (isCurrent: () => boolean) => Promise<boolean>;
  refreshLabels: () => Promise<void>;
}): () => void {
  let stopped = false;
  let checking = false;
  let timer: number | undefined;
  let delay = CHECK_INTERVAL_MS;
  let treeRevision: string | undefined;
  let labelRevision: string | undefined;
  const isCurrent = () => !stopped && !document.hidden;

  async function check() {
    window.clearTimeout(timer);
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
      ]);
      delay = results.some(result => result.status === 'rejected')
        ? Math.min(delay * 2, MAX_RETRY_MS) : CHECK_INTERVAL_MS;
    } catch {
      // A disconnected backend or an older server can be retried without interrupting the workspace.
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    } finally {
      checking = false;
      if (isCurrent()) timer = window.setTimeout(check, delay);
    }
  }

  void check();
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    window.removeEventListener('focus', check);
    window.removeEventListener('online', check);
    document.removeEventListener('visibilitychange', check);
  };
}
