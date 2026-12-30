import { createContext, useEffect, useState } from 'react';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { builtInViewerId } from '@/shared/viewer-contribution-id';
import { defaultViewerId } from '../contributions/viewer-registry';

// A node ID can be reopened after close. Only the retained tab itself is waking.
const reclaimed = new WeakSet<FileViewerTab>();
export const ReaderWakeContext = createContext(false);

export function markReclaimedReader(tab: FileViewerTab) {
  const kind = tab.fileType;
  if (kind !== 'comic' && kind !== 'gallery' && kind !== 'pdf' && kind !== 'text' && kind !== 'video') return;
  if ((tab.viewerId ?? defaultViewerId(tab)) === builtInViewerId(kind)) reclaimed.add(tab);
}

export function useReaderWake(tab: FileViewerTab) {
  // A signed link may be renewed before the reader mounts. Keep the original
  // wake decision for that mount, but never carry it into a content change.
  const [wake] = useState(() => reclaimed.has(tab) ? { revision: tab.contentRevision } : null);
  useEffect(() => { reclaimed.delete(tab); }, [tab]);
  return wake !== null && wake.revision === tab.contentRevision;
}
