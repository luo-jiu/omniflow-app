import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { useFileMemorySaver } from '@/features/tab-memory-saver/preferences';
import { isSystemMemoryLow } from '@/service/workspace-tab-windows';
import { ViewerReclamation } from './viewer-reclamation';
import { markReclaimedReader } from './reader-wake';
import { viewerSessionRegistry } from './viewer-session-runtime';

const subscribe = (listener: () => void) => viewerSessionRegistry.subscribeRetention(listener);
const revision = () => viewerSessionRegistry.getRetentionRevision();

export function useRetainedViewers(
  tabs: readonly FileViewerTab[], visible: ReadonlySet<string>, onReclaimed: (tab: FileViewerTab) => void,
) {
  const { mode } = useFileMemorySaver();
  const retentionRevision = useSyncExternalStore(subscribe, revision, revision);
  const [policy] = useState(() => new ViewerReclamation(viewerSessionRegistry, isSystemMemoryLow));
  const [mounted, setMounted] = useState<string[]>([]);
  const live = useMemo(() => {
    const byId = new Map(tabs.map(tab => [tab.id, tab]));
    // Include every visible pane on the same render, even when waking a sleeping tab.
    const ids = new Set([...mounted, ...visible]);
    return Array.from(ids, id => byId.get(id)).filter((tab): tab is FileViewerTab => !!tab);
  }, [mounted, tabs, visible]);

  const previous = useRef(live);
  useEffect(() => {
    // Only after React has parked the decoder. Real closes, replacements and quick
    // reactivations have a different owner and must not run the idle cleanup.
    const remaining = new Set(live);
    for (const tab of previous.current) {
      if (!remaining.has(tab) && tabs.includes(tab)) {
        markReclaimedReader(tab);
        onReclaimed(tab);
      }
    }
    previous.current = live;
  }, [live, tabs, onReclaimed]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const { evictedTabIds, nextCheckMs } = policy.evaluate(live, visible, mode, performance.now());
      const evicted = new Set(evictedTabIds);
      const next = live.map(tab => tab.id).filter(id => !evicted.has(id));
      if (mounted.length !== next.length || next.some((id, index) => mounted[index] !== id)) {
        setMounted(next);
      } else if (nextCheckMs !== null) {
        timer = setTimeout(update, Math.ceil(nextCheckMs));
      }
    };
    update();
    return () => clearTimeout(timer);
  }, [live, mode, mounted, policy, retentionRevision, visible]);

  return live;
}
