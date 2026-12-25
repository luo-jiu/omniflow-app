import crypto from 'node:crypto';
import type { AgentOwnerScope } from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import type { ActiveAgentRun, AgentOrchestratorOptions } from './contracts';
import { throwIfAborted } from './run-helpers';

export function createAgentRunLifecycle(keepOwnerRendering?: AgentOrchestratorOptions['keepOwnerRendering']) {
  const activeRuns = new Map<string, ActiveAgentRun>();
  const startingRuns = new Map<string, Pick<ActiveAgentRun, 'controller' | 'ownerWebContentsId'>>();
  const startingSessions = new Set<string>();
  const startingGroupKeys = new Map<string, string>();

  function releaseRunRendering(runtime: ActiveAgentRun): void {
    const release = runtime.releaseRendering;
    runtime.releaseRendering = undefined;
    try { release?.(); }
    catch { /* Rendering cleanup must not replace the authoritative Run result. */ }
  }

  function keepRunRendering(runtime: ActiveAgentRun): void {
    if (!keepOwnerRendering) return;
    const release = keepOwnerRendering(runtime.ownerWebContentsId);
    let released = false;
    const cancel = () => releaseRunRendering(runtime);
    runtime.releaseRendering = () => {
      if (released) return;
      released = true;
      runtime.controller.signal.removeEventListener('abort', cancel);
      release();
    };
    runtime.controller.signal.addEventListener('abort', cancel, { once: true });
    if (runtime.controller.signal.aborted) cancel();
    throwIfAborted(runtime.controller.signal);
  }

  function groupKey(owner: AgentOwnerScope, libraryId: number, groupId: string): string {
    const scope = normalizeAgentOwnerScope(owner);
    return JSON.stringify([scope.backendScope, scope.accountScope, Number(libraryId), groupId]);
  }

  function isGroupBusy(key: string) {
    for (const group of startingGroupKeys.values()) if (group === key) return true;
    for (const run of activeRuns.values()) if (run.groupKey === key) return true;
    return false;
  }

  function assertGroupIdle(owner: AgentOwnerScope, libraryId: number, id: string) {
    const key = groupKey(owner, libraryId, id);
    if (isGroupBusy(key)) {
      throw new Error('组内任务正在运行或停止收尾，请稍后修改');
    }
  }

  function isSessionBusy(sessionId: string) {
    return activeRuns.has(sessionId) || startingSessions.has(sessionId);
  }

  function assertSessionIdle(id: string) {
    if (isSessionBusy(id)) throw new Error('会话正在运行或停止收尾，请稍后操作');
  }

  // A user stop may admit one successor. Reserve it before awaiting cleanup so
  // no other start can slip through the session gate.
  function reserve(requestedSessionId: string, resumeRunId: string, ownerWebContentsId: number) {
    const stoppingRun = activeRuns.get(requestedSessionId);
    const canWaitForStop = Boolean(stoppingRun?.stoppedByUser && (!resumeRunId || stoppingRun.runId === resumeRunId)
      && stoppingRun.ownerWebContentsId === ownerWebContentsId && stoppingRun.controller.signal.aborted && stoppingRun.task);
    if (requestedSessionId && (
      (activeRuns.has(requestedSessionId) && !canWaitForStop)
      || startingSessions.has(requestedSessionId)
    )) {
      throw new Error('Agent 正在处理上一条消息');
    }

    if (requestedSessionId) startingSessions.add(requestedSessionId);
    const runId = crypto.randomUUID();
    const controller = new AbortController();
    startingRuns.set(runId, {
      controller,
      ownerWebContentsId,
    });

    function reserveGroup(owner: AgentOwnerScope, libraryId: number, id: string) {
      startingGroupKeys.set(runId, groupKey(owner, libraryId, id));
    }

    function activate(sessionId: string, accessGuard: ActiveAgentRun['accessGuard']) {
      startingRuns.delete(runId);
      const key = startingGroupKeys.get(runId);
      const runtime: ActiveAgentRun = {
        accessGuard,
        ...(key ? { groupKey: key } : {}),
        controller,
        ownerWebContentsId,
        runId,
      };
      activeRuns.set(sessionId, runtime);
      keepRunRendering(runtime);
      return runtime;
    }

    function rollback(sessionId: string) {
      const active = activeRuns.get(sessionId);
      if (active?.runId !== runId) return;
      releaseRunRendering(active);
      try { active.releaseAccess?.(); }
      catch { /* Failed startup must preserve its original error. */ }
      activeRuns.delete(sessionId);
    }

    function release() {
      startingRuns.delete(runId);
      startingGroupKeys.delete(runId);
      if (requestedSessionId) startingSessions.delete(requestedSessionId);
    }

    return {
      controller, runId, reserveGroup, activate, rollback, release,
      previous: canWaitForStop ? stoppingRun?.task : undefined,
    };
  }

  function finishActiveRun(sessionId: string, runId: string) {
    const active = activeRuns.get(sessionId);
    if (active?.runId !== runId) return;
    active.releaseAccess?.();
    activeRuns.delete(sessionId);
  }

  function stop(sessionId: string, ownerWebContentsId: number): boolean {
    const runtime = activeRuns.get(String(sessionId || ''));
    if (!runtime) return false;
    if (runtime.ownerWebContentsId !== ownerWebContentsId) {
      throw new Error('当前窗口无权停止该 Agent 会话');
    }
    if (!runtime.controller.signal.aborted) runtime.stoppedByUser = true;
    runtime.controller.abort();
    return true;
  }

  function releaseOwner(ownerWebContentsId: number) {
    startingRuns.forEach((runtime) => {
      if (runtime.ownerWebContentsId === ownerWebContentsId) {
        runtime.controller.abort();
      }
    });
    activeRuns.forEach((runtime) => {
      if (runtime.ownerWebContentsId === ownerWebContentsId) {
        runtime.stoppedByUser = false;
        runtime.controller.abort();
      }
    });
  }

  function collectOwners(owners: Set<number>) {
    startingRuns.forEach(runtime => owners.add(runtime.ownerWebContentsId));
    activeRuns.forEach(runtime => owners.add(runtime.ownerWebContentsId));
  }

  return {
    reserve, releaseRunRendering, finishActiveRun,
    isSessionBusy, assertSessionIdle, assertGroupIdle,
    stop, releaseOwner, collectOwners,
    getActiveRun: (sessionId: string) => activeRuns.get(sessionId),
    hasWork: () => startingRuns.size > 0 || activeRuns.size > 0,
  };
}

export type AgentRunLifecycle = ReturnType<typeof createAgentRunLifecycle>;
