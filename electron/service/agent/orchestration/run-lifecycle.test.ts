import { describe, expect, it, vi } from 'vitest';
import { createAgentRunLifecycle } from './run-lifecycle';

const owner = { accountScope: 'user:7', backendScope: 'https://example.com/api' };

describe('Agent Run ownership', () => {
  it('keeps group locks across activation and ignores late cleanup for a superseded Run', () => {
    const release = vi.fn();
    const runs = createAgentRunLifecycle(() => release);
    const first = runs.reserve('session', '', 10);
    first.reserveGroup(owner, 3, 'group');
    expect(() => runs.assertGroupIdle(owner, 3, 'group')).toThrow('组内任务');
    expect(() => runs.assertGroupIdle(owner, 4, 'group')).not.toThrow();
    expect(() => runs.assertGroupIdle({ ...owner, accountScope: 'user:8' }, 3, 'group')).not.toThrow();

    const active = first.activate('session', undefined);
    first.release();
    expect(() => runs.assertGroupIdle(owner, 3, 'group')).toThrow('组内任务');
    expect(() => runs.stop('session', 11)).toThrow('无权停止');
    expect(first.controller.signal.aborted).toBe(false);
    runs.stop('session', 10);
    runs.releaseRunRendering(active);
    expect(release).toHaveBeenCalledOnce();
    runs.finishActiveRun('session', first.runId);
    expect(() => runs.assertGroupIdle(owner, 3, 'group')).not.toThrow();

    const next = runs.reserve('session', '', 11);
    const successor = next.activate('session', undefined);
    next.release();
    first.rollback('session');
    runs.finishActiveRun('session', first.runId);
    runs.releaseOwner(10);
    expect(runs.getActiveRun('session')).toBe(successor);
    expect(next.controller.signal.aborted).toBe(false);
    runs.releaseOwner(11);
    runs.finishActiveRun('session', next.runId);
    expect(release).toHaveBeenCalledTimes(2);
    expect(runs.hasWork()).toBe(false);
  });

  it('drops a failed start even when rendering and access release both throw', () => {
    const release = vi.fn(() => { throw new Error('render cleanup'); });
    const runs = createAgentRunLifecycle(() => release);
    const start = runs.reserve('session', '', 10);
    const remove = vi.spyOn(start.controller.signal, 'removeEventListener');
    const active = start.activate('session', undefined);
    active.releaseAccess = vi.fn(() => { throw new Error('access cleanup'); });
    start.rollback('session');
    start.release();
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(active.releaseAccess).toHaveBeenCalledOnce();
    start.controller.abort();
    expect(release).toHaveBeenCalledOnce();
    expect(runs.isSessionBusy('session')).toBe(false);
    expect(runs.hasWork()).toBe(false);
  });
});
