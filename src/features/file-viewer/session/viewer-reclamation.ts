import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { idleDelayMs, MEMORY_CHECK_INTERVAL_MS, type MemorySaverLevel } from '@/shared/tab-memory-saver';
import {
  buildViewerHotRetentionCandidates,
  DEFAULT_VIEWER_HOT_RETENTION_BUDGET,
  prepareViewerHotEvictions,
} from './hot-viewer-retention';
import { ViewerHotAccessOrderOwner } from './viewer-hot-access-order';
import type { ViewerSessionRegistry } from './viewer-session-registry';

const budgets = {
  moderate: { maxCostUnits: 24, maxMountedCount: 12 },
  balanced: DEFAULT_VIEWER_HOT_RETENTION_BUDGET,
  maximum: { maxCostUnits: 8, maxMountedCount: 4 },
};

type Registry = Pick<ViewerSessionRegistry, 'getLiveRetentionProjections' | 'prepareLiveInstanceForHotEviction' |
  'hasRestorableSnapshotForHotEviction'>;

// Owned by a single workspace. Only mounted surfaces participate, never the whole tab history.
export class ViewerReclamation {
  private readonly access = new ViewerHotAccessOrderOwner();
  private lastProbe = -Infinity;
  private lowMemory = false;

  constructor(private readonly registry: Registry, private readonly probe: () => boolean) {}

  evaluate(tabs: readonly FileViewerTab[], visible: ReadonlySet<string>, mode: MemorySaverLevel | 'off', now: number) {
    this.access.observe(tabs.map(tab => tab.id), visible, now);
    const sleep = { evictedTabIds: [] as string[], nextCheckMs: null as number | null };
    if (mode === 'off' || !tabs.some(tab => !visible.has(tab.id))) return sleep;

    const live = this.registry.getLiveRetentionProjections();
    const byId = new Map(live.map(projection => [projection.tabId, projection]));
    const projections = tabs.map(tab => {
      const current = byId.get(tab.id);
      return {
        active: visible.has(tab.id) || tab.loading,
        lastAccessOrder: this.access.get(tab.id),
        libraryId: tab.libraryId,
        tabId: tab.id,
        viewerKind: current?.libraryId === tab.libraryId ? current.viewerKind : tab.fileType,
        viewerId: current?.libraryId === tab.libraryId ? current.viewerId : tab.viewerId,
      };
    });
    const candidates = buildViewerHotRetentionCandidates(projections, live);
    if (!candidates.some(item => item.evictable && !item.pinReasons.length)) return sleep;

    if (now - this.lastProbe >= MEMORY_CHECK_INTERVAL_MS) {
      this.lastProbe = now;
      this.lowMemory = this.probe();
    }
    const delay = idleDelayMs('files', mode, this.lowMemory);
    let nextCheckMs = this.lastProbe + MEMORY_CHECK_INTERVAL_MS - now;
    for (const item of candidates) {
      if (!item.evictable || item.pinReasons.length) continue;
      const since = this.access.backgroundSince(item.tabId);
      if (since === undefined) continue;
      const remaining = since + delay - now;
      if (remaining <= 0) item.expired = this.lowMemory ? 'low-memory' : 'idle';
      else nextCheckMs = Math.min(nextCheckMs, remaining);
    }

    const prepared = prepareViewerHotEvictions(
      { candidates, budget: budgets[mode] },
      projections,
      target => this.registry.prepareLiveInstanceForHotEviction(target),
      target => this.registry.hasRestorableSnapshotForHotEviction(target),
    );
    return { evictedTabIds: prepared.evictedTabIds, nextCheckMs };
  }
}
