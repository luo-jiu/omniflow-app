import crypto from 'node:crypto';
import type { WebContents } from 'electron';
import type {
  AgentActionPreview,
  AgentAppContext,
  AgentOwnerScope,
  AgentPreparedActionPublic,
  AgentToolApprovalDecisionRequest,
  AgentToolApprovalDecisionResult,
  AgentToolApprovalSnapshot,
  AgentToolProgress,
} from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import {
  equalAgentPreparedActionPublic,
  normalizeAgentPreparedActionPublic,
} from '../../../../src/shared/agent/agent-prepared-action';
import type { AgentAccessApproval } from '../agent-library-access';
import type { AgentSessionStore } from '../agent-session-store';
import type { AgentToolBroker } from '../agent-tool-broker';
import type { AgentToolExecutor } from '../agent-tool-registry';
import type {
  ActiveAgentRun,
  AgentApprovalOutcome,
  AgentApprovalPreparation,
  AgentPreparedRuntime,
} from './contracts';
import { emit, updateRunAndEmit, updateRunAndEmitAfterApprovalCommit } from './events';
import { abortError, hashToolInput, isAbortError, now, sameOwnerScope, throwIfAborted } from './run-helpers';

const TOOL_APPROVAL_TIMEOUT_MS = 10 * 60 * 1000;

interface ApprovalRequest {
  verifyAccess?: (batchIndex?: number) => Promise<void>;
  appContext: AgentAppContext;
  approval: AgentToolApprovalSnapshot;
  executor: AgentToolExecutor;
  executionInput: unknown;
  ownerScope: AgentOwnerScope;
  ownerWebContentsId: number;
  sender: WebContents;
  onProgress: (progress: AgentToolProgress) => void;
  onCancel: (executionId: string) => void;
  signal: AbortSignal;
  store: AgentSessionStore;
  timeoutMs: number;
  prepared?: AgentApprovalPreparation;
}

interface PendingAgentApproval extends ApprovalRequest {
  pauseTimeout: () => void;
  reject: (error: unknown) => void;
  replaceRound: (approval: AgentToolApprovalSnapshot) => void;
  resolving: boolean;
  resumeTimeout: () => void;
  resolve: (outcome: AgentApprovalOutcome) => void;
}

function readPreparedDecision(
  input: AgentToolApprovalDecisionRequest,
  approval: AgentToolApprovalSnapshot,
  prepared: AgentApprovalPreparation,
) {
  const expectedPreparedActionId = String(input.preparedActionId || '').trim();
  if (
    !expectedPreparedActionId
    || expectedPreparedActionId !== prepared.current.preparedActionId
    || !input.preparedAction
  ) {
    throw new Error('Agent prepared action 已变化，请按最新确认内容重试');
  }
  const requestedAction = normalizeAgentPreparedActionPublic(input.preparedAction);
  if (requestedAction.kind !== approval.call.name && !(['plugin.rename', 'plugin.file-output'].includes(requestedAction.kind)
    && prepared.current.action.kind === requestedAction.kind
    && hashToolInput(requestedAction) === hashToolInput(prepared.current.action))) {
    throw new Error('Agent prepared action 与 Tool 不匹配');
  }
  return { expectedPreparedActionId, requestedAction };
}

function preparationStable(
  requestedAction: AgentPreparedActionPublic,
  currentPrepared: AgentPreparedRuntime,
  finalized: AgentPreparedRuntime,
): boolean {
  return (
    equalAgentPreparedActionPublic(requestedAction, currentPrepared.action)
    && equalAgentPreparedActionPublic(finalized.action, currentPrepared.action)
    && finalized.approvalSemanticsHash === currentPrepared.approvalSemanticsHash
    && finalized.preparationMode === currentPrepared.preparationMode
    && finalized.stabilityHash === currentPrepared.stabilityHash
  );
}

export function createAgentApprovals(
  timeoutMs: number | undefined,
  toolBroker: Pick<AgentToolBroker, 'prepareRendererExecution'>,
  getActiveRun: (sessionId: string) => Pick<ActiveAgentRun, 'accessGuard'> | undefined,
) {
  const approvalTimeoutMs = Math.max(1, timeoutMs || TOOL_APPROVAL_TIMEOUT_MS);
  const pendingApprovals = new Map<string, PendingAgentApproval>();

  function waitForApproval(input: ApprovalRequest): Promise<AgentApprovalOutcome> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let deadlineAt = 0;
      let remainingMs = approvalTimeoutMs;
      const clearApprovalTimer = () => {
        if (!timer) return;
        clearTimeout(timer);
        timer = undefined;
      };
      const removeCurrentRegistration = () => {
        const currentApprovalId = pending.approval.approvalId;
        if (pendingApprovals.get(currentApprovalId) === pending) {
          pendingApprovals.delete(currentApprovalId);
        }
      };
      const cleanup = () => {
        clearApprovalTimer();
        input.signal.removeEventListener('abort', handleAbort);
        removeCurrentRegistration();
      };
      const takeSettlement = () => {
        if (settled) return false;
        settled = true;
        cleanup();
        return true;
      };
      const handleAbort = () => {
        const currentApprovalId = pending.approval.approvalId;
        if (!takeSettlement()) return;
        void input.store.resolveToolApproval(
          currentApprovalId,
          'cancelled',
          now(),
        ).catch(() => undefined).finally(() => reject(abortError()));
      };
      const handleTimeout = () => {
        timer = undefined;
        const currentApprovalId = pending.approval.approvalId;
        if (!takeSettlement()) return;
        void input.store.resolveToolApproval(
          currentApprovalId,
          'expired',
          now(),
        ).catch(() => undefined).finally(() => reject(new Error('用户确认已超时')));
      };
      const armTimeout = (durationMs: number) => {
        clearApprovalTimer();
        remainingMs = Math.max(0, durationMs);
        deadlineAt = Date.now() + remainingMs;
        timer = setTimeout(handleTimeout, remainingMs);
        timer.unref?.();
      };
      const pending: PendingAgentApproval = {
        ...input,
        pauseTimeout: () => {
          if (!timer || settled) return;
          remainingMs = Math.max(0, deadlineAt - Date.now());
          clearApprovalTimer();
        },
        reject: (error) => {
          if (takeSettlement()) reject(error);
        },
        replaceRound: (approval) => {
          if (settled) throw new Error('Agent 确认请求已经失效');
          const previousApprovalId = pending.approval.approvalId;
          if (pendingApprovals.get(previousApprovalId) !== pending) {
            throw new Error('Agent 确认请求已经变化');
          }
          clearApprovalTimer();
          pendingApprovals.delete(previousApprovalId);
          pending.approval = approval;
          pendingApprovals.set(approval.approvalId, pending);
          armTimeout(approvalTimeoutMs);
        },
        resolving: false,
        resumeTimeout: () => {
          if (timer || settled) return;
          armTimeout(remainingMs);
        },
        resolve: (outcome) => {
          if (takeSettlement()) resolve(outcome);
        },
      };
      pendingApprovals.set(input.approval.approvalId, pending);
      armTimeout(approvalTimeoutMs);
      if (input.signal.aborted) handleAbort();
      else input.signal.addEventListener('abort', handleAbort, { once: true });
    });
  }

  async function requestDirectoryApproval(sender: WebContents, store: AgentSessionStore, sessionId: string,
    runId: string, appContext: AgentAppContext, ownerScope: AgentOwnerScope, signal: AbortSignal, request: AgentAccessApproval): Promise<boolean> {
    signal.throwIfAborted();
    const call = { id: crypto.randomUUID(), name: 'agent.access.request', input: request };
    const approvalId = crypto.randomUUID();
    const preview: AgentActionPreview = { title: request.title, description: request.description,
      risk: request.write ? 'write' : 'read', details: request.targets.map(target => ({
        label: target.write ? '修改' : target.descendants ? '读取目录及子目录' : '读取文件', value: target.name,
      })) };
    let activity = await store.createToolRun({ id: crypto.randomUUID(), runId, callId: call.id, toolName: call.name,
      toolKind: 'control', input: request, now: now(), status: 'awaiting_approval', permissionBehavior: 'ask',
      approvalId, approvalPreview: preview, approvalInputHash: hashToolInput(request) });
    const approval: AgentToolApprovalSnapshot = { approvalId, call, preview, runId, sessionId };
    await updateRunAndEmit(sender, store, sessionId, runId, { status: 'awaiting_approval', currentStep: request.title, updatedAt: now() });
    const waiting = waitForApproval({ approval, appContext, ownerScope, ownerWebContentsId: sender.id, sender,
      executor: 'main', executionInput: undefined, onProgress: () => undefined, onCancel: () => undefined,
      signal, store, timeoutMs: approvalTimeoutMs });
    emit(sender, { activity, approval, runId, sessionId, type: 'tool-approval-required' });
    try {
      const outcome = await waiting;
      const result = { ok: outcome.approved, message: outcome.approved ? '已批准本次执行的访问范围' : '用户未批准访问' };
      activity = await store.completeToolRun(activity.id, result, now(), outcome.approved ? 'completed' : 'failed');
      emit(sender, { activity, approvalId, approved: outcome.approved, runId, sessionId, type: 'tool-approval-resolved' });
      emit(sender, { activity, call, result, runId, sessionId, type: 'tool-completed' });
      return outcome.approved;
    } catch (error) {
      await store.completeToolRun(activity.id, { ok: false, message: '访问确认已结束' }, now(), signal.aborted ? 'cancelled' : 'failed').catch(() => undefined);
      throw error;
    }
  }

  async function resolveToolApproval(
    ownerWebContentsId: number,
    input: AgentToolApprovalDecisionRequest,
  ): Promise<AgentToolApprovalDecisionResult> {
    const approvalId = String(input?.approvalId || '').trim();
    const pending = pendingApprovals.get(approvalId);
    if (!pending) throw new Error('Agent 确认请求不存在或已经失效');
    const ownerScope = normalizeAgentOwnerScope(input.ownerScope);
    if (
      pending.ownerWebContentsId !== ownerWebContentsId
      || pending.approval.runId !== String(input.runId || '')
      || pending.approval.sessionId !== String(input.sessionId || '')
      || Number(pending.appContext.libraryId) !== Number(input.libraryId)
      || !sameOwnerScope(pending.ownerScope, ownerScope)
    ) {
      throw new Error('当前窗口无权处理该 Agent 确认请求');
    }
    if (pending.signal.aborted) throw abortError();
    if (pending.resolving) throw new Error('Agent 确认请求正在处理');
    pending.resolving = true;
    let approvalCommitted = false;

    try {
      const approved = input.approved === true;
      let preparedResolution: Parameters<AgentSessionStore['resolveToolApproval']>[3];
      let finalizedPrepared: AgentPreparedRuntime | undefined;
      pending.pauseTimeout();
      if (approved && pending.prepared) {
        const { expectedPreparedActionId, requestedAction } = readPreparedDecision(input, pending.approval, pending.prepared);
        const currentPrepared = pending.prepared.current;
        let finalized: AgentPreparedRuntime;
        try {
          finalized = await pending.prepared.finalize(requestedAction);
        } catch (error) {
          if (isAbortError(error, pending.signal)) throw error;
          throw new Error(`工具 ${pending.approval.call.name} 重新准备失败，请重试`);
        }
        throwIfAborted(pending.signal);
        if (
          pendingApprovals.get(approvalId) !== pending
          || pending.approval.approvalId !== approvalId
        ) {
          throw new Error('Agent 确认请求已经变化');
        }
        if (!preparationStable(requestedAction, currentPrepared, finalized)) {
          const nextApprovalId = crypto.randomUUID();
          const nextApproval: AgentToolApprovalSnapshot = {
            ...pending.approval,
            approvalId: nextApprovalId,
            preparation: {
              action: finalized.action,
              preparedActionId: finalized.preparedActionId,
              snapshotHash: finalized.snapshotHash,
            },
            preview: finalized.preview,
          };
          const activity = await pending.store.replacePendingToolApproval({
            action: finalized.action,
            approvalInputHash: finalized.snapshotHash,
            approvalPreview: finalized.preview,
            currentApprovalId: approvalId,
            expectedPreparedActionId,
            expectedSnapshotHash: currentPrepared.snapshotHash,
            nextApprovalId,
            preparedActionId: finalized.preparedActionId,
            snapshotHash: finalized.snapshotHash,
          });
          throwIfAborted(pending.signal);
          if (
            activity.status !== 'awaiting_approval'
            || activity.approval?.approvalId !== nextApprovalId
            || activity.approval.status !== 'pending'
            || activity.preparation?.preparedActionId !== finalized.preparedActionId
            || activity.preparation.snapshotHash !== finalized.snapshotHash
            || pendingApprovals.get(approvalId) !== pending
          ) {
            throw new Error('Agent 新确认轮次未能建立');
          }
          pending.executionInput = finalized.executionInput;
          pending.prepared.current = finalized;
          pending.replaceRound(nextApproval);
          await updateRunAndEmitAfterApprovalCommit(
            pending.sender,
            pending.store,
            nextApproval.sessionId,
            nextApproval.runId,
            {
              currentStep: `等待确认 ${nextApproval.call.name}`,
              livePhase: { kind: 'hidden' },
              status: 'awaiting_approval',
              updatedAt: now(),
            },
          );
          throwIfAborted(pending.signal);
          if (pendingApprovals.get(nextApprovalId) !== pending) throw abortError();
          emit(pending.sender, {
            activity,
            approval: nextApproval,
            runId: nextApproval.runId,
            sessionId: nextApproval.sessionId,
            type: 'tool-approval-required',
          });
          return { approved: false, reapprovalRequired: true };
        }
        finalizedPrepared = finalized;
        preparedResolution = {
          action: finalized.action,
          approvalInputHash: finalized.snapshotHash,
          approvalPreview: finalized.preview,
          expectedPreparedActionId: currentPrepared.preparedActionId,
          expectedSnapshotHash: currentPrepared.snapshotHash,
          preparedActionId: finalized.preparedActionId,
          snapshotHash: finalized.snapshotHash,
        };
      } else if (approved && (input.preparedAction || input.preparedActionId)) {
        throw new Error('当前 Agent Tool 不接受 prepared action');
      }
      throwIfAborted(pending.signal);
      const activity = await pending.store.resolveToolApproval(
        approvalId,
        approved ? 'approved' : 'denied',
        now(),
        preparedResolution,
      );
      approvalCommitted = true;
      if (approved && pending.approval.call.name !== 'agent.access.request') {
        getActiveRun(pending.approval.sessionId)?.accessGuard?.grantApprovedTool(activity.id);
      }
      throwIfAborted(pending.signal);
      if (approved && finalizedPrepared && pending.prepared) {
        pending.executionInput = finalizedPrepared.executionInput;
        pending.prepared.current = finalizedPrepared;
      }
      await updateRunAndEmitAfterApprovalCommit(
        pending.sender,
        pending.store,
        pending.approval.sessionId,
        pending.approval.runId,
        {
          currentStep: approved ? `执行 ${pending.approval.call.name}` : '用户已取消操作',
          livePhase: { kind: approved ? 'tool-call' : 'thinking' },
          status: 'running',
          updatedAt: now(),
        },
      );

      if (!approved) {
        pending.resolve({ activity, approvalId, approved: false });
        return { approved: false };
      }

      if (pending.executor !== 'renderer') {
        pending.resolve({
          activity,
          approvalId,
          approved: true,
          ...(pending.prepared ? { prepared: pending.prepared.current } : {}),
        });
        return { approved: true };
      }

      const execution = toolBroker.prepareRendererExecution({
        verifyAccess: pending.verifyAccess,
        appContext: pending.appContext,
        executionInput: pending.executionInput,
        ownerScope: pending.ownerScope,
        ownerWebContentsId: pending.ownerWebContentsId,
        onProgress: pending.onProgress,
        onCancel: pending.onCancel,
        runId: pending.approval.runId,
        sessionId: pending.approval.sessionId,
        signal: pending.signal,
        timeoutMs: pending.timeoutMs,
        toolName: pending.approval.call.name,
      });
      pending.resolve({
        activity,
        approvalId,
        approved: true,
        execution: execution.outcome,
      });
      return { approved: true, execution: execution.request };
    } catch (error) {
      if (approvalCommitted) {
        pending.reject(error);
      } else if (
        !pending.signal.aborted
        && pendingApprovals.get(pending.approval.approvalId) === pending
      ) {
        pending.resumeTimeout();
      }
      throw error;
    } finally {
      pending.resolving = false;
    }
  }

  return { waitForApproval, requestDirectoryApproval, resolveToolApproval };
}

export type AgentApprovals = ReturnType<typeof createAgentApprovals>;
