import { describe, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { ViewerReclamation } from './viewer-reclamation';
import type { ViewerHotEvictionPreparationResult, ViewerHotEvictionPreparationTarget, ViewerLiveRetentionProjection } from './viewer-session.types';

function scene(count = 3) {
  const tabs: FileViewerTab[] = Array.from({ length: count }, (_, index) => ({
    id: 't' + index, fileType: 'text', fileName: '笔记.md', fileUrl: 'file', libraryId: 602,
    nodeId: 800 + index, loading: false, contentRevision: null,
  }));
  const live: ViewerLiveRetentionProjection[] = tabs.map(({ id }) => ({
    libraryId: 602, tabId: id, viewerKind: 'text', hotCostUnits: 2, pinReasons: [], pinProjectionReliable: true,
  }));
  const registry = {
    getLiveRetentionProjections: () => live,
    prepareLiveInstanceForHotEviction: vi.fn<(target: ViewerHotEvictionPreparationTarget) => ViewerHotEvictionPreparationResult>(
      () => ({ status: 'captured' }),
    ),
    hasRestorableSnapshotForHotEviction: vi.fn<(target: ViewerHotEvictionPreparationTarget) => boolean>(() => true),
  };
  const probe = vi.fn(() => false);
  const policy = new ViewerReclamation(registry, probe);
  return { policy, tabs, live, registry, probe };
}

describe('workspace viewer reclamation', () => {
  it('captures a CSV using its active spreadsheet session even though the file type is text', () => {
    const { policy, tabs, live, registry } = scene(2);
    tabs[1].fileName = 'report.csv';
    live[1].viewerKind = 'spreadsheet';
    const visible = new Set(['t0']);
    policy.evaluate(tabs, visible, 'maximum', 0);
    expect(policy.evaluate(tabs, visible, 'maximum', 120_000).evictedTabIds).toEqual(['t1']);
    expect(registry.prepareLiveInstanceForHotEviction).toHaveBeenCalledWith({
      libraryId: 602, tabId: 't1', viewerKind: 'spreadsheet',
    });
  });

  it('counts from each visibility transition and protects split and detached panes even without focus', () => {
    const { policy, tabs, probe } = scene(4);
    const visible = new Set(['t0', 't1', 't2']);
    expect(policy.evaluate(tabs, visible, 'balanced', 0).nextCheckMs).toBe(30_000);
    expect(policy.evaluate(tabs, visible, 'balanced', 200).evictedTabIds).toEqual([]);
    expect(probe).toHaveBeenCalledOnce();
    visible.delete('t1');
    policy.evaluate(tabs, visible, 'balanced', 590_000);
    expect(policy.evaluate(tabs, visible, 'balanced', 600_000).evictedTabIds).toEqual(['t3']);
    visible.add('t1');
    visible.add('t3');
    expect(policy.evaluate(tabs, visible, 'balanced', 1_300_000)).toEqual({ evictedTabIds: [], nextCheckMs: null });
  });

  it('applies file-only mode changes, including disabling budgets and timers', () => {
    const { policy, tabs, probe } = scene(11);
    const visible = new Set(['t0']);
    expect(policy.evaluate(tabs, visible, 'off', 0)).toEqual({ evictedTabIds: [], nextCheckMs: null });
    expect(probe).not.toHaveBeenCalled();
    expect(policy.evaluate(tabs, visible, 'moderate', 500).evictedTabIds).toEqual([]);
    expect(policy.evaluate(tabs, visible, 'balanced', 600).evictedTabIds).toEqual(['t1', 't2', 't3']);
    expect(policy.evaluate(tabs, visible, 'maximum', 700).evictedTabIds).toHaveLength(7);
    expect(policy.evaluate(tabs, visible, 'maximum', 120_000).evictedTabIds).toHaveLength(10);
  });

  it('shortens idle time under pressure while excluding activity, unknown state, and failed verification', () => {
    const { policy, tabs, live, probe, registry } = scene(9);
    const visible = new Set(['t0']);
    live[1].pinReasons = ['playing'];
    live[2].pinReasons = ['pip'];
    live[3].pinReasons = ['dirty'];
    live[4].pinReasons = ['busy'];
    live[5].pinProjectionReliable = false;
    tabs[6].loading = true;
    registry.hasRestorableSnapshotForHotEviction.mockReturnValueOnce(false);
    probe.mockReturnValue(true);
    policy.evaluate(tabs, visible, 'moderate', 0);
    expect(policy.evaluate(tabs, visible, 'moderate', 179_999).evictedTabIds).toEqual([]);
    expect(policy.evaluate(tabs, visible, 'moderate', 180_000).evictedTabIds).toEqual(['t8']);
    expect(registry.prepareLiveInstanceForHotEviction).toHaveBeenCalledTimes(2);
  });

  it('does not poll while every background surface is protected; rechecks after the last pin is lifted', () => {
    const { policy, tabs, live, probe } = scene(2);
    live[1].pinReasons = ['dirty'];
    const visible = new Set(['t0']);
    expect(policy.evaluate(tabs, visible, 'maximum', 0).nextCheckMs).toBeNull();
    expect(probe).not.toHaveBeenCalled();
    live[1].pinReasons = [];
    expect(policy.evaluate(tabs, visible, 'maximum', 120_000).evictedTabIds).toEqual(['t1']);
  });

  it('uses viewer costs and LRU independently of rendered order', () => {
    const { policy, tabs, live } = scene(3);
    live[1].hotCostUnits = 8;
    live[2].hotCostUnits = 8;
    policy.evaluate(tabs, new Set(['t2']), 'moderate', 0);
    policy.evaluate(tabs, new Set(['t1']), 'moderate', 100);
    expect(policy.evaluate(tabs, new Set(['t0']), 'balanced', 200).evictedTabIds).toEqual(['t2']);
  });

  it('continues to the next oldest viewer when the first capture is empty', () => {
    const { policy, tabs, registry } = scene(5);
    const prepare = registry.prepareLiveInstanceForHotEviction;
    prepare.mockReturnValueOnce({ status: 'blocked', reason: 'capture-empty', pinReasons: [] });
    expect(policy.evaluate(tabs, new Set(['t4']), 'maximum', 0).evictedTabIds).toEqual(['t1']);
    expect(prepare.mock.calls.map(([target]) => target.tabId)).toEqual(['t0', 't1']);
  });

  it('leaves protected and failed viewers mounted even when their cost exceeds the budget', () => {
    const { policy, tabs, live, registry } = scene(7);
    live[0].hotCostUnits = 3;
    live[1].pinReasons = ['dirty'];
    const prepare = registry.prepareLiveInstanceForHotEviction;
    prepare.mockImplementationOnce(() => { throw new Error('adapter failed'); });
    prepare.mockReturnValueOnce({ status: 'blocked', reason: 'pinned', pinReasons: ['busy'] });
    const result = policy.evaluate(tabs, new Set(['t6']), 'maximum', 0);
    expect(result.evictedTabIds).toEqual(['t3', 't4', 't5']);
    expect(prepare.mock.calls.map(([target]) => target.tabId)).toEqual(['t0', 't2', 't3', 't4', 't5']);
  });

  it('continues while the cost alone is over budget and stops as soon as it fits', () => {
    const { policy, tabs, live, registry } = scene(4);
    live[0].hotCostUnits = 4;
    live[3].hotCostUnits = 3;
    const prepare = registry.prepareLiveInstanceForHotEviction;
    prepare.mockReturnValueOnce({ status: 'blocked', reason: 'capture-failed', pinReasons: [] });
    expect(policy.evaluate(tabs, new Set(['t3']), 'maximum', 0).evictedTabIds).toEqual(['t1', 't2']);
    expect(prepare.mock.calls.map(([target]) => target.tabId)).toEqual(['t0', 't1', 't2']);
  });

  it('tries each eligible viewer once when no snapshot can be prepared', () => {
    const { policy, tabs, live, registry } = scene(8);
    live[1].pinReasons = ['playing'];
    live[2].pinProjectionReliable = false;
    tabs[3].loading = true;
    const prepare = registry.prepareLiveInstanceForHotEviction;
    prepare.mockReturnValue({ status: 'blocked', reason: 'capture-failed', pinReasons: [] });
    const result = policy.evaluate(tabs, new Set(['t0']), 'maximum', 0);
    expect(result).toEqual({ evictedTabIds: [], nextCheckMs: 30_000 });
    expect(prepare.mock.calls.map(([target]) => target.tabId)).toEqual(['t4', 't5', 't6', 't7']);
    expect(registry.hasRestorableSnapshotForHotEviction).not.toHaveBeenCalled();
  });

  it('verifies the full batch only after the replacement captures finish', () => {
    const { policy, tabs, registry } = scene(6);
    const events: string[] = [];
    registry.prepareLiveInstanceForHotEviction.mockImplementation(({ tabId }) => {
      events.push('prepare ' + tabId);
      return tabId === 't1' ? { status: 'blocked', reason: 'capture-empty', pinReasons: [] } : { status: 'captured' };
    });
    registry.hasRestorableSnapshotForHotEviction.mockImplementation(({ tabId }) => {
      events.push('verify ' + tabId);
      return tabId !== 't0';
    });
    expect(policy.evaluate(tabs, new Set(['t5']), 'maximum', 0).evictedTabIds).toEqual(['t2']);
    expect(events).toEqual(['prepare t0', 'prepare t1', 'prepare t2', 'verify t0', 'verify t2']);
  });
});
