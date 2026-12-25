import type { AgentFileChangePrepareRequest, AgentFileChangeListRequest, AgentFileDiffRequest } from '../../../../src/shared/agent/agent-file-changes';
import { normalizeAgentFileWriteInput, type AgentFileMutationHooks, type AgentFileMutationSnapshot } from '../../../../src/shared/agent/agent-file-write';
import { normalizeAgentFilePatchInput } from '../../../../src/shared/agent/agent-file-patch';
import { decodeAgentFileChangeSnapshotAsync } from '../agent-file-change-prepare';
import { isAgentBuiltinFileMutationTool } from '../agent-file-mutation-tool';
import type { AgentFileMutationIdentity } from '../agent-file-change-store';
import crypto from 'node:crypto';
import type { AgentPerceptionSnapshot, AgentToolResult } from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import type { AgentToolBroker } from '../agent-tool-broker';
import type { AgentToolExecutionContext, AgentToolSnapshot } from '../agent-tool-registry';
import type { AgentOrchestratorOptions } from './contracts';
import { emit } from './events';
import { sameOwnerScope } from './run-helpers';
import type { ToolInvocation } from './tool-invocation';

type LibraryReaders = Pick<AgentToolExecutionContext, 'readLibraryMetadata' | 'readLibraryText'>;
type FileExecution = Pick<AgentToolExecutionContext, 'fileMutation' | 'executeLibraryFileMutation'>;

export function createToolFiles(
  toolBroker: Pick<AgentToolBroker, 'verifyRendererAccess' | 'claimRendererCapability' | 'prepareRendererExecution'>,
  resolveSessionStore: NonNullable<AgentOrchestratorOptions['getSessionStore']>,
  resolveFileChangeStore: NonNullable<AgentOrchestratorOptions['getFileChangeStore']>,
) {
  const pendingFileMutations = new Map<string, {
    ownerWebContentsId: number; identity: AgentFileMutationIdentity; toolName: string;
    input: ReturnType<typeof normalizeAgentFileWriteInput> | ReturnType<typeof normalizeAgentFilePatchInput>;
    prepare: (snapshot: AgentFileMutationSnapshot, signal: AbortSignal) => Promise<void>;
    begin: () => void;
  }>();

  async function prepareFileChange(ownerWebContentsId: number, input: AgentFileChangePrepareRequest): Promise<void> {
    const pending = pendingFileMutations.get(String(input?.executionId || ''));
    if (!pending || pending.ownerWebContentsId !== ownerWebContentsId
      || pending.identity.sessionId !== input.sessionId || pending.identity.runId !== input.runId
      || pending.identity.libraryId !== input.libraryId || !sameOwnerScope(pending.identity.ownerScope, normalizeAgentOwnerScope(input.ownerScope))) {
      throw new Error('当前窗口无权准备该文件改动');
    }
    await toolBroker.verifyRendererAccess(ownerWebContentsId, input);
    const capability = toolBroker.claimRendererCapability(ownerWebContentsId, { ...input, capability: 'prepare-file-change' }, pending.toolName);
    const snapshot = await decodeAgentFileChangeSnapshotAsync(input.snapshot, pending.input, capability.signal);
    await pending.prepare(snapshot, capability.signal);
    capability.signal.throwIfAborted();
    pending.begin();
    capability.beginCriticalSettlement();
  }

  async function requireFileChangeSession(input: AgentFileChangeListRequest | AgentFileDiffRequest) {
    const session = await (await resolveSessionStore()).getSession(input?.sessionId, normalizeAgentOwnerScope(input?.ownerScope), input?.libraryId, true);
    if (!session) throw new Error('Agent 会话不存在或不属于当前资料库');
    return session;
  }
  async function listFileChanges(input: AgentFileChangeListRequest) {
    const session = await requireFileChangeSession(input);
    if (!Array.isArray(input.runIds) || input.runIds.length < 1 || input.runIds.length > 16
      || input.runIds.some(id => !session.runs.some(run => run.id === id))) throw new Error('改动执行范围不属于该会话');
    return (await resolveFileChangeStore()).list(input, input.runIds);
  }
  async function readFileDiff(input: AgentFileDiffRequest, signal?: AbortSignal) {
    await requireFileChangeSession(input);
    signal?.throwIfAborted();
    return (await resolveFileChangeStore()).read(input, input.changeId, input.throughChangeId, signal);
  }

  function bind(
    invocation: ToolInvocation,
    tool: AgentToolSnapshot | null,
    getReaders: () => LibraryReaders,
    persistAndEmitProgress: AgentToolExecutionContext['onProgress'],
    cancelRendererExecution: (executionId: string) => void,
    acceptRendererPerception: (value: AgentPerceptionSnapshot) => Promise<void>,
  ): FileExecution {
    const { sender, input, sessionId, runId, toolRunId, accessGuard } = invocation;
    const isFileMutation = isAgentBuiltinFileMutationTool(tool, invocation.call.name);
    const mutationIdentity: AgentFileMutationIdentity = { ownerScope: input.ownerScope,
      libraryId: Number(input.appContext.libraryId), sessionId, runId, toolRunId, operationId: crypto.randomUUID() };
    const fileMutation: AgentFileMutationHooks | undefined = isFileMutation ? {
      operationId: mutationIdentity.operationId,
      prepare: async (snapshot, operationSignal) => {
        operationSignal.throwIfAborted();
        await (await resolveFileChangeStore()).prepare(mutationIdentity, snapshot, operationSignal);
      },
      settle: async result => { await (await resolveFileChangeStore()).settle(mutationIdentity, result); },
    } : undefined;
    if (!fileMutation) return {};
    return { fileMutation, executeLibraryFileMutation: async (mutationInput, operationSignal, commit) => {
      if (!commit) throw new Error('文件提交结算能力未配置');
      const normalized = invocation.call.name === 'file.patch' ? normalizeAgentFilePatchInput(mutationInput) : normalizeAgentFileWriteInput(mutationInput);
      if (normalized.scope !== 'library') throw new Error('资料库执行器不能切换文件来源');
      const execution = toolBroker.prepareRendererExecution({
        verifyAccess: accessGuard ? async () => { await accessGuard.authorizeTool(invocation.call, toolRunId, undefined, false); } : undefined,
        appContext: input.appContext, executionInput: { ...normalized, libraryId: Number(input.appContext.libraryId) },
        ownerScope: input.ownerScope, ownerWebContentsId: sender.id, onProgress: persistAndEmitProgress,
        onCancel: cancelRendererExecution, runId, sessionId, signal: operationSignal,
        timeoutMs: tool?.timeoutMs || 120_000, toolName: invocation.call.name,
        ...(normalized.revision ? { fileNoopSettlement: { expectedRevision: normalized.revision } } : {}),
      });
      let prepared = false;
      let preparation: Promise<void> | undefined;
      let began = false;
      let acceptedReceipt: AgentToolResult | undefined;
      const unknown: AgentToolResult = { ok: false, message: '文件写入提交状态暂时无法确认，请检查改动记录，勿自动重试',
        data: { operationId: fileMutation.operationId, writeCommitState: 'commit_unknown', mutationCommitState: 'commit_unknown' } };
      pendingFileMutations.set(execution.request.executionId, {
        ownerWebContentsId: sender.id, identity: mutationIdentity, toolName: invocation.call.name, input: normalized,
        prepare: (snapshot, prepareSignal) => {
          preparation = (async () => {
            if (snapshot.beforeBytes !== null) {
              const executionContext = getReaders();
              if (!executionContext.readLibraryMetadata || !executionContext.readLibraryText) throw new Error('当前运行时无法验证保存版本');
              const metadata = await executionContext.readLibraryMetadata({ kind: 'resolve', path: normalized.path }, prepareSignal);
              if (!metadata.node || metadata.node.id !== snapshot.nodeId || metadata.node.type !== 'file') throw new Error('写入文件节点已变化');
              const current = await executionContext.readLibraryText(metadata.node.id, prepareSignal);
              if (crypto.createHash('sha256').update(current).digest('hex') !== snapshot.beforeRevision) throw new Error('保存版本已变化，请重新读取');
            }
            await fileMutation.prepare(snapshot, prepareSignal);
            prepared = true;
          })();
          return preparation;
        },
        begin: () => { commit.begin(unknown); began = true; },
      });
      try {
        emit(sender, { type: 'tool-execution-requested', execution: execution.request, runId, sessionId });
        const outcome = await execution.outcome;
        const result = { ...outcome.result, data: { ...(outcome.result.data && typeof outcome.result.data === 'object' ? outcome.result.data : {}), operationId: fileMutation.operationId } };
        if (began) { commit.settle(result); acceptedReceipt = result; }
        if (prepared) await fileMutation.settle(result);
        if (outcome.perception) await acceptRendererPerception(outcome.perception);
        return result;
      } catch (error) {
        const result = acceptedReceipt || (began ? unknown : { ok: false, message: '文件写入在提交前停止', data: {
          operationId: fileMutation.operationId, writeCommitState: 'uncommitted', mutationCommitState: 'uncommitted' } });
        // Accept the canonical receipt synchronously before any asynchronous journal work.
        // A broker that already sealed unknown rejects late success.
        if (began && !acceptedReceipt) {
          try { commit.settle(result); acceptedReceipt = result; } catch { /* Already sealed: retain unknown. */ }
        }
        // A cancelled renderer can finish before an in-flight journal transaction does.
        // Drain only preparations that actually started so their durable lease is settled;
        // no-op executions never acquire a journal lease or invoke settlement.
        await preparation?.catch(() => undefined);
        if (prepared) await fileMutation.settle(acceptedReceipt || result).catch(() => undefined);
        if (began) return acceptedReceipt || unknown;
        throw error;
      } finally { pendingFileMutations.delete(execution.request.executionId); }
    } };
  }

  return { bind, prepareFileChange, listFileChanges, readFileDiff };
}
